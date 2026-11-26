"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDocPage } from "@/app/(app)/ressources/documentation/actions";
import type { FolderOption } from "@/lib/docs/editData";

/** Nouvelle page : un modèle, un nom (unique), un dossier et une place ; puis l'éditeur s'ouvre sur la page créée. */
export function NewDocForm({
  folders,
  initialFolder,
  templates,
}: {
  folders: FolderOption[];
  initialFolder: string;
  templates: { key: "procedure" | "reference"; label: string; available: boolean }[];
}) {
  const router = useRouter();
  const [template, setTemplate] = useState(templates.find((t) => t.available)?.key ?? "procedure");
  const [title, setTitle] = useState("");
  const [folderId, setFolderId] = useState(initialFolder);
  const folder = folders.find((f) => f.id === folderId);
  const [afterId, setAfterId] = useState(folder?.children.at(-1)?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await createDocPage({ template, title, folderId, afterId: afterId || null });
    if (res.ok) {
      router.push(`/ressources/documentation/${res.id}/modifier`);
      return;
    }
    setBusy(false);
    setError(res.error);
  }

  return (
    <form className="doc-new" onSubmit={submit}>
      <fieldset className="doc-field">
        <span>Modèle</span>
        <span className="doc-field-row">
          {templates.map((t) => (
            <label key={t.key} className="doc-radio">
              <input type="radio" name="template" checked={template === t.key} disabled={!t.available} onChange={() => setTemplate(t.key)} />
              {t.label}
              {!t.available && <span className="doc-list-meta"> (introuvable dans le dossier)</span>}
            </label>
          ))}
        </span>
      </fieldset>
      <label className="doc-field">
        <span>Nom de la page</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="Traiter les KYC" autoFocus />
      </label>
      <label className="doc-field">
        <span>Dossier</span>
        <select
          value={folderId}
          onChange={(e) => {
            setFolderId(e.target.value);
            setAfterId(folders.find((f) => f.id === e.target.value)?.children.at(-1)?.id ?? "");
          }}
        >
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      {folder?.numbered ? (
        <label className="doc-field">
          <span>Position</span>
          <select value={afterId} onChange={(e) => setAfterId(e.target.value)}>
            <option value="">En tête du dossier</option>
            {folder.children.map((s) => (
              <option key={s.id} value={s.id}>
                Après « {s.title} »
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="doc-list-meta">Dossier sans numéros d&apos;ordre : la page s&apos;y range par ordre alphabétique.</p>
      )}
      {error && <p className="msg msg-error">{error}</p>}
      <p className="va-actions">
        <button type="submit" className="btn-primary" disabled={busy || !templates.some((t) => t.available)}>
          {busy ? "Création…" : "Créer et modifier →"}
        </button>
      </p>
    </form>
  );
}
