import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { ListEditButton } from "@/components/ressources/ListEditButton";
import { getOptionLists } from "@/lib/queries/options";

export const metadata = { title: "Pays agréés — Portail Démo" };

/** Ressources : les pays agréés, à vérifier avant d'embarquer un investisseur qui réside à l'étranger. Liste d'options `approved_country`. */
export default async function PaysPage() {
  const { user } = await requireView("/ressources/pays");
  const { approved_country: countries } = await getOptionLists();
  const isAdmin = user.role === "admin";
  return (
    <section>
      <span className="eyebrow">Ressources</span>
      <h1>Pays agréés.</h1>
      <p className="subtitle">La liste à jour des pays agréés : vérifiez-la avant d&apos;embarquer un investisseur qui réside à l&apos;étranger.</p>
      <RessourcesTabs current="/ressources/pays" />
      <div className="pays-head">
        <span className="te-count">{countries.length} pays</span>
        {isAdmin && <ListEditButton list="approved_country" items={countries} />}
      </div>
      {countries.length === 0 ? (
        <div className="card-empty">Aucun pays dans la liste pour l&apos;instant.</div>
      ) : (
        <ul className="pays">
          {[...countries].sort((a, b) => a.label.localeCompare(b.label, "fr")).map((c) => (
            <li key={c.label} className="pays-item">{c.label}</li>
          ))}
        </ul>
      )}
      <p className="footnote">
        Un pays absent de la liste : posez la question dans <Link href="/operations/ticketing">Opérations › Ticketing</Link> avant
        d&apos;aller plus loin.{" "}
        {isAdmin ? "Vous pouvez modifier la liste (bouton ci-dessus, ou Administration › Listes d'options)." : "La liste est tenue par les administrateurs."}
      </p>
    </section>
  );
}
