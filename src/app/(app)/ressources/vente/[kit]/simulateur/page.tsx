import Link from "next/link";
import { notFound } from "next/navigation";
import { requireView } from "@/lib/auth/views";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { VenteKitTabs } from "@/components/ressources/VenteKitTabs";
import { getSalesKit, visibleDocs } from "@/lib/vente";

export async function generateMetadata({ params }: { params: Promise<{ kit: string }> }) {
  const kit = getSalesKit((await params).kit);
  return { title: `${kit ? `${kit.company} · simulateur` : "Simulateur"} — Portail Démo` };
}

/** Simulateur d'un kit de vente : page autonome servie par /api/ressources/vente/<kit>/simulateur, dans un cadre isolé. */
export default async function SimulateurPage({ params }: { params: Promise<{ kit: string }> }) {
  const { user } = await requireView("/ressources/vente");
  const kit = getSalesKit((await params).kit);
  if (!kit) notFound();
  const docs = await visibleDocs(kit, user);
  if (!docs.includes("simulateur")) notFound();
  const src = `/api/ressources/vente/${kit.slug}/simulateur`;
  return (
    <section>
      <span className="eyebrow">Ressources › <Link href="/ressources/vente">Ressources de vente</Link></span>
      <h1>{kit.company} · simulateur et FAQ.</h1>
      <p className="subtitle">
        Faites varier le montant, le scénario, l&apos;horizon, la dilution et la fiscalité, avec et sans intermédiaire. Simulation non contractuelle.{" "}
        <a href={src} target="_blank" rel="noopener">Ouvrir en plein écran ↗</a>
      </p>
      <RessourcesTabs current="/ressources/vente" />
      <VenteKitTabs kit={kit} docs={docs} current="simulateur" />
      <iframe className="vente-frame" src={src} title={`Simulateur ${kit.company} · ${kit.operation}`} sandbox="allow-scripts" allow="clipboard-write" />
    </section>
  );
}
