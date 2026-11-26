import { redirect } from "next/navigation";

/** Ancienne adresse : le ticketing vit dans Opérations. */
export default function Page() {
  redirect("/operations/ticketing");
}
