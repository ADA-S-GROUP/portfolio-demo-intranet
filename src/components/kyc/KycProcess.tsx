"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addComment, addGuideline, countCommentUse, deleteComment, deleteGuideline, moveKycItem, updateComment, updateGuideline,
  type KycProcessResult,
} from "@/app/(app)/dashboards/kyc/consignes/actions";
import { AutoLinkText } from "@/components/kyc/AutoLinkText";
import { fold } from "@/lib/format";
import type { KycComment, KycGuideline } from "@/lib/queries/kycProcess";

type Run = (fn: () => Promise<KycProcessResult>, after?: () => void) => void;

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
const meta = (updatedAt: string, by: string | null) => `Modifié le ${DAY.format(new Date(updatedAt))}${by ? ` par ${by}` : ""}`;

function useRun(): { run: Run; pending: boolean; error: string | null } {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run: Run = (fn, after) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
      if (!r.error) {
        after?.();
        router.refresh();
      }
    });
  return { run, pending, error };
}

function Trash({ label, onClick, disabled }: { label: string; onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" className="entry-trash" title={label} aria-label={label} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function Move({ kind, id, first, last, run, pending }: { kind: "guideline" | "comment"; id: string; first: boolean; last: boolean; run: Run; pending: boolean }) {
  return (
    <span className="kp-move">
      <button type="button" className="btn-link" title="Monter" aria-label="Monter" disabled={pending || first} onClick={() => run(() => moveKycItem(kind, id, -1))}>↑</button>
      <button type="button" className="btn-link" title="Descendre" aria-label="Descendre" disabled={pending || last} onClick={() => run(() => moveKycItem(kind, id, 1))}>↓</button>
    </span>
  );
}

/* ───────────────────────── Consignes ───────────────────────── */

function GuidelineFields({ title, body, set }: { title: string; body: string; set: (v: { title: string; body: string }) => void }) {
  return (
    <div className="kp-fields">
      <label className="tk-field">
        <span>Étape</span>
        <input value={title} placeholder="Vérifier la pièce d'identité" onChange={(e) => set({ title: e.target.value, body })} />
      </label>
      <label className="tk-field">
        <span>Consigne</span>
        <textarea rows={6} value={body} placeholder={"Ce qu'il faut contrôler, les cas de refus, où cliquer dans Hub…\nLes liens https://… deviennent cliquables."} onChange={(e) => set({ title, body: e.target.value })} />
      </label>
    </div>
  );
}

function GuidelineItem({ item, n, first, last, run, pending }: { item: KycGuideline; n: number; first: boolean; last: boolean; run: Run; pending: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: item.title, body: item.body });
  if (editing) {
    return (
      <li className="kp-step kp-editing">
        <span className="kp-num">{n}</span>
        <div className="kp-main">
          <GuidelineFields title={draft.title} body={draft.body} set={setDraft} />
          <div className="tk-form-actions">
            <button type="button" className="btn-primary btn-small" disabled={pending} onClick={() => run(() => updateGuideline(item.id, draft), () => setEditing(false))}>Enregistrer →</button>
            <button type="button" className="btn-link" onClick={() => { setDraft({ title: item.title, body: item.body }); setEditing(false); }}>Annuler</button>
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className="kp-step">
      <span className="kp-num">{n}</span>
      <div className="kp-main">
        <h3 className="kp-title">{item.title}</h3>
        {item.body && <AutoLinkText text={item.body} className="kp-body" />}
        <span className="kp-meta">{meta(item.updatedAt, item.updatedBy)}</span>
      </div>
      <span className="kp-actions">
        <Move kind="guideline" id={item.id} first={first} last={last} run={run} pending={pending} />
        <button type="button" className="btn-link" onClick={() => setEditing(true)}>Modifier</button>
        <Trash label={`Supprimer l'étape « ${item.title} »`} disabled={pending} onClick={() => confirm(`Supprimer l'étape « ${item.title} » ?`) && run(() => deleteGuideline(item.id))} />
      </span>
    </li>
  );
}

/** Les consignes du process, étape par étape. Ouvert à toute l'équipe. */
export function KycGuidelines({ items }: { items: KycGuideline[] }) {
  const { run, pending, error } = useRun();
  const [adding, setAdding] = useState(items.length === 0);
  const [draft, setDraft] = useState({ title: "", body: "" });
  return (
    <div className="kp">
      {items.length === 0 && !adding && <div className="card-empty">Aucune consigne pour l&apos;instant.</div>}
      {items.length > 0 && (
        <ol className="kp-steps">
          {items.map((it, i) => (
            <GuidelineItem key={it.id} item={it} n={i + 1} first={i === 0} last={i === items.length - 1} run={run} pending={pending} />
          ))}
        </ol>
      )}
      {adding ? (
        <div className="kp-add">
          <h3 className="kp-title">Nouvelle étape</h3>
          <GuidelineFields title={draft.title} body={draft.body} set={setDraft} />
          <div className="tk-form-actions">
            <button type="button" className="btn-primary btn-small" disabled={pending} onClick={() => run(() => addGuideline(draft), () => { setDraft({ title: "", body: "" }); setAdding(false); })}>Ajouter l&apos;étape →</button>
            {items.length > 0 && <button type="button" className="btn-link" onClick={() => setAdding(false)}>Annuler</button>}
          </div>
        </div>
      ) : (
        <button type="button" className="btn-secondary btn-small kp-add-btn" onClick={() => setAdding(true)}>Ajouter une étape →</button>
      )}
      {error && <p className="msg msg-error" role="alert">{error}</p>}
    </div>
  );
}

/* ───────────────────────── Commentaires types ───────────────────────── */

type CommentDraft = { body: string; useCase: string };

function CommentFields({ draft, set }: { draft: CommentDraft; set: (v: CommentDraft) => void }) {
  return (
    <div className="kp-fields kp-comment-fields">
      <label className="tk-field">
        <span>Commentaire (tel qu&apos;il sera saisi dans Hub)</span>
        <input value={draft.body} placeholder="Le justificatif doit être de moins de 3 mois" onChange={(e) => set({ ...draft, body: e.target.value })} />
      </label>
      <label className="tk-field">
        <span>Note (facultatif) : quand l&apos;utiliser</span>
        <input value={draft.useCase} placeholder="Facture ou avis d'imposition acceptés…" onChange={(e) => set({ ...draft, useCase: e.target.value })} />
      </label>
    </div>
  );
}

function CommentRow({ item, first, last, run, pending }: { item: KycComment; first: boolean; last: boolean; run: Run; pending: boolean }) {
  const initial = { body: item.body, useCase: item.useCase ?? "" };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CommentDraft>(initial);
  const [copied, setCopied] = useState(false);
  const [uses, setUses] = useState(item.uses);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copiez le commentaire :", item.body);
    }
    setUses((n) => n + 1);
    void countCommentUse(item.id);
  };

  if (editing) {
    return (
      <li className="kp-comment kp-editing">
        <CommentFields draft={draft} set={setDraft} />
        <div className="tk-form-actions">
          <button type="button" className="btn-primary btn-small" disabled={pending} onClick={() => run(() => updateComment(item.id, draft), () => setEditing(false))}>Enregistrer →</button>
          <button type="button" className="btn-link" onClick={() => { setDraft(initial); setEditing(false); }}>Annuler</button>
        </div>
      </li>
    );
  }
  return (
    <li className="kp-comment">
      <button type="button" className={`kp-copy${copied ? " kp-copied" : ""}`} onClick={copy} title="Copier le commentaire">
        <span className="kp-copy-text">{item.body}</span>
        <span className="kp-copy-cta">{copied ? "Copié ✓" : "Copier"}</span>
      </button>
      <div className="kp-note">
        {item.useCase && <span className="kp-note-text">{item.useCase}</span>}
        <span className="kp-meta">{uses > 0 ? `Copié ${uses} fois · ` : ""}{meta(item.updatedAt, item.updatedBy)}</span>
      </div>
      <span className="kp-actions">
        <Move kind="comment" id={item.id} first={first} last={last} run={run} pending={pending} />
        <button type="button" className="btn-link" onClick={() => setEditing(true)}>Modifier</button>
        <Trash label="Supprimer le commentaire" disabled={pending} onClick={() => confirm(`Supprimer le commentaire « ${item.body} » ?`) && run(() => deleteComment(item.id))} />
      </span>
    </li>
  );
}

/**
 * Les commentaires types, saisis tels quels dans Hub (ils partent dans la notification Hub et remontent dans
 * Attio, repris par le modèle de mail de relance) : un clic copie le commentaire. Note facultative à côté.
 */
export function KycComments({ items }: { items: KycComment[] }) {
  const { run, pending, error } = useRun();
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const empty: CommentDraft = { body: "", useCase: "" };
  const [draft, setDraft] = useState<CommentDraft>(empty);
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  const shown = items.filter((i) => tokens.every((w) => fold(`${i.body} ${i.useCase ?? ""}`).includes(w)));
  const filtered = tokens.length > 0;

  return (
    <div className="kp">
      <div className="md-top">
        <button type="button" className={adding ? "btn-secondary" : "btn-primary btn-small"} onClick={() => setAdding((a) => !a)}>
          {adding ? "Fermer le formulaire" : "Ajouter un commentaire →"}
        </button>
        {items.length > 6 && (
          <input className="lk-search md-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un commentaire…" aria-label="Chercher un commentaire" />
        )}
      </div>
      {adding && (
        <div className="kp-add">
          <CommentFields draft={draft} set={setDraft} />
          <div className="tk-form-actions">
            <button type="button" className="btn-primary btn-small" disabled={pending} onClick={() => run(() => addComment(draft), () => { setDraft(empty); setAdding(false); })}>Ajouter →</button>
          </div>
        </div>
      )}
      {error && <p className="msg msg-error" role="alert">{error}</p>}
      {items.length === 0 ? (
        !adding && <div className="card-empty">Aucun commentaire type pour l&apos;instant.</div>
      ) : shown.length === 0 ? (
        <div className="card-empty">Aucun commentaire ne correspond à « {q} ».</div>
      ) : (
        <ul className="kp-comments">
          {shown.map((it, i) => (
            <CommentRow key={it.id} item={it} first={filtered || i === 0} last={filtered || i === shown.length - 1} run={run} pending={pending} />
          ))}
        </ul>
      )}
    </div>
  );
}
