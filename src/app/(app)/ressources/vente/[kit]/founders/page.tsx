import { FicheView } from "@/components/ressources/FicheView";
import { getSalesKit } from "@/lib/vente";

export async function generateMetadata({ params }: { params: Promise<{ kit: string }> }) {
  const kit = getSalesKit((await params).kit);
  return { title: `${kit ? `${kit.company} · version founders` : "Ressources de vente"} — Portail Démo` };
}

/** Fiche de pitch, version founders : chiffres exacts de la data room (founders seulement par défaut). */
export default async function FicheFoundersPage({ params }: { params: Promise<{ kit: string }> }) {
  return <FicheView slug={(await params).kit} doc="fiche-founders" />;
}
