import { requireView } from "@/lib/auth/views";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { MediaList } from "@/components/ressources/MediaList";
import { getMediaAppearances, getMediaNames } from "@/lib/queries/medias";
import { getOptionLists } from "@/lib/queries/options";
import { todayParis } from "@/lib/queries/levees";

export const metadata = { title: "Médias — Portail Démo" };

/** Ressources : les passages des dirigeants dans les médias, à partager aux investisseurs (et dans les signatures Attio). */
export default async function MediasPage() {
  const { user } = await requireView("/ressources/medias");
  const [items, mediaNames, lists] = await Promise.all([getMediaAppearances(), getMediaNames(), getOptionLists()]);
  return (
    <section>
      <span className="eyebrow">Ressources</span>
      <h1>Dans les médias.</h1>
      <p className="subtitle">
        Les interventions des dirigeants, à glisser dans un mail d&apos;investissement ou une signature Attio. Ajoutez-les au fil de l&apos;eau.
      </p>
      <RessourcesTabs current="/ressources/medias" />
      <MediaList items={items} mediaNames={mediaNames} speakers={{ items: lists.media_speaker, isAdmin: user.role === "admin" }} today={todayParis()} />
      <p className="footnote">Ajout, modification et suppression ouverts à toute l&apos;équipe. La liste des intervenants se modifie dans Administration › Listes d&apos;options.</p>
    </section>
  );
}
