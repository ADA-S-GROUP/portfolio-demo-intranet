"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addMedia, deleteMedia, updateMedia, type MediaInput, type MediaResult } from "@/app/(app)/ressources/medias/actions";
import { OptionSelect } from "@/components/admin/OptionSelect";
import type { OptionItem } from "@/lib/optionLists";
import { fold } from "@/lib/format";

export type MediaItem = { id: string; appearedOn: string; media: string; title: string | null; url: string; speakers: string[]; note: string | null };
type Speakers = { items: OptionItem[]; isAdmin: boolean };
type Run = (fn: () => Promise<MediaResult>, after?: () => void) => void;
type Draft = { appearedOn: string; media: string; title: string; url: string; speakers: string[]; note: string };

const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const monthOf = (d: string) => {
  const s = MONTH.format(asDate(d));
  return s[0].toUpperCase() + s.slice(1);
};
const host = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/** Champs d'une intervention : date, média (libre, avec ceux déjà saisis proposés), sujet, lien, intervenants, note. */
function Fields({ draft, set, mediaNames, speakers, idPrefix }: { draft: Draft; set: (d: Draft) => void; mediaNames: string[]; speakers: Speakers; idPrefix: string }) {
  return (
    <div className="md-fields">
      <label className="filter">
        <span>Date de l&apos;intervention</span>
        <input type="date" value={draft.appearedOn} onChange={(e) => set({ ...draft, appearedOn: e.target.value })} required />
      </label>
      <label className="filter">
        <span>Média</span>
        <input list={`${idPrefix}-medias`} value={draft.media} placeholder="BFM Business, Bsmart…" onChange={(e) => set({ ...draft, media: e.target.value })} />
        <datalist id={`${idPrefix}-medias`}>
          {mediaNames.map((n) => <option key={n} value={n} />)}
        </datalist>
      </label>
      <label className="filter lk-grow">
        <span>Sujet ou émission (facultatif)</span>
        <input value={draft.title} placeholder="Smart Éco, débat sur le private equity…" onChange={(e) => set({ ...draft, title: e.target.value })} />
      </label>
      <label className="filter lk-grow">
        <span>Lien</span>
        <input value={draft.url} placeholder="https://…" onChange={(e) => set({ ...draft, url: e.target.value })} />
      </label>
      <div className="filter md-speakers">
        <span>Intervenants</span>
        <OptionSelect list="media_speaker" label="Qui intervient ?" items={speakers.items} values={draft.speakers} onChange={(v) => set({ ...draft, speakers: v })} disabled={false} isAdmin={speakers.isAdmin} />
      </div>
      <label className="filter lk-grow">
        <span>Note (facultatif)</span>
        <input value={draft.note} placeholder="Enregistrée à BIG, avec…" onChange={(e) => set({ ...draft, note: e.target.value })} />
      </label>
    </div>
  );
}

function MediaLine({ item, run, pending, mediaNames, speakers }: { item: MediaItem; run: Run; pending: boolean; mediaNames: string[]; speakers: Speakers }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<Draft>({ ...item, title: item.title ?? "", note: item.note ?? "" });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copiez le lien :", item.url);
    }
  };

  if (editing) {
    return (
      <li className="md-line md-edit">
        <Fields draft={draft} set={setDraft} mediaNames={mediaNames} speakers={speakers} idPrefix={`md-${item.id}`} />
        <span className="lk-actions">
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => updateMedia(item.id, draft as MediaInput), () => setEditing(false))}>
            Enregistrer
          </button>
          <button type="button" className="btn-link" onClick={() => setEditing(false)}>Annuler</button>
        </span>
      </li>
    );
  }

  return (
    <li className="md-line">
      <span className="md-date">{DAY.format(asDate(item.appearedOn))}</span>
      <span className="md-main">
        <span className="md-head">
          <span className="md-media">{item.media}</span>
          <a className="md-title" href={item.url} target="_blank" rel="noopener noreferrer" title={item.url}>
            {item.title || host(item.url)}
            <span aria-hidden> ↗</span>
          </a>
        </span>
        {(item.speakers.length > 0 || item.note) && (
          <span className="md-sub">
            {item.speakers.map((s) => <span key={s} className="op-who">{s}</span>)}
            {item.note && <span className="lk-note-text">{item.note}</span>}
          </span>
        )}
      </span>
      <span className="lk-actions">
        <button type="button" className="btn-secondary" onClick={copy}>{copied ? "Copié ✓" : "Copier le lien"}</button>
        <button type="button" className="btn-link" onClick={() => setEditing(true)}>Modifier</button>
        <button
          type="button"
          className="entry-trash"
          title="Supprimer l'intervention"
          aria-label={`Supprimer l'intervention ${item.media} du ${item.appearedOn}`}
          disabled={pending}
          onClick={() => confirm(`Supprimer l'intervention « ${item.title || item.media} » ?`) && run(() => deleteMedia(item.id))}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </span>
    </li>
  );
}

/**
 * Interventions dans les médias, par mois (les plus récentes d'abord) : recherche, filtre par intervenant, copie du lien
 * en un clic, ajout en haut de page. Ouvert à toute l'équipe.
 */
export function MediaList({ items, mediaNames, speakers, today }: { items: MediaItem[]; mediaNames: string[]; speakers: Speakers; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(items.length === 0);
  const [q, setQ] = useState("");
  const [who, setWho] = useState("");
  const empty: Draft = { appearedOn: today, media: "", title: "", url: "", speakers: [], note: "" };
  const [draft, setDraft] = useState<Draft>(empty);

  const run: Run = (fn, after) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
      if (!r.error) {
        after?.();
        router.refresh();
      }
    });

  const tokens = fold(q).split(/\s+/).filter(Boolean);
  const shown = items.filter(
    (i) =>
      (!who || i.speakers.includes(who)) &&
      tokens.every((w) => fold(`${i.media} ${i.title ?? ""} ${i.note ?? ""} ${i.speakers.join(" ")} ${monthOf(i.appearedOn)} ${i.url}`).includes(w)),
  );
  const months: { label: string; items: MediaItem[] }[] = [];
  for (const i of shown) {
    const label = monthOf(i.appearedOn);
    if (months.at(-1)?.label !== label) months.push({ label, items: [] });
    months.at(-1)!.items.push(i);
  }
  const usedSpeakers = speakers.items.filter((s) => items.some((i) => i.speakers.includes(s.label)));

  return (
    <div className="lk md">
      <div className="md-top">
        <button type="button" className={adding ? "btn-secondary" : "btn-primary btn-small"} onClick={() => setAdding((a) => !a)}>
          {adding ? "Fermer le formulaire" : "Ajouter une intervention →"}
        </button>
        <input className="lk-search md-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un média, un sujet…" aria-label="Chercher" />
        {usedSpeakers.length > 1 && (
          <div className="switch" role="radiogroup" aria-label="Intervenant">
            {[{ label: "Tous" }, ...usedSpeakers].map((s) => {
              const v = s.label === "Tous" ? "" : s.label;
              return (
                <button key={s.label} type="button" role="radio" aria-checked={who === v} className={who === v ? "switch-opt switch-on" : "switch-opt"} onClick={() => setWho(v)}>
                  {s.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {adding && (
        <div className="lk-add md-add">
          <h2 className="lk-op">Nouvelle intervention</h2>
          <Fields draft={draft} set={setDraft} mediaNames={mediaNames} speakers={speakers} idPrefix="md-new" />
          <div className="tk-form-actions">
            <button type="button" className="btn-primary btn-small" disabled={pending} onClick={() => run(() => addMedia(draft), () => setDraft(empty))}>
              Ajouter →
            </button>
            <span className="tk-field-help">La date est celle de l&apos;intervention (ou de sa diffusion), pas celle de l&apos;ajout.</span>
          </div>
        </div>
      )}
      {error && <p className="msg msg-error" role="alert">{error}</p>}

      {months.length === 0 && <p className="footnote">{items.length ? "Aucune intervention ne correspond." : "Aucune intervention pour l'instant."}</p>}
      {months.map((mo) => (
        <div key={mo.label} className="lk-group">
          <h2 className="lk-op">
            {mo.label} <span className="te-count">{mo.items.length} intervention{mo.items.length > 1 ? "s" : ""}</span>
          </h2>
          <ul className="lk-list">
            {mo.items.map((i) => (
              <MediaLine key={`${i.id}-${i.appearedOn}-${i.media}-${i.title}-${i.url}-${i.speakers.join()}-${i.note}`} item={i} run={run} pending={pending} mediaNames={mediaNames} speakers={speakers} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
