import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { requireView } from "@/lib/auth/views";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { VenteKitTabs } from "@/components/ressources/VenteKitTabs";
import { FaqSearch } from "@/components/ressources/FaqSearch";
import { ThemeNav } from "@/components/ressources/ThemeNav";
import { FICHE_THEMES, docOf, getKitScenario, getSalesKit, readSalesFile, viewerLabel, visibleDocs, watermarkUrl, withScenario, withViewer } from "@/lib/vente";
import { todayParis } from "@/lib/queries/levees";

/**
 * Fiche de pitch d'un kit (version équipe ou founders) : fragment HTML du dossier de contenu (texte maison). Le
 * document n'est rendu que si la personne le voit (réglage des founders) ; sinon retour à la liste des kits.
 */
export async function FicheView({ slug, doc }: { slug: string; doc: "fiche" | "fiche-founders" }) {
  const { user } = await requireView("/ressources/vente");
  const kit = getSalesKit(slug);
  if (!kit) notFound();
  const docs = await visibleDocs(kit, user);
  if (!docs.includes(doc)) notFound();
  const founders = doc === "fiche-founders";
  const style = { "--wm": watermarkUrl(user, todayParis().split("-").reverse().join("/")) } as CSSProperties;
  const head = (
    <>
      <span className="eyebrow">Ressources › <Link href="/ressources/vente">Ressources de vente</Link></span>
      <h1>{kit.company} · fiche de pitch{founders ? ", version founders" : ""}.</h1>
      <p className="subtitle">Opération {kit.operation} · guide des conseillers pour les rendez-vous, les lives et les questions difficiles. {kit.version}.</p>
      <RessourcesTabs current="/ressources/vente" />
      <VenteKitTabs kit={kit} docs={docs} current={doc} />
    </>
  );
  if (kit.ficheAsPdf) {
    const src = `/api/ressources/vente/${kit.slug}/${founders ? "pdf" : "pdf-experts"}`;
    return (
      <section>
        {head}
        <p className="vente-pdf-bar">
          <span>Confidentiel · ne pas faire de capture ni communiquer · <b>{viewerLabel(user)}</b></span>
          <a href={src} target="_blank" rel="noopener">Ouvrir en plein écran ↗</a>
        </p>
        <div className="vente-pdf" style={style}>
          <iframe src={`${src}#view=FitH`} title={`Fiche de pitch ${kit.company}`} />
          <div className="vente-pdf-wm" aria-hidden="true" />
        </div>
        <p className="footnote">Document interne Société Exemple, nominatif, à ne pas transmettre aux membres ni capturer.</p>
      </section>
    );
  }
  // Un emplacement vide juste avant les questions-réponses reçoit la recherche (`FaqSearch`, rendue par portail) :
  // le fragment reste d'un seul bloc (ses sections ne doivent pas être coupées).
  const scenario = await getKitScenario(kit);
  const html = withViewer(withScenario((await readSalesFile(kit, docOf(doc).file)).toString("utf8"), kit, scenario), user).replace(
    "<div data-faq-root",
    '<div class="pitch-search-slot"></div><div data-faq-root',
  );
  const hasFaq = html.includes("pitch-search-slot");
  const themes = FICHE_THEMES.filter((t) => html.includes(`id="${t.id}"`));
  const pdf = `/api/ressources/vente/${kit.slug}/${founders ? "pdf" : "pdf-experts"}`;
  return (
    <section>
      {head}
      <p className="vente-pdf-bar">
        <span>
          {founders ? "Version founders, sous NDA" : "Confidentiel"} · ne pas faire de capture ni communiquer · <b>{viewerLabel(user)}</b>
        </span>
        {docs.includes(founders ? "pdf" : "pdf-experts") && <a href={pdf} target="_blank" rel="noopener">Version PDF ↗</a>}
      </p>
      {themes.length > 0 && <ThemeNav themes={themes} />}
      <article className="pitch pitch-wm" style={style}>
        <div dangerouslySetInnerHTML={{ __html: html }} />
        {hasFaq && <FaqSearch />}
      </article>
      <p className="footnote">Document interne Société Exemple, nominatif, à ne pas transmettre aux membres ni capturer.</p>
    </section>
  );
}
