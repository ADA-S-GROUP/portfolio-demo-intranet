import { redirect } from "next/navigation";
/** Ancienne rubrique « Monitoring », remplacée par « Tableaux de bord ». */
export default function Page() {
  redirect("/dashboards");
}
