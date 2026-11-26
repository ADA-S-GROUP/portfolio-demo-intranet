"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { importProcessMap } from "@/app/(app)/ressources/documentation/actions";
import type { ImportPlan } from "@/lib/docs/edit";

const LABEL: Record<string, string> = { priorite: "prio", statut: "texte", video: "vidéo", reste: "reste à faire" };

/**
 * Report, une fois, de l'ancien tableau écrit à la main dans « Cartographie des process » vers les propriétés des pages.
 * Seules les propriétés vides (ou un statut hors vocabulaire) sont remplies : rien n'est écrasé.
 */
export function MapImport({ plan }: { plan: ImportPlan }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = plan.pages.length;

  async function run() {
    setBusy(true);
    const res = await importProcessMap();
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: res.error });
    setMsg({
      ok: !res.failed.length,
      text: `${res.pages} page${res.pages > 1 ? "s" : ""} mise${res.pages > 1 ? "s" : ""} à jour.` + (res.failed.length ? ` Non appliqué : ${res.failed.join(" ; ")}` : ""),
    });
    router.refresh();
  }

  if (msg) return <p className={msg.ok ? "msg msg-info" : "msg msg-error"}>{msg.text}</p>;
  return (
    <div className="doc-map-import">
      <p>
        <strong>L&apos;ancien tableau de « {plan.source?.title} » a encore {n} page{n > 1 ? "s" : ""} à reporter</strong> dans leurs propriétés
        (prio, texte, vidéo, reste à faire). Seules les propriétés vides sont remplies : rien n&apos;est écrasé.
      </p>
      <details>
        <summary>Voir le détail</summary>
        <ul>
          {plan.pages.map((p) => (
            <li key={p.id}>
              {p.title} :{" "}
              {p.changes.map((c) => `${LABEL[c.key] ?? c.key} ${c.from ? `« ${c.from} » → ` : ""}« ${c.to} »`).join(" · ")}
            </li>
          ))}
        </ul>
        {plan.missing.length > 0 && <p className="doc-list-meta">Pages introuvables (ou Google Docs) : {plan.missing.join(", ")}.</p>}
      </details>
      <button type="button" className="btn-primary" onClick={run} disabled={busy}>
        {busy ? "Report en cours…" : "Reporter dans les pages →"}
      </button>
    </div>
  );
}
