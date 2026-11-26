import Link from "next/link";
import { HUB_ADMIN_URL } from "@/lib/kyc";

const TABS = [
  { href: "/dashboards/kyc", label: "Suivi" },
  { href: "/dashboards/kyc/consignes", label: "Consignes & commentaires" },
  { href: "/dashboards/kyc/hors-agrement", label: "Hors agrément" },
];

/** Sous-onglets de Tableaux de bord › KYC, avec les raccourcis utiles pendant le traitement (pays agréés, Hub). */
export function KycTabs({ current }: { current: string }) {
  return (
    <div className="kyc-tabs">
      <nav className="cm-subtabs" aria-label="KYC">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} className={t.href === current ? "cm-subtab cm-subtab-active" : "cm-subtab"} aria-current={t.href === current ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="kyc-shortcuts">
        <Link href="/ressources/pays" className="btn-secondary btn-small">Pays agréés →</Link>
        <a href={HUB_ADMIN_URL} target="_blank" rel="noreferrer" className="btn-secondary btn-small">Back-office Hub ↗</a>
      </div>
    </div>
  );
}
