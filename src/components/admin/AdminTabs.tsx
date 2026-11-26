import Link from "next/link";

const TABS = [
  { href: "/admin/utilisateurs", label: "Utilisateurs" },
  { href: "/admin/invites", label: "Invités" },
  { href: "/admin/acces", label: "Accès aux vues" },
  { href: "/admin/listes", label: "Listes d'options" },
  { href: "/admin/taches", label: "Tâches des opérations" },
];

/** Onglets de la rubrique Administration. Ajouter un écran d'administration = une entrée ici (et dans nav.ts). */
export function AdminTabs({ current }: { current: string }) {
  return (
    <nav className="tabs" aria-label="Administration">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === current ? "tab tab-active" : "tab"} aria-current={t.href === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
