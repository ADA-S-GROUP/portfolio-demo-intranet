import { Suspense } from "react";
import { ActionPencil } from "@/components/journal/ActionPencil";
import { SectionTabs } from "@/components/SectionTabs";
import { currentCanSee } from "@/lib/auth/views";
import { getFirstLeadDay } from "@/lib/queries/actionLog";

/**
 * Onglets de la rubrique Tableaux de bord : les vues de `NAV` (src/lib/nav.ts) que l'utilisateur peut voir
 * (Administration › Accès aux vues). Porte aussi le crayon « Noter une action » (journal des actions, Opérations),
 * présent sur tous les onglets pour qui voit le journal.
 */
export async function DashboardTabs({ current }: { current: string }) {
  const [firstDay, journal] = await Promise.all([getFirstLeadDay(), currentCanSee("/operations/journal")]);
  return (
    <SectionTabs
      section="/dashboards"
      current={current}
      label="Tableaux de bord"
      after={
        journal && (
          <Suspense fallback={null}>
            <ActionPencil firstDay={firstDay} />
          </Suspense>
        )
      }
    />
  );
}
