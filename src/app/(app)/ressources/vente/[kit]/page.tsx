import { FicheView } from "@/components/ressources/FicheView";
import { getSalesKit } from "@/lib/vente";

export async function generateMetadata({ params }: { params: Promise<{ kit: string }> }) {
  const kit = getSalesKit((await params).kit);
  return { title: `${kit ? `${kit.company} · ${kit.operation}` : "Ressources de vente"} — Portail Démo` };
}

/** Fiche de pitch, version équipe (chiffres confidentiels arrondis, nom de la personne affiché). */
export default async function FichePage({ params }: { params: Promise<{ kit: string }> }) {
  return <FicheView slug={(await params).kit} doc="fiche" />;
}
