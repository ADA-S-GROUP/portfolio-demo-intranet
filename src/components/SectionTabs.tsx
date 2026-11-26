import Link from "next/link";
import type { ReactNode } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import { viewFilter } from "@/lib/auth/views";
import { NAV } from "@/lib/nav";

/**
 * Onglets d'une rubrique : ses vues (`children` de `NAV`) que l'utilisateur a le droit de voir (Administration ›
 * Accès aux vues). `extra(href)` = contenu ajouté dans un onglet (pastille) ; `after` = à droite des onglets.
 */
export async function SectionTabs({
  section,
  current,
  label,
  extra,
  after,
}: {
  section: string;
  current: string;
  label: string;
  extra?: Record<string, ReactNode>;
  after?: ReactNode;
}) {
  const user = await getCurrentUser();
  const canSee = user ? await viewFilter(user) : () => false;
  const tabs = (NAV.find((n) => n.href === section)?.children ?? []).filter((c) => canSee(c.href));
  return (
    <nav className="tabs" aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === current ? "tab tab-active" : "tab"} aria-current={t.href === current ? "page" : undefined}>
          {t.label}
          {extra?.[t.href]}
        </Link>
      ))}
      {after}
    </nav>
  );
}
