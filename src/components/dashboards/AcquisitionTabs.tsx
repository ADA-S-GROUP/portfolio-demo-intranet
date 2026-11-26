import Link from "next/link";

const TABS = [
  { href: "/dashboards/acquisition", label: "Analyse" },
  { href: "/dashboards/acquisition/utm", label: "Créer un lien UTM" },
];

/** Sous-onglets de Tableaux de bord › Acquisition : l'analyse des canaux et le générateur de liens UTM. */
export function AcquisitionTabs({ current }: { current: string }) {
  return (
    <nav className="cm-subtabs" aria-label="Acquisition">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === current ? "cm-subtab cm-subtab-active" : "cm-subtab"} aria-current={t.href === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
