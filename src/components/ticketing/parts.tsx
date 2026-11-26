"use client";

import { useRef } from "react";
import { FILES, PRIORITIES, fmtSize, priorityOf, type Person } from "@/lib/tickets";

/** Dates des tickets, à l'heure de Paris. */
const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const KEY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
export const fmtDay = (iso: string) => DAY.format(new Date(iso));
export const fmtDayTime = (iso: string) => `${DAY.format(new Date(iso))} à ${TIME.format(new Date(iso))}`;

/** Ancienneté en jours (calendrier de Paris) par rapport à `now`, fourni par le serveur pour un rendu stable. */
export function daysSince(iso: string, now: string): number {
  return Math.round((Date.parse(KEY.format(new Date(now))) - Date.parse(KEY.format(new Date(iso)))) / 86_400_000);
}
export function ago(iso: string, now: string): string {
  const d = daysSince(iso, now);
  return d <= 0 ? "aujourd'hui" : d === 1 ? "hier" : `il y a ${d} j`;
}

export function PriorityPill({ value }: { value: number }) {
  const p = priorityOf(value);
  return (
    <span className={`tk-prio tk-prio-${p.value}`} title={`${p.short} — ${p.label} : ${p.help}`}>
      {p.short}
    </span>
  );
}

/** Choix de la priorité : trois cartes, l'échelle sous les yeux au moment de choisir. */
export function PriorityPicker({ value, onChange, name }: { value: number | null; onChange: (v: number) => void; name: string }) {
  return (
    <div className="tk-prio-pick" role="radiogroup" aria-label="Priorité">
      {PRIORITIES.map((p) => (
        <label key={p.value} className={value === p.value ? `tk-prio-card tk-prio-card-${p.value} tk-prio-card-on` : `tk-prio-card tk-prio-card-${p.value}`}>
          <input type="radio" name={name} value={p.value} checked={value === p.value} onChange={() => onChange(p.value)} />
          <span className="tk-prio-card-title">
            <span className={`tk-prio tk-prio-${p.value}`}>{p.short}</span> {p.label}
          </span>
          <span className="tk-prio-card-help">{p.help}</span>
        </label>
      ))}
    </div>
  );
}

/** « Pour qui » : une puce par personne de l'équipe, plusieurs choix possibles. */
export function PeoplePicker({ team, value, onChange, me }: { team: Person[]; value: string[]; onChange: (v: string[]) => void; me: string }) {
  const toggle = (e: string) => onChange(value.includes(e) ? value.filter((x) => x !== e) : [...value, e]);
  if (team.length === 0) return <p className="section-note">Personne ne s&apos;est encore connecté à l&apos;intranet.</p>;
  return (
    <div className="tk-people" role="group" aria-label="Pour qui">
      {team.map((p) => (
        <button
          key={p.email}
          type="button"
          className={value.includes(p.email) ? "chip chip-on" : "chip"}
          aria-pressed={value.includes(p.email)}
          onClick={() => toggle(p.email)}
          title={p.email}
        >
          {p.name}
          {p.email === me && " (vous)"}
        </button>
      ))}
    </div>
  );
}

/** Fichiers choisis (bouton ou capture collée) avant envoi ; plafonds rappelés. */
export function FilePicker({ files, onChange, label = "Joindre un fichier" }: { files: File[]; onChange: (f: File[]) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="tk-files-pick">
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          onChange([...files, ...picked].slice(0, FILES.maxCount));
          e.target.value = "";
        }}
      />
      <button type="button" className="btn-secondary" onClick={() => input.current?.click()} disabled={files.length >= FILES.maxCount}>
        {label}
      </button>
      {files.map((f, i) => (
        <span key={`${f.name}-${i}`} className={f.size > FILES.maxBytes ? "tk-file tk-file-big" : "tk-file"}>
          {f.name} · {fmtSize(f.size)}
          <button type="button" className="tk-file-x" aria-label={`Retirer ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>
            ✕
          </button>
        </span>
      ))}
      <span className="tk-files-hint">
        Capture, PDF, mail… {FILES.maxCount} fichiers et {FILES.maxBytes / 1024 / 1024} Mo chacun au plus. Une capture se colle aussi dans le texte (Ctrl+V).
      </span>
    </div>
  );
}

/** Images collées (Ctrl+V) dans un champ de texte : renvoyées comme fichiers, nommées à l'heure de la capture. */
export function pastedImages(e: React.ClipboardEvent): File[] {
  // Du texte dans le presse-papiers (copie depuis un document) : on le colle normalement.
  if (e.clipboardData.getData("text/plain").trim()) return [];
  const items = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
  if (items.length === 0) return [];
  e.preventDefault();
  const stamp = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");
  return items.map((f, i) => new File([f], `capture-${stamp}${i ? `-${i + 1}` : ""}.${f.type.split("/")[1] || "png"}`, { type: f.type }));
}

/** FormData d'un envoi : champs, puis fichiers sous la clé `files`. */
export function formDataOf(fields: Record<string, string | string[]>, files: File[]): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  for (const f of files) fd.append("files", f);
  return fd;
}
