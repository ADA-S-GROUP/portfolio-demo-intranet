import Link from "next/link";
import { KIT_DOCS, docHref, type DocKey, type SalesKit } from "@/lib/vente";

/** Sous-onglets d'un kit de vente : les documents que la personne voit (fiche, version founders, simulateur, PDF). */
export function VenteKitTabs({ kit, docs, current }: { kit: SalesKit; docs: DocKey[]; current: DocKey }) {
  return (
    <nav className="cm-subtabs" aria-label={`${kit.company} · ${kit.operation}`}>
      {KIT_DOCS.filter((d) => docs.includes(d.key)).map((d) =>
        d.path === null ? (
          <a key={d.key} href={docHref(kit, d.key)} target="_blank" rel="noopener" className="cm-subtab">
            {d.label} ↗
          </a>
        ) : (
          <Link key={d.key} href={docHref(kit, d.key)} className={d.key === current ? "cm-subtab cm-subtab-active" : "cm-subtab"} aria-current={d.key === current ? "page" : undefined}>
            {d.label}
          </Link>
        ),
      )}
    </nav>
  );
}
