"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { applyDocChange, planDocChange } from "@/app/(app)/ressources/documentation/actions";
import type { ApplyResult, Plan, PlanRequest } from "@/lib/docs/edit";
import type { FolderOption } from "@/lib/docs/editData";

/**
 * Boutons d'édition d'une page ou d'un média (personnes autorisées seulement) : Modifier, Renommer, Déplacer.
 * Renommer et déplacer montrent d'abord ce qui sera touché (fichiers renommés, pages dont les liens suivent), puis
 * appliquent : le serveur recalcule tout sur l'état réel du Drive au moment de valider.
 */

type Target = { id: string; title: string; kind: string; base: string; ext: string; parentId: string | null };

export function DocManage({
  node,
  editHref,
  editBlocked,
  folders,
  rootId,
}: {
  node: Target;
  editHref: string | null;
  editBlocked: string | null;
  folders: FolderOption[];
  rootId: string;
}) {
  const [open, setOpen] = useState<"rename" | "move" | null>(null);
  return (
    <div className="doc-manage">
      {editHref && (
        <Link href={editHref} className="btn-secondary">
          Modifier
        </Link>
      )}
      {editBlocked && <span className="doc-list-meta">{editBlocked}</span>}
      <button type="button" className="btn-secondary" onClick={() => setOpen("rename")}>
        Renommer
      </button>
      {node.kind === "doc" && (
        <button type="button" className="btn-secondary" onClick={() => setOpen("move")}>
          Déplacer
        </button>
      )}
      {open && <ChangeDialog mode={open} node={node} folders={folders} rootId={rootId} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ChangeDialog({
  mode,
  node,
  folders,
  rootId,
  onClose,
}: {
  mode: "rename" | "move";
  node: Target;
  folders: FolderOption[];
  rootId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(node.base);
  const [folderId, setFolderId] = useState(node.parentId ?? rootId);
  const folder = folders.find((f) => f.id === folderId);
  const siblings = (folder?.children ?? []).filter((c) => c.id !== node.id);
  const initialAfter = () => {
    const f = folders.find((x) => x.id === folderId);
    const kids = f?.children ?? [];
    const i = kids.findIndex((c) => c.id === node.id);
    if (i > 0) return kids[i - 1].id;
    if (i === 0) return "";
    return kids.filter((c) => c.id !== node.id).at(-1)?.id ?? "";
  };
  const [afterId, setAfterId] = useState(initialAfter);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [done, setDone] = useState<ApplyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const request = (): PlanRequest =>
    mode === "rename" ? { action: "rename", id: node.id, title } : { action: "move", id: node.id, folderId, afterId: afterId || null };

  async function preview() {
    setBusy(true);
    setError(null);
    const res = await planDocChange(request());
    setBusy(false);
    if (res.ok) setPlan(res.plan);
    else setError(res.error);
  }

  async function apply() {
    setBusy(true);
    setError(null);
    const res = await applyDocChange(request());
    setBusy(false);
    if (res.ok) {
      setDone(res.result);
      router.refresh();
    } else setError(res.error);
  }

  const reset = () => {
    setPlan(null);
    setError(null);
  };
  const links = plan?.pages.reduce((s, p) => s + p.count, 0) ?? 0;
  const manual = plan?.pages.filter((p) => p.unresolved > 0) ?? [];

  return (
    <dialog
      ref={ref}
      className="dlg"
      onClose={onClose}
      onMouseDown={(e) => {
        if (e.target === ref.current && !busy) onClose();
      }}
      aria-labelledby="doc-change-title"
    >
      <div className="dlg-body">
        <div className="dlg-head">
          <div>
            <span className="eyebrow">{node.title}</span>
            <h2 id="doc-change-title" className="dlg-title">
              {mode === "rename" ? "Renommer." : "Déplacer."}
            </h2>
          </div>
          <button type="button" className="te-icon" onClick={onClose} aria-label="Fermer" title="Fermer" disabled={busy}>
            ✕
          </button>
        </div>

        {done ? (
          <>
            <p className="msg msg-info">
              {mode === "rename" ? "Renommé" : "Déplacé"} dans le Drive
              {done.pages ? ` ; ${done.links} lien${done.links > 1 ? "s" : ""} mis à jour dans ${done.pages} page${done.pages > 1 ? "s" : ""}` : ""}.
            </p>
            {done.failed.length > 0 && (
              <div className="msg msg-error">
                Non appliqué :
                <ul>
                  {done.failed.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
            {done.manual.length > 0 && <ManualList pages={done.manual} />}
            <p className="va-actions">
              <button type="button" className="btn-primary" onClick={onClose}>
                Fermer
              </button>
            </p>
          </>
        ) : (
          <>
            {mode === "rename" ? (
              <label className="doc-field">
                <span>Nouveau nom{node.ext ? ` (l'extension ${node.ext} est conservée)` : ""}</span>
                <span className="doc-field-row">
                  <input
                    value={title}
                    autoFocus
                    onChange={(e) => {
                      setTitle(e.target.value);
                      reset();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (!plan) void preview();
                      }
                    }}
                  />
                  {node.ext && <span className="doc-list-meta">{node.ext}</span>}
                </span>
              </label>
            ) : (
              <>
                <label className="doc-field">
                  <span>Dossier</span>
                  <select
                    value={folderId}
                    onChange={(e) => {
                      setFolderId(e.target.value);
                      const kids = (folders.find((f) => f.id === e.target.value)?.children ?? []).filter((c) => c.id !== node.id);
                      setAfterId(e.target.value === node.parentId ? initialAfter() : (kids.at(-1)?.id ?? ""));
                      reset();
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
                    <select
                      value={afterId}
                      onChange={(e) => {
                        setAfterId(e.target.value);
                        reset();
                      }}
                    >
                      <option value="">En tête du dossier</option>
                      {siblings.map((s) => (
                        <option key={s.id} value={s.id}>
                          Après « {s.title} »
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="doc-list-meta">Dossier sans numéros d&apos;ordre : la page s&apos;y range par ordre alphabétique.</p>
                )}
              </>
            )}

            {plan && (
              <div className="doc-plan">
                <div className="doc-toc-title">Ce qui va changer</div>
                <ul>
                  {plan.files.map((f) => (
                    <li key={f.id}>
                      {f.from === f.to ? f.from : (
                        <>
                          <s>{f.from}</s> → <strong>{f.to}</strong>
                        </>
                      )}
                      {f.folder && <> · vers « {f.folder} »</>}
                    </li>
                  ))}
                </ul>
                {plan.pages.some((p) => p.count > 0) ? (
                  <>
                    <div className="doc-toc-title">
                      {links} lien{links > 1 ? "s" : ""} mis à jour dans {plan.pages.filter((p) => p.count > 0).length} page
                      {plan.pages.filter((p) => p.count > 0).length > 1 ? "s" : ""}
                    </div>
                    <ul>
                      {plan.pages
                        .filter((p) => p.count > 0)
                        .map((p) => (
                          <li key={p.id}>
                            {p.title}
                            <span className="doc-list-meta">
                              {p.path.length ? ` ${p.path.join(" › ")} · ` : " "}
                              {p.count} lien{p.count > 1 ? "s" : ""}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </>
                ) : (
                  <p className="doc-list-meta">Aucune autre page n&apos;est à modifier : les liens restent bons.</p>
                )}
                {manual.length > 0 && <ManualList pages={manual} />}
              </div>
            )}
            {error && <p className="msg msg-error">{error}</p>}
            <p className="va-actions">
              {plan ? (
                <button type="button" className="btn-primary" onClick={apply} disabled={busy}>
                  {busy ? "En cours…" : mode === "rename" ? "Renommer →" : "Déplacer →"}
                </button>
              ) : (
                <button type="button" className="btn-primary" onClick={preview} disabled={busy}>
                  {busy ? "Calcul…" : "Voir les pages touchées →"}
                </button>
              )}
            </p>
          </>
        )}
      </div>
    </dialog>
  );
}

function ManualList({ pages }: { pages: { id: string; title: string; unresolved: number }[] }) {
  return (
    <div className="msg msg-unsaved">
      À corriger à la main (Google Docs ou lien ambigu) :
      <ul>
        {pages.map((p) => (
          <li key={p.id}>
            {p.title} · {p.unresolved} lien{p.unresolved > 1 ? "s" : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
