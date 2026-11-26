"use client";

import { useEffect, useRef, useState } from "react";
import { finishDocUpload, startDocUpload } from "@/app/(app)/ressources/documentation/actions";
import type { ClientNode } from "@/lib/docs/editData";
import { fold } from "@/lib/format";

/**
 * Insérer un média : recherche par nom dans les images, vidéos et PDF du dossier (Images/, Vidéos/…), ou téléversement
 * d'un nouveau fichier, rangé par le serveur dans Images/ ou Vidéos/. Le fichier part du navigateur directement vers
 * Google Drive (session ouverte par le serveur), sans limite de taille du portail.
 */
export function MediaPicker({
  open,
  onClose,
  nodes,
  onPick,
  onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  nodes: ClientNode[];
  onPick: (name: string) => void;
  onUploaded: (node: ClientNode) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const words = fold(q).split(/\s+/).filter(Boolean);
  const media = nodes
    .filter((n) => n.kind === "image" || n.kind === "video" || n.kind === "pdf")
    .filter((n) => words.every((w) => fold(`${n.name} ${n.path.join(" ")}`).includes(w)))
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
    .slice(0, 60);

  async function upload(file: File) {
    setError(null);
    setBusy(0);
    const res = await startDocUpload({ name: file.name, type: file.type, size: file.size });
    if (!res.ok) {
      setBusy(null);
      setError(res.error);
      return;
    }
    const created = await new Promise<{ id?: string; mimeType?: string } | null>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", res.url);
      xhr.setRequestHeader("Content-Type", file.type);
      xhr.upload.onprogress = (e) => e.lengthComputable && setBusy(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            resolve({});
          }
        } else resolve(null);
      };
      xhr.onerror = () => resolve(null);
      xhr.send(file);
    });
    setBusy(null);
    if (!created) {
      setError("Le téléversement vers Google Drive a échoué. Réessayez, ou déposez le fichier dans le dossier Drive.");
      return;
    }
    await finishDocUpload();
    const now = new Date().toISOString();
    if (created.id) {
      onUploaded({
        id: created.id,
        name: res.name,
        title: res.name,
        kind: file.type.startsWith("video/") ? "video" : "image",
        mimeType: created.mimeType ?? file.type,
        createdTime: now,
        modifiedTime: now,
        modifiedBy: null,
        size: file.size,
        md5: null,
        webViewLink: null,
        parentId: null,
        path: [],
      });
    }
    onPick(res.name);
  }

  return (
    <dialog
      ref={ref}
      className="dlg"
      onClose={onClose}
      onMouseDown={(e) => {
        if (e.target === ref.current && busy === null) onClose();
      }}
      aria-labelledby="doc-media-title"
    >
      {open && (
        <div className="dlg-body">
          <div className="dlg-head">
            <div>
              <span className="eyebrow">Documentation</span>
              <h2 id="doc-media-title" className="dlg-title">Insérer un média.</h2>
            </div>
            <button type="button" className="te-icon" onClick={onClose} aria-label="Fermer" title="Fermer" disabled={busy !== null}>
              ✕
            </button>
          </div>
          <input type="search" className="doc-media-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher par nom…" autoFocus />
          <ul className="doc-media-list">
            {media.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => onPick(n.name)}>
                  <span className="doc-tree-kind">{n.kind === "video" ? "Vidéo" : n.kind === "pdf" ? "PDF" : "Image"}</span>
                  {n.name}
                  {n.path.length > 0 && <span className="doc-list-meta">{n.path.join(" › ")}</span>}
                </button>
              </li>
            ))}
            {media.length === 0 && <li className="doc-tree-empty">Aucun média de ce nom.</li>}
          </ul>
          <div className="doc-media-upload">
            <label className="btn-secondary">
              {busy === null ? "Téléverser un fichier…" : `Envoi vers Drive… ${busy} %`}
              <input
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime,video/webm"
                hidden
                disabled={busy !== null}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void upload(f);
                }}
              />
            </label>
            <span className="doc-list-meta">Rangé dans Images/ ou Vidéos/ sous son nom (il doit être unique). Images 20 Mo, vidéos 2 Go au plus.</span>
          </div>
          {error && <p className="msg msg-error">{error}</p>}
        </div>
      )}
    </dialog>
  );
}
