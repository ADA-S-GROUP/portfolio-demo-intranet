import { SectionTabs } from "@/components/SectionTabs";

/** Onglets de la rubrique Ressources : ses vues de `NAV` (src/lib/nav.ts) visibles par l'utilisateur. */
export function RessourcesTabs({ current }: { current: string }) {
  return <SectionTabs section="/ressources" current={current} label="Ressources" />;
}
