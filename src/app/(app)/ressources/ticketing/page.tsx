import { redirect } from "next/navigation";

/** Le ticketing a quitté Ressources : c'est un outil opérationnel (Opérations › Ticketing). */
export default function Page() {
  redirect("/operations/ticketing");
}
