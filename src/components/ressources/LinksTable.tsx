"use client";

import { useState, useTransition } from "react";
import { addLink, deleteLink, updateLink, type LinkInput } from "@/app/(app)/ressources/liens/actions";
import { ListSelect } from "@/components/admin/ListSelect";
import { GENERAL } from "@/lib/links";
import type { OptionItem } from "@/lib/optionLists";

export type LinkItem = { id: string; type: string; url: string; downloadable: boolean; note: string | null };
export type LinkGroup = { key: string; name: string; links: LinkItem[] };

type Run = (fn: () => Promise<{ error?: string }>) => void;
type Types = { items: OptionItem[]; isAdmin: boolean };

const host = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

function LinkLine({ link, run, pending, types }: { link: LinkItem; run: Run; pending: boolean; types: Types }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState({ type: link.type, url: link.url, note: link.note ?? "", downloadable: link.downloadable });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copiez le lien :", link.url);
    }
  };

  if (editing) {
    return (
      <li className="lk-line lk-edit">
        <ListSelect className="lk-type" list="link_type" items={types.items} isAdmin={types.isAdmin} value={draft.type} onChange={(type) => setDraft({ ...draft, type })} ariaLabel="Type" />
        <input className="lk-url" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} aria-label="Lien" />
        <input className="lk-note" value={draft.note} placeholder="Note" onChange={(e) => setDraft({ ...draft, note: e.target.value })} aria-label="Note" />
        <label className="lk-dl">
          <input type="checkbox" checked={draft.downloadable} onChange={(e) => setDraft({ ...draft, downloadable: e.target.checked })} /> Téléchargeable
        </label>
        <span className="lk-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const r = await updateLink(link.id, draft);
                if (!r.error) setEditing(false);
                return r;
              })
            }
          >
            Enregistrer
          </button>
          <button type="button" className="btn-link" onClick={() => setEditing(false)}>Annuler</button>
        </span>
      </li>
    );
  }

  return (
    <li className="lk-line">
      <span className="lk-type-tag">{link.type}</span>
      <a className="lk-link" href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>
        {host(link.url)}
        <span aria-hidden> ↗</span>
      </a>
      <span className={link.downloadable ? "lk-pill lk-pill-dl" : "lk-pill"}>{link.downloadable ? "Téléchargeable" : "Lecture seule"}</span>
      {link.note && <span className="lk-note-text">{link.note}</span>}
      <span className="lk-actions">
        <button type="button" className="btn-secondary" onClick={copy}>{copied ? "Copié ✓" : "Copier le lien"}</button>
        <button type="button" className="btn-link" onClick={() => setEditing(true)}>Modifier</button>
        <button
          type="button"
          className="entry-trash"
          title="Supprimer le lien"
          aria-label={`Supprimer le lien ${link.type}`}
          disabled={pending}
          onClick={() => confirm(`Supprimer le lien « ${link.type} » ?`) && run(() => deleteLink(link.id))}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </span>
    </li>
  );
}

/** Liens par opération (recherche, copie en un clic, modification, suppression) et formulaire d'ajout en bas. */
export function LinksTable({ groups, operations, types }: { groups: LinkGroup[]; operations: { id: string; name: string }[]; types: Types }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [add, setAdd] = useState({ operation: "", type: "Deck", url: "", downloadable: false, note: "" });

  const run: Run = (fn) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
    });

  const needle = q.trim().toLowerCase();
  const shown = groups
    .map((g) => ({
      ...g,
      links:
        needle && !g.name.toLowerCase().includes(needle)
          ? g.links.filter((l) => `${l.type} ${l.url} ${l.note ?? ""}`.toLowerCase().includes(needle))
          : g.links,
    }))
    .filter((g) => g.links.length > 0);

  const submit = () => {
    const input: LinkInput = { ...add };
    run(async () => {
      const r = await addLink(input);
      if (!r.error) setAdd((a) => ({ ...a, url: "", note: "", downloadable: false }));
      return r;
    });
  };

  return (
    <div className="lk">
      <input className="lk-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une opération ou un document…" aria-label="Chercher" />

      {shown.length === 0 && <p className="footnote">Aucun lien ne correspond.</p>}
      {shown.map((g) => (
        <div key={g.key} className="lk-group">
          <h2 className="lk-op">{g.name}</h2>
          <ul className="lk-list">
            {g.links.map((l) => (
              <LinkLine key={`${l.id}-${l.url}-${l.type}-${l.note}-${l.downloadable}`} link={l} run={run} pending={pending} types={types} />
            ))}
          </ul>
        </div>
      ))}

      <div className="lk-add">
        <h2 className="lk-op">Ajouter un lien</h2>
        <div className="lk-add-row">
          <label className="filter">
            <span>Opération</span>
            <select value={add.operation} onChange={(e) => setAdd({ ...add, operation: e.target.value })}>
              <option value="" disabled>Choisir…</option>
              <option value={GENERAL}>Société Exemple (toutes opérations)</option>
              {operations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label className="filter">
            <span>Type</span>
            <ListSelect list="link_type" items={types.items} isAdmin={types.isAdmin} value={add.type} onChange={(type) => setAdd({ ...add, type })} />
          </label>
          <label className="filter lk-grow">
            <span>Lien</span>
            <input value={add.url} placeholder="https://example.com/…" onChange={(e) => setAdd({ ...add, url: e.target.value })} onKeyDown={(e) => e.key === "Enter" && submit()} />
          </label>
          <label className="filter">
            <span>Note (facultatif)</span>
            <input value={add.note} onChange={(e) => setAdd({ ...add, note: e.target.value })} onKeyDown={(e) => e.key === "Enter" && submit()} />
          </label>
          <label className="lk-dl">
            <input type="checkbox" checked={add.downloadable} onChange={(e) => setAdd({ ...add, downloadable: e.target.checked })} /> Téléchargeable
          </label>
          <button type="button" className="btn-primary btn-small" disabled={pending} onClick={submit}>Ajouter →</button>
        </div>
      </div>
      {error && <p className="msg msg-error" role="alert">{error}</p>}
    </div>
  );
}
