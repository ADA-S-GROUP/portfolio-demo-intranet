import Link from "next/link";

const TABS = [
  { href: "/dashboards/sales", label: "Mes chiffres" },
  { href: "/dashboards/sales/equipe", label: "L'équipe" },
];

/** Sous-onglets de Tableaux de bord › Sales. `query` = paramètres gardés d'un onglet à l'autre (Conseiller, opération, semaine). */
export function SalesTabs({ current, query }: { current: string; query: string }) {
  return (
    <nav className="cm-subtabs" aria-label="Sales">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={`${t.href}${query ? `?${query}` : ""}`}
          className={t.href === current ? "cm-subtab cm-subtab-active" : "cm-subtab"}
          aria-current={t.href === current ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
