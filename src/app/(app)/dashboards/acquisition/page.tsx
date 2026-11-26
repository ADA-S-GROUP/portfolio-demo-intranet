import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { DonutChart, type Slice } from "@/components/charts/DonutChart";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { AcquisitionTabs } from "@/components/dashboards/AcquisitionTabs";
import { InfoTip } from "@/components/InfoTip";
import { CopyPrompt } from "@/components/dashboards/CopyPrompt";
import { SourceCombosTable } from "@/components/dashboards/SourceCombosTable";
import { FiltersForm } from "@/components/dashboards/FiltersForm";
import { lastDays, parseFilters, type SearchParams } from "@/lib/filters";
import { DEF } from "@/lib/definitions";
import { fmtEurCompact, fmtInt, fmtPct } from "@/lib/format";
import { attioPersonUrl } from "@/lib/cohortTargets";
import {
  CHANNELS,
  CHANNEL_LEADS_MAX,
  getChannelByPeriod,
  getChannelLeads,
  getChannelSources,
  getChannelTotals,
  getInvestedReconciliation,
  getSourceCombos,
  getTrackedVocabulary,
  QUALIFY_EXPORT_MAX,
  COMBOS_MAX,
  getSourceMismatch,
  getSourceSplits,
  type QualifyCase,
  type Split,
} from "@/lib/queries/acquisition";
import type { SourceDim } from "@/lib/queries/dashboards";

export const metadata = { title: "Acquisition — Portail Démo" };

/**
 * Palette catégorielle validée (ordre fixe, jamais cyclée) ; « Autres » en gris : renseigné, mais regroupé (le détail
 * se déplie). Ce qui manque (vide, « à définir ») n'a pas de couleur : il est dessiné en creux (EMPTY).
 */
const COLORS: Record<string, string> = {
  Meta: "#2a78d6",
  LinkedIn: "#eb6834",
  "Google Ads": "#1baf7a",
  "Partenaire A": "#eda100",
  "Partenaire B": "#e87ba4",
  Outbound: "#008300",
  Referral: "#4a3aa7",
  "Newsletter maison": "#e34948",
  Autres: "#8f8a80",
};
const PALETTE = Object.values(COLORS).filter((c) => c !== COLORS.Autres);
const EMPTY = "#f6f4ee";

/** Canal reconnu dans le libellé d'une valeur Attio (« NL tierce / Partenaire B » → Partenaire B) : même couleur partout. */
const NAME_TO_CHANNEL: [RegExp, string][] = [
  [/partenaire[ -]b/i, "Partenaire B"],
  [/meta|facebook|instagram/i, "Meta"],
  [/linkedin/i, "LinkedIn"],
  [/google/i, "Google Ads"],
  [/partenaire[ -]a/i, "Partenaire A"],
  [/news?letter maison/i, "Newsletter maison"],
  [/outbound/i, "Outbound"],
  [/bouche|apporteur|parrain|referral/i, "Referral"],
];
const TO_DEFINE = /^\s*[aàÀ] d[ée]finir/i;

/**
 * Anneau d'une source Attio. Une valeur garde sa couleur quelle que soit la période : celle du canal qu'elle nomme,
 * sinon la suivante de la palette dans l'ordre « depuis le début ». Au-delà de la palette : « Autres » (détail
 * dépliable). Vide et « à définir » : en creux, en fin d'anneau, chacun avec un lien vers ses leads à qualifier.
 */
function sourceSlices(split: Split, toQualifyHref: (cas: QualifyCase) => string): Slice[] {
  const color = new Map<string, string>();
  const used = new Set<string>();
  for (const v of split.order) {
    if (TO_DEFINE.test(v)) continue;
    const ch = NAME_TO_CHANNEL.find(([re]) => re.test(v))?.[1];
    if (ch && !used.has(COLORS[ch])) {
      color.set(v, COLORS[ch]);
      used.add(COLORS[ch]);
    }
  }
  const free = PALETTE.filter((c) => !used.has(c));
  for (const v of split.order) {
    if (color.has(v) || TO_DEFINE.test(v)) continue;
    const c = free.shift();
    if (!c) break;
    color.set(v, c);
  }
  const slices: Slice[] = [];
  const other: { label: string; value: number }[] = [];
  const missing: Slice[] = [];
  for (const r of split.rows) {
    if (r.value == null) missing.push({ label: "Non renseigné", value: r.leads, color: EMPTY, empty: true, href: toQualifyHref("vide") });
    else if (TO_DEFINE.test(r.value)) missing.unshift({ label: r.value, value: r.leads, color: EMPTY, empty: true, href: toQualifyHref("adefinir") });
    else if (color.has(r.value)) slices.push({ label: r.value, value: r.leads, color: color.get(r.value)! });
    else other.push({ label: r.value, value: r.leads });
  }
  if (other.length) {
    slices.push({ label: "Autres", value: other.reduce((t, o) => t + o.value, 0), color: COLORS.Autres, detail: other });
  }
  return [...slices, ...missing];
}

const SOURCE_TITLES: Record<SourceDim, string> = {
  l1: "source trackée niveau 1",
  l2: "source trackée niveau 2",
  channel: "lead channel",
};
const CASE_TITLES: Record<NonNullable<QualifyCase>, string> = { vide: "vide", adefinir: "« À définir »" };

export default async function AcquisitionPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards/acquisition");
  const sp = await searchParams;
  const filters = parseFilters(sp);
  // Tableau par période : nombre de leads (défaut) ou somme investie par ces leads, par canal
  const showInvested = (Array.isArray(sp.vue) ? sp.vue[0] : sp.vue) === "investi";
  const allTime = !filters.from && !filters.to;
  // Zoom sur un canal (clic sur son nom) : ce qu'il contient, valeurs brutes et leads
  const canalParam = Array.isArray(sp.canal) ? sp.canal[0] : sp.canal;
  const zoom = CHANNELS.find((c) => c === canalParam) ?? null;
  // Leads à qualifier sur une source (clic sur « Non renseigné » / « À définir » d'un anneau)
  const videParam = Array.isArray(sp.vide) ? sp.vide[0] : sp.vide;
  const vide = (["l1", "l2", "channel"] as const).find((d) => d === videParam) ?? null;
  // Champ vide, valeur « À définir », ou les deux (lien des saisies à reprendre)
  const casParam = Array.isArray(sp.cas) ? sp.cas[0] : sp.cas;
  const cas: QualifyCase = casParam === "vide" || casParam === "adefinir" ? casParam : null;
  // La période (date d'entrée des leads) vaut pour tous les tableaux ; défaut = depuis le début
  const [splits, mismatch, combos, totals, byPeriod, recon, zoomSources, zoomLeads, vocabulary] = await Promise.all([
    getSourceSplits(filters),
    getSourceMismatch(filters),
    vide ? getSourceCombos(filters, vide, cas) : Promise.resolve(null),
    getChannelTotals(filters),
    getChannelByPeriod(filters),
    allTime ? getInvestedReconciliation() : Promise.resolve(null),
    zoom ? getChannelSources(filters, zoom) : Promise.resolve([]),
    zoom ? getChannelLeads(filters, zoom) : Promise.resolve([]),
    vide ? getTrackedVocabulary() : Promise.resolve([]),
  ]);

  const total = totals.reduce(
    (t, r) => ({
      leads: t.leads + r.leads, hub: t.hub + r.hub, kyc: t.kyc + r.kyc, clients: t.clients + r.clients, invested: t.invested + r.invested,
    }),
    { leads: 0, hub: 0, kyc: 0, clients: 0, invested: 0 },
  );

  // Tableau croisé période × canal
  const periods = new Map<string, { label: string; counts: Record<string, number>; amounts: Record<string, number> }>();
  for (const r of byPeriod) {
    const p = periods.get(r.start) ?? { label: r.label, counts: {}, amounts: {} };
    p.counts[r.channel] = r.leads;
    p.amounts[r.channel] = r.invested;
    periods.set(r.start, p);
  }
  const rows = [...periods.entries()].sort(([a], [b]) => a.localeCompare(b));
  const sumOf = (o: Record<string, number>) => Object.values(o).reduce((s, v) => s + v, 0);
  const colTotal = (c: string, key: "counts" | "amounts") => rows.reduce((s, [, p]) => s + (p[key][c] ?? 0), 0);
  const cell = (v: number | undefined) => (!v ? "·" : showInvested ? fmtEurCompact(v) : fmtInt(v));
  const frDate = (d: string) => d.split("-").reverse().join("/");
  const periodText = allTime
    ? "depuis le premier lead"
    : filters.from && filters.to ? `du ${frDate(filters.from)} au ${frDate(filters.to)}`
    : filters.from ? `depuis le ${frDate(filters.from)}`
    : `jusqu'au ${frDate(filters.to!)}`;
  const keep = () => {
    const u = new URLSearchParams();
    if (filters.granularity === "month") u.set("g", "mois");
    if (showInvested) u.set("vue", "investi");
    return u;
  };
  const presetHref = (days: number | null) => {
    const u = keep();
    if (days) {
      const r = lastDays(days);
      u.set("du", r.du);
      u.set("au", r.au);
    }
    const q = u.toString();
    return `/dashboards/acquisition${q ? `?${q}` : ""}`;
  };
  const presets = [
    { label: "30 derniers jours", days: 30 },
    { label: "90 derniers jours", days: 90 },
    { label: "12 derniers mois", days: 365 },
    { label: "Depuis le début", days: null },
  ].map((p) => {
    const r = p.days ? lastDays(p.days) : null;
    const active = r ? filters.from === r.du && filters.to === r.au : allTime;
    return { ...p, href: presetHref(p.days), active };
  });
  const viewHref = (investi: boolean) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = Array.isArray(v) ? v[0] : v;
      if (k !== "vue" && val) u.set(k, val);
    }
    if (investi) u.set("vue", "investi");
    const q = u.toString();
    return `/dashboards/acquisition${q ? `?${q}` : ""}#periodes`;
  };
  /** Lien vers le zoom d'un canal (ou sa fermeture), en gardant période et vue. */
  const zoomHref = (channel: string | null) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = Array.isArray(v) ? v[0] : v;
      if (k !== "canal" && val) u.set(k, val);
    }
    if (channel) u.set("canal", channel);
    const q = u.toString();
    return `/dashboards/acquisition${q ? `?${q}` : ""}${channel ? "#canal" : ""}`;
  };
  /** Lien vers les leads à qualifier sur une source (ou sa fermeture), en gardant le reste de l'URL. */
  const videHref = (dim: SourceDim | null, which: QualifyCase = null) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = Array.isArray(v) ? v[0] : v;
      if (k !== "vide" && k !== "cas" && val) u.set(k, val);
    }
    if (dim) u.set("vide", dim);
    if (dim && which) u.set("cas", which);
    const q = u.toString();
    return `/dashboards/acquisition${q ? `?${q}` : ""}${dim ? "#a-qualifier" : ""}`;
  };
  const zoomTotal = zoomSources.reduce((t, r) => t + r.leads, 0);
  // Lecture d'« Autres » : sans aucune source, avec une utm_source non reconnue, avec seulement une source trackée
  const noSource = zoomSources.filter((r) => !r.utmSource && !r.l1 && !r.l2).reduce((t, r) => t + r.leads, 0);
  const withUtm = zoomSources.filter((r) => r.utmSource).reduce((t, r) => t + r.leads, 0);
  const trackedOnly = zoomTotal - noSource - withUtm;
  // Export des leads à qualifier (mêmes paramètres que la page) et consigne pour les faire analyser par Claude
  const exportHref = (() => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = Array.isArray(v) ? v[0] : v;
      if (val) u.set(k, val);
    }
    return `/api/acquisition/a-qualifier?${u.toString()}`;
  })();
  const vocabText = vocabulary
    .slice(0, 60)
    .map((v) => `- ${v.l1}${v.l2 ? ` › ${v.l2}` : ""} (${v.leads} leads)`)
    .join("\n");
  const claudePrompt = vide
    ? `Je te joins un export CSV (séparateur « ; ») de leads investisseurs de Société Exemple dont la ${SOURCE_TITLES[vide]} est ${cas === "vide" ? "vide" : cas === "adefinir" ? "« À définir »" : "vide ou « À définir »"} dans notre CRM Attio. Une ligne par lead.

Colonnes :
- record_id : identifiant de la fiche People dans Attio (à reprendre tel quel dans ta réponse)
- nom, entre_le (date de création du lead), etape (où il en est : Lead, R0, R1, Compte Hub, KYC, Client)
- utm_source, utm_medium, utm_campaign, utm_content, utm_term : paramètres du lien par lequel il est arrivé (utm_content = emplacement du bouton sur le site, ex. header-cta, card-stripe ; « undefined » = paramètre vide)
- source_declaree_l1 / source_declaree_l2 : ce que le lead a déclaré dans le formulaire
- lead_source : source renseignée dans Attio (Webflow ou sales : Google, Linkedin, Chat IA, Referral…)
- lead_support : comment il s'est inscrit (Formulaire, Site internet, Direct Hub…)
- source_trackee_l1 / source_trackee_l2 / lead_channel : ce qui est assigné aujourd'hui (souvent vide ou « À définir »)

Ta mission : proposer pour chaque lead une source trackée niveau 1 et niveau 2, en choisissant uniquement parmi les valeurs déjà utilisées ci-dessous (niveau 1 › niveau 2, avec leur fréquence). Si aucune ne convient, propose une nouvelle valeur en la signalant comme nouvelle.

${vocabText || "(aucune valeur encore utilisée)"}

Règles :
1. Ordre de confiance des signaux : utm_source / utm_medium / utm_campaign (lien tracé) > lead_source > source déclarée > utm_content seul (emplacement sur le site, donc trafic du site sans origine connue).
2. Si les signaux se contredisent, prends le plus fiable et baisse la confiance.
3. Si aucun signal ne permet de conclure, réponds « Indéterminé » plutôt que de deviner.

Rends-moi :
A. Un CSV « ; » avec les colonnes : record_id;source_trackee_l1;source_trackee_l2;confiance (haute / moyenne / faible);signal utilisé
B. La liste des règles de correspondance que tu as appliquées (ex. « utm_source = facebook → Ads › Meta »), avec le nombre de leads concernés, pour que je puisse les reporter en masse dans Attio et les ajouter au calcul des canaux de l'intranet.
C. Les cas ambigus ou les incohérences repérées (ex. lead_source et source déclarée qui se contredisent).`
    : "";

  const raw = (v: string | null) => (v ? <code className="acq-raw">{v}</code> : <span className="acq-empty">vide</span>);
  const frDay = (d: string) => d.split("-").reverse().join("/");

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Acquisition.</h1>
      <p className="subtitle">D&apos;où viennent les leads investisseurs, et combien chaque canal en amène.</p>
      <DashboardTabs current="/dashboards/acquisition" />
      <AcquisitionTabs current="/dashboards/acquisition" />

      <nav className="presets" aria-label="Périodes rapides">
        {presets.map((p) => (
          <Link key={p.label} href={p.href} className={p.active ? "preset-active" : undefined} aria-current={p.active ? "true" : undefined}>
            {p.label}
          </Link>
        ))}
      </nav>
      <FiltersForm
        action="/dashboards/acquisition"
        filters={filters}
        segments={false}
        hidden={showInvested ? { vue: "investi" } : {}}
      />

      <h2 className="section-title">D&apos;où viennent les leads.</h2>
      <p className="section-text">
        Leads investisseurs arrivés {periodText}, répartis selon trois champs de la fiche People dans Attio : la source
        trackée (niveau 1, puis niveau 2) et le lead channel. En couleur, ce qui est qualifié (« Autres » = renseigné
        mais regroupé, détail dépliable) ; en creux, ce qui manque : champ vide ou « À définir ». Cliquez dessus pour
        voir les leads à compléter.
      </p>
      <div className="chart-grid-3">
        <div className="chart-card">
          <h3 className="chart-title">Source trackée · niveau 1.</h3>
          <DonutChart slices={sourceSlices(splits.l1, (c) => videHref("l1", c))} centerLabel="leads" ariaLabel="Répartition des leads par source trackée, niveau 1" compact />
        </div>
        <div className="chart-card">
          <h3 className="chart-title">Source trackée · niveau 2.</h3>
          <DonutChart slices={sourceSlices(splits.l2, (c) => videHref("l2", c))} centerLabel="leads" ariaLabel="Répartition des leads par source trackée, niveau 2" compact />
        </div>
        <div className="chart-card">
          <h3 className="chart-title">Lead channel.</h3>
          {splits.channel ? (
            <>
              <DonutChart slices={sourceSlices(splits.channel, (c) => videHref("channel", c))} centerLabel="leads" ariaLabel="Répartition des leads par lead channel" compact />
              {splits.channel.rows.every((r) => r.value == null) && (
                <p className="section-note">Pas encore renseigné : la répartition apparaîtra quand le champ remontera d&apos;Attio.</p>
              )}
            </>
          ) : (
            <div className="card-empty">
              Colonne lead_channel pas encore créée sur obj_people : la répartition apparaîtra dès qu&apos;elle remontera d&apos;Attio.
            </div>
          )}
        </div>
      </div>
      {(mismatch.l2Only > 0 || mismatch.l1Only > 0) && (
        <p className="section-note">
          Saisies à reprendre :
          {mismatch.l2Only > 0 && (
            <> <strong>{fmtInt(mismatch.l2Only)}</strong> leads ont un niveau 2 mais un niveau 1 vide ou à définir (<Link href={videHref("l1")} scroll={false}>voir →</Link>) ;</>
          )}
          {mismatch.l1Only > 0 && (
            <> <strong>{fmtInt(mismatch.l1Only)}</strong> ont un niveau 1 mais un niveau 2 vide ou à définir (<Link href={videHref("l2")} scroll={false}>voir →</Link>).</>
          )}
          {" "}Le niveau 1 est le parent du niveau 2 : l&apos;un sans l&apos;autre est une saisie incomplète.
        </p>
      )}

      {vide && (
        <div className="acq-detail" id="a-qualifier">
          <div className="acq-detail-head">
            <h2 className="section-title">À qualifier : {SOURCE_TITLES[vide]}{cas ? ` ${CASE_TITLES[cas]}` : ""}.</h2>
            <Link href={videHref(null)} scroll={false} className="btn-link">Fermer ✕</Link>
          </div>
          <div className="switch switch-block" role="radiogroup" aria-label="Ce qui manque">
            {([["vide", "Vide"], ["adefinir", "« À définir »"], [null, "Les deux"]] as const).map(([c, label]) => (
              <Link key={label} href={videHref(vide, c)} scroll={false} role="radio" aria-checked={cas === c} className={cas === c ? "switch-opt switch-on" : "switch-opt"}>
                {label}
              </Link>
            ))}
          </div>
          <p className="section-text">
            Les leads arrivés {periodText} dont la {SOURCE_TITLES[vide]} {cas === "vide" ? "est vide" : cas === "adefinir" ? "vaut « À définir »" : "est vide ou « À définir »"} dans la base de
            l&apos;intranet, investisseurs uniquement, regroupés par combinaison de leurs signaux (5 utm, 2 sources
            déclarées, lead source), du groupe le plus gros au plus petit. Cliquez sur une ligne pour voir ce qui est assigné
            aujourd&apos;hui à ses leads (lead support, source trackée niv. 1 et 2, lead channel). Une valeur trouvée
            pour un groupe se reporte d&apos;un coup sur ses leads dans Attio. Si Attio montre une valeur que vous ne voyez pas ici, c&apos;est que
            la synchro n8n ne l&apos;a pas encore remontée.
          </p>
          {combos && combos.total > 0 && (
            <div className="acq-export">
              <a className="btn-secondary btn-small" href={exportHref} download>
                Exporter les {fmtInt(Math.min(combos.total, QUALIFY_EXPORT_MAX))} leads en CSV →
              </a>
              <span className="acq-export-help">
                Un lead par ligne, avec tous ses signaux (utm, sources déclarées, lead source, lead support, sources
                assignées) et son identifiant Attio, sans email ni téléphone. Joignez le fichier à Claude avec la consigne
                ci-dessous : il propose une source par lead et les règles de correspondance qu&apos;il a appliquées.
                {combos.total > QUALIFY_EXPORT_MAX && ` Limité aux ${fmtInt(QUALIFY_EXPORT_MAX)} plus récents : réduisez la période pour le reste.`}
              </span>
              <CopyPrompt text={claudePrompt} />
            </div>
          )}
          {!combos || combos.rows.length === 0 ? (
            <div className="card-empty">Aucun lead à qualifier sur cette période.</div>
          ) : (
            <div className="chart-card table-scroll">
              <SourceCombosTable combos={combos} />
              {combos.groups > COMBOS_MAX && (
                <p className="section-note">
                  Les {COMBOS_MAX} combinaisons les plus fréquentes sur {fmtInt(combos.groups)} : réduisez la période pour voir les autres.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <h2 className="section-title">Répartition par canal.</h2>
      <p className="section-text">
        Canal regroupé : utm_source quand le lien est tracé, sinon la source renseignée dans Attio. Ce qu&apos;ils sont
        devenus à ce jour (comptes, KYC, clients, somme investie). Un canal peut donc compter plus de leads que la
        valeur Attio du même nom : un lead arrivé par un lien utm_source=partenaire-b compte dans Partenaire B, même si sa
        source trackée dit autre chose. Cliquez sur un canal pour voir ce qu&apos;il contient.
      </p>
      <div className="chart-card table-scroll">
        <table className="table table-compact">
          <thead>
            <tr>
              <th>Canal</th>
              <th className="num">Leads</th>
              <th className="num">Part</th>
              <th className="num">Comptes Hub</th>
              <th className="num">KYC complétés</th>
              <th className="num">Clients</th>
              <th className="num">Lead → client</th>
              <th className="num">Somme investie<InfoTip text={DEF.investi} /></th>
            </tr>
          </thead>
          <tbody>
            {totals.map((t) => (
              <tr key={t.channel}>
                <td>
                  <i className="key" style={{ background: COLORS[t.channel] }} />{" "}
                  {t.leads > 0 ? (
                    <Link href={zoomHref(zoom === t.channel ? null : t.channel)} className="acq-zoom" scroll={false} title="Voir ce que contient ce canal">
                      {t.channel}
                    </Link>
                  ) : (
                    t.channel
                  )}
                </td>
                <td className="num">{fmtInt(t.leads)}</td>
                <td className="num">{fmtPct(t.leads, total.leads)}</td>
                <td className="num">{fmtInt(t.hub)}</td>
                <td className="num">{fmtInt(t.kyc)}</td>
                <td className="num">{fmtInt(t.clients)}</td>
                <td className="num">{fmtPct(t.clients, t.leads)}</td>
                <td className="num">{t.invested > 0 ? fmtEurCompact(t.invested) : "·"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td className="num">{fmtInt(total.leads)}</td>
              <td className="num">100 %</td>
              <td className="num">{fmtInt(total.hub)}</td>
              <td className="num">{fmtInt(total.kyc)}</td>
              <td className="num">{fmtInt(total.clients)}</td>
              <td className="num">{fmtPct(total.clients, total.leads)}</td>
              <td className="num">{fmtEurCompact(total.invested)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {zoom && (
        <div className="acq-detail" id="canal">
          <div className="acq-detail-head">
            <h2 className="section-title">Dans « {zoom} ».</h2>
            <Link href={zoomHref(null)} scroll={false} className="btn-link">Fermer ✕</Link>
          </div>
          <p className="section-text">
            Les {fmtInt(zoomTotal)} leads du canal {periodText}, regroupés par leurs valeurs brutes : utm_source du lien,
            puis source trackée dans Attio (niveaux 1 et 2). C&apos;est ce qui décide du canal (règle dans
            l&apos;onglet : utm_source d&apos;abord, sinon source trackée).
          </p>
          {zoom === "Autres" && zoomTotal > 0 && (
            <ul className="acq-reading">
              <li>
                <strong>{fmtInt(noSource)}</strong> ({fmtPct(noSource, zoomTotal)}) sans aucune source : ni UTM, ni
                source trackée. À renseigner dans Attio (champ source trackée), ou à tracer par un lien UTM.
              </li>
              <li>
                <strong>{fmtInt(withUtm)}</strong> ({fmtPct(withUtm, zoomTotal)}) avec une utm_source qui n&apos;est rattachée à
                aucun canal : une valeur récurrente ci-dessous peut devenir un canal (ou rejoindre un canal existant).
              </li>
              <li>
                <strong>{fmtInt(trackedOnly)}</strong> ({fmtPct(trackedOnly, zoomTotal)}) avec seulement une source trackée
                non rattachée : même lecture, sur les niveaux 1 et 2.
              </li>
            </ul>
          )}
          {zoomSources.length === 0 ? (
            <div className="card-empty">Aucun lead dans ce canal sur cette période.</div>
          ) : (
            <div className="chart-card table-scroll">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>utm_source</th>
                    <th>Source trackée (niv. 1)</th>
                    <th>Source trackée (niv. 2)</th>
                    <th className="num">Leads</th>
                    <th className="num">Part du canal</th>
                    <th className="num">Comptes Hub</th>
                    <th className="num">KYC</th>
                    <th className="num">Clients</th>
                    <th className="num">Somme investie</th>
                  </tr>
                </thead>
                <tbody>
                  {zoomSources.map((r) => (
                    <tr key={`${r.utmSource}|${r.l1}|${r.l2}`}>
                      <td>{raw(r.utmSource)}</td>
                      <td>{raw(r.l1)}</td>
                      <td>{raw(r.l2)}</td>
                      <td className="num">{fmtInt(r.leads)}</td>
                      <td className="num">{fmtPct(r.leads, zoomTotal)}</td>
                      <td className="num">{fmtInt(r.hub)}</td>
                      <td className="num">{fmtInt(r.kyc)}</td>
                      <td className="num">{fmtInt(r.clients)}</td>
                      <td className="num">{r.invested > 0 ? fmtEurCompact(r.invested) : "·"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {zoomLeads.length > 0 && (
            <details className="acq-leads">
              <summary>
                Voir les leads ({zoomLeads.length < zoomTotal ? `les ${fmtInt(zoomLeads.length)} plus récents sur ${fmtInt(zoomTotal)}` : fmtInt(zoomLeads.length)}) →
              </summary>
              <div className="table-scroll">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Entré le</th>
                      <th>utm_source</th>
                      <th>Source trackée</th>
                      <th>Parcours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {zoomLeads.map((l) => (
                      <tr key={l.id}>
                        <td><a href={attioPersonUrl(l.id)} target="_blank" rel="noreferrer">{l.name}</a></td>
                        <td>{frDay(l.created)}</td>
                        <td>{raw(l.utmSource)}</td>
                        <td>{l.l1 || l.l2 ? [l.l1, l.l2].filter(Boolean).join(" › ") : raw(null)}</td>
                        <td>{l.client ? "Client" : l.kyc ? "KYC" : l.hub ? "Compte Hub" : "Lead"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {zoomLeads.length >= CHANNEL_LEADS_MAX && (
                <p className="section-note">Liste limitée aux {CHANNEL_LEADS_MAX} leads les plus récents : réduisez la période pour voir les autres.</p>
              )}
            </details>
          )}
        </div>
      )}

      {recon && recon.collected > 0 && (
        <p className="section-note recon">
          <strong>Somme investie et « Collecté ».</strong> La Vue globale compte toutes les souscriptions payées :{" "}
          {fmtEurCompact(recon.collected)}. Ici, on ne répartit que ce qu&apos;on sait rattacher à un lead investisseur
          (souscription → compte → profil Hub → fiche People de type Investor) : {fmtEurCompact(recon.attributed)}.
          {recon.collected - recon.attributed > 0 && (
            <>
              {" "}Écart de {fmtEurCompact(recon.collected - recon.attributed)} :
              {recon.noProfile > 0 && <> {fmtEurCompact(recon.noProfile)} sur des comptes rattachés à aucun profil Hub ;</>}
              {recon.noPerson > 0 && <> {fmtEurCompact(recon.noPerson)} sur des profils Hub qu&apos;aucune fiche People ne pointe ;</>}
              {recon.notInvestor > 0 && <> {fmtEurCompact(recon.notInvestor)} sur des fiches People qui ne sont pas de type Investor ;</>}
              {" "}à corriger dans Attio pour que ces montants rejoignent leur canal.
            </>
          )}
          {recon.collected - recon.attributed > 0 && (
            <>
              {" "}Le détail est dans <Link href="/dashboards/donnees">Santé des données →</Link>
            </>
          )}
        </p>
      )}

      <h2 className="section-title" id="periodes">Nouveaux leads par {filters.granularity === "month" ? "mois" : "semaine"}.</h2>
      <p className="section-text">
        Leads investisseurs par période d&apos;entrée et par canal ; en dernière colonne, ce que ces leads ont investi à
        ce jour. Basculez sur « Somme investie » pour la voir canal par canal.
      </p>
      <div className="switch switch-block" role="radiogroup" aria-label="Chiffre affiché par canal">
        <Link href={viewHref(false)} role="radio" aria-checked={!showInvested} className={showInvested ? "switch-opt" : "switch-opt switch-on"}>
          Nombre de leads
        </Link>
        <Link href={viewHref(true)} role="radio" aria-checked={showInvested} className={showInvested ? "switch-opt switch-on" : "switch-opt"}>
          Somme investie
        </Link>
      </div>
      {rows.length === 0 ? (
        <div className="card-empty">Aucun lead sur cette période.</div>
      ) : (
        <div className="table-scroll">
          <table className="table table-compact">
            <thead>
              <tr>
                <th>{filters.granularity === "month" ? "Mois" : "Semaine"}</th>
                {CHANNELS.map((c) => <th key={c} className="num">{c}</th>)}
                <th className="num">{showInvested ? "Total investi" : "Total leads"}</th>
                {!showInvested && <th className="num col-sep">Somme investie<InfoTip text={DEF.investi} /></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(([start, p]) => (
                <tr key={start}>
                  <td>{p.label}</td>
                  {CHANNELS.map((c) => <td key={c} className="num">{cell(showInvested ? p.amounts[c] : p.counts[c])}</td>)}
                  <td className="num pv-strong">{cell(sumOf(showInvested ? p.amounts : p.counts)) }</td>
                  {!showInvested && <td className="num col-sep">{sumOf(p.amounts) > 0 ? fmtEurCompact(sumOf(p.amounts)) : "·"}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                {CHANNELS.map((c) => <td key={c} className="num">{cell(colTotal(c, showInvested ? "amounts" : "counts"))}</td>)}
                <td className="num">{cell(rows.reduce((s, [, p]) => s + sumOf(showInvested ? p.amounts : p.counts), 0))}</td>
                {!showInvested && <td className="num col-sep">{fmtEurCompact(rows.reduce((s, [, p]) => s + sumOf(p.amounts), 0))}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <p className="footnote">
        Coûts de Meta, Google Ads et LinkedIn : onglet Acquisition payante. Coûts des canaux organiques à venir.
        Referral = bouche-à-oreille + apporteurs / partenariats.
      </p>
    </section>
  );
}
