import { redirect } from "next/navigation";
/** Ancienne rubrique « Monitoring », remplacée par « Tableaux de bord » : le suivi des KYC y est l'onglet KYC. */
export default function Page() {
  redirect("/dashboards/kyc");
}
