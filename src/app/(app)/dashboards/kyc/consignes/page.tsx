import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { KycComments, KycGuidelines } from "@/components/kyc/KycProcess";
import { KycTabs } from "@/components/kyc/KycTabs";
import { getKycComments, getKycGuidelines } from "@/lib/queries/kycProcess";

export const metadata = { title: "Consignes KYC — Portail Démo" };

/** Tableaux de bord › KYC › Consignes & commentaires : le process à suivre et les commentaires types à coller dans Hub. */
export default async function KycProcessPage() {
  await requireView("/dashboards/kyc");
  const [guidelines, comments] = await Promise.all([getKycGuidelines(), getKycComments()]);
  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>KYC.</h1>
      <p className="subtitle">Le process à suivre pour traiter un KYC, et les commentaires types à saisir dans Hub.</p>
      <DashboardTabs current="/dashboards/kyc" />
      <KycTabs current="/dashboards/kyc/consignes" />

      <h2 className="section-title">Les consignes.</h2>
      <p className="section-text">
        Le process, étape par étape. L&apos;objectif : un KYC juste du premier coup, pour que la double vérification de
        le prestataire KYC sur les offres publiques passe sans aller-retour avec l&apos;investisseur.
      </p>
      <KycGuidelines items={guidelines} />

      <h2 className="section-title">Les commentaires types.</h2>
      <p className="section-text">
        Le commentaire saisi dans Hub part dans la notification à l&apos;investisseur et remonte dans Attio, où le mail
        de relance le reprend : toujours le même mot pour le même cas. Un clic sur un commentaire le copie.
      </p>
      <KycComments items={comments} />

      <p className="footnote">Ajout, modification et suppression ouverts à toute l&apos;équipe ; chaque élément garde qui l&apos;a modifié en dernier.</p>
    </section>
  );
}
