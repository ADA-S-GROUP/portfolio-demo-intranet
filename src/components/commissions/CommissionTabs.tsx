import Link from "next/link";

const TABS = [
  { href: "/dashboards/commissions", label: "Calculateur" },
  { href: "/dashboards/commissions/suivi", label: "Suivi des factures" },
  { href: "/dashboards/commissions/couts", label: "Coûts" },
];

/** Sous-onglets de Tableaux de bord › Commissions. `scoped` (chacun ses commissions) : pas d'onglet Coûts (vue globale). */
export function CommissionTabs({ current, scoped = false }: { current: string; scoped?: boolean }) {
  return (
    <nav className="cm-subtabs" aria-label="Commissions">
      {TABS.filter((t) => !scoped || t.href !== "/dashboards/commissions/couts").map((t) => (
        <Link key={t.href} href={t.href} className={t.href === current ? "cm-subtab cm-subtab-active" : "cm-subtab"} aria-current={t.href === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
