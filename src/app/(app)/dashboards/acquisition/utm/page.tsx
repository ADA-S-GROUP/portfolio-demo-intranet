import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { AcquisitionTabs } from "@/components/dashboards/AcquisitionTabs";
import { CopyPrompt } from "@/components/dashboards/CopyPrompt";
import { UtmBuilder } from "@/components/dashboards/UtmBuilder";
import { getUtmDestinations, getUtmLinks, getUtmUsage } from "@/lib/queries/utm";
import { MEDIUMS, PARAM_INFO, SOURCES, TEMPLATES, UTM_PARAMS, WRITING_RULES } from "@/lib/utm";

export const metadata = { title: "Créer un lien UTM — Portail Démo" };

/**
 * Tableaux de bord › Acquisition › Créer un lien UTM : générateur guidé par la nomenclature UTM (modèle par canal,
 * valeurs autorisées, rôle de chaque paramètre), avec les valeurs déjà utilisées dans Attio et l'historique des liens.
 */
export default async function UtmPage() {
  await requireView("/dashboards/acquisition");
  const [usage, destinations, links] = await Promise.all([getUtmUsage(), getUtmDestinations(), getUtmLinks()]);

  // Consigne pour Claude : la nomenclature complète et les campagnes récentes, pour décrire son cas en langage courant
  const recentCampaigns = usage.utm_campaign
    .slice(0, 40)
    .map((u) => `- ${u.value}${u.sources.length ? ` (source : ${u.sources.join(", ")})` : ""}`)
    .join("\n");
  const claudePrompt = `Aide-moi à créer un lien UTM pour Société Exemple en respectant notre nomenclature. Je te décris mon cas à la fin ; réponds avec le lien final prêt à copier, puis une ligne par paramètre pour justifier la valeur choisie. Si une information manque (destination, date, nom du partenaire…), pose-moi la question au lieu d'inventer.

Règles d'écriture :
${WRITING_RULES.map((r) => `- ${r}`).join("\n")}
- Aucun caractère spécial : pas de parenthèse, crochet, slash, deux-points, apostrophe, &, ? ou #.

Rôle des paramètres :
${UTM_PARAMS.map((p) => `- ${p} : ${PARAM_INFO[p].role} (ex. ${PARAM_INFO[p].example})`).join("\n")}

utm_source autorisées (liste fermée) :
${SOURCES.map((s) => `- ${s.value} : ${s.use}`).join("\n")}

utm_medium autorisés (liste fermée) :
${MEDIUMS.map((m) => `- ${m.value} : ${m.use}`).join("\n")}

Modèles par canal (source / medium / campagne / content) :
${TEMPLATES.map((t) => `- ${t.label} : ${t.fixed.utm_source ?? "?"} / ${t.fixed.utm_medium ?? "?"} / ${t.fixed.utm_campaign ?? t.hints.utm_campaign?.example ?? "?"} / ${t.fixed.utm_content ?? t.hints.utm_content?.text ?? "vide"}${t.where ? `. ${t.where}` : ""}`).join("\n")}

Destinations habituelles : https://example.com/inscription (formulaire), https://demo.example/ (site).

Campagnes déjà utilisées (les plus récentes), à réutiliser si c'est la même opération :
${recentCampaigns || "(aucune)"}

Mon cas : [décrivez ici où le lien sera diffusé, par qui, quand, et vers quelle page]`;

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Acquisition.</h1>
      <p className="subtitle">D&apos;où viennent les leads investisseurs, et combien chaque canal en amène.</p>
      <DashboardTabs current="/dashboards/acquisition" />
      <AcquisitionTabs current="/dashboards/acquisition/utm" />

      <h2 className="section-title">Créer un lien UTM.</h2>
      <p className="section-text">
        Un lien bien tracé, c&apos;est un lead rangé tout seul dans le bon canal. Choisissez le cas : la source et le medium se
        remplissent selon la nomenclature, et chaque champ propose les valeurs déjà utilisées dans Attio. Survolez le « i »
        pour savoir à quoi sert chaque paramètre.
      </p>
      <ul className="utm-rules">
        {WRITING_RULES.map((r) => <li key={r}>{r}</li>)}
      </ul>

      <UtmBuilder usage={usage} destinations={destinations} links={links} />

      <h2 className="section-title">Un cas qui ne rentre dans aucune case.</h2>
      <p className="section-text">
        Copiez cette consigne dans Claude, décrivez votre cas en une phrase à la fin : il rend le lien selon la nomenclature,
        en réutilisant les campagnes existantes.
      </p>
      <CopyPrompt text={claudePrompt} />

      <details className="utm-ref-details">
        <summary className="section-title utm-ref-summary">La nomenclature complète.</summary>
        <div className="utm-ref-wrap">
          <table className="utm-ref">
            <thead>
              <tr><th>Cas</th><th>utm_source</th><th>utm_medium</th><th>utm_campaign</th><th>utm_content</th><th>Où et comment</th></tr>
            </thead>
            <tbody>
              {TEMPLATES.map((t) => (
                <tr key={t.key}>
                  <td>{t.label}</td>
                  <td><code>{t.fixed.utm_source}</code></td>
                  <td><code>{t.fixed.utm_medium}</code></td>
                  <td>{t.fixed.utm_campaign ? <code>{t.fixed.utm_campaign}</code> : t.hints.utm_campaign ? <>{t.hints.utm_campaign.text}{t.hints.utm_campaign.example && <> · <code>{t.hints.utm_campaign.example}</code></>}</> : "·"}</td>
                  <td>{t.fixed.utm_content ? <code>{t.fixed.utm_content}</code> : t.hints.utm_content?.text ?? "·"}</td>
                  <td>{t.where || "·"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="footnote">
        Nomenclature UTM (standard de l'équipe marketing). Les valeurs hors nomenclature restent possibles, signalées à la
        saisie ; seul le format (minuscules, chiffres, tiret, underscore) est imposé. Liens ouverts à toute l&apos;équipe.
      </p>
    </section>
  );
}
