"use client";

import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { kindForPage } from "@/lib/actionLog";
import { ActionDialog } from "./ActionDialog";

/**
 * Crayon flottant des tableaux de bord : on vient de repérer un problème, on note tout de suite l'action décidée.
 * Le type d'action est présélectionné selon l'onglet (Stack & erreurs, Vue cohortes), sinon on le choisit d'abord.
 * Les cohortes proposées suivent la granularité affichée (semaine / mois) quand la page en a une.
 */
export function ActionPencil({ firstDay }: { firstDay: string }) {
  const [open, setOpen] = useState(false);
  const sp = useSearchParams();
  const path = usePathname();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  return (
    <>
      <button type="button" className="al-pencil" onClick={() => setOpen(true)} aria-label="Noter une action" title="Noter une action">
        <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
          <path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5zM11.5 5.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="al-pencil-text">Noter une action</span>
      </button>
      <ActionDialog open={open} onClose={() => setOpen(false)} today={today} firstDay={firstDay} initialGranularity={sp.get("g") === "mois" ? "month" : "week"} initialKind={kindForPage(path)} showJournalLink />
    </>
  );
}
