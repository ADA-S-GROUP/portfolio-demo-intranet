import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { CostMatrix, FunnelFlow, InlineBar, ShareSentences, type Identity } from "@/components/charts/PaidVisuals";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { Delta } from "@/components/dashboards/Delta";
import { PeriodToolbar } from "@/components/dashboards/PeriodToolbar";
import { FiltersForm } from "@/components/dashboards/FiltersForm";
import {
  lastDays,
  monthOptions,
  parseComparison,
  parseFilters,
  todayParisDate,
  weekOptions,
  type DashboardFilters,
  type SearchParams,
} from "@/lib/filters";
import { fmtEur, fmtEurCents, fmtEurCompact, fmtInt, fmtMonthLong, fmtPct } from "@/lib/format";
import {
  PAID_PLATFORMS,
  getAdSpendSync,
  getCampaignPerformance,
  getPaidTotals,
  getAdPerformance,
  getPaidSpendByMonth,
  type AdPerf,
  type PaidTotals,
} from "@/lib/queries/acquisition";

export const metadata = { title: "Acquisition payante — Portail Démo" };

const BASE = "/dashboards/payant";
/** Mêmes couleurs que l'onglet Acquisition (palette catégorielle validée, ordre fixe). */
const COLORS: Record<string, string> = { meta_ads: "#2a78d6", google_ads: "#1baf7a", linkedin: "#eb6834" };
const LABEL: Record<string, string> = Object.fromEntries(PAID_PLATFORMS.map((p) => [p.platform, p.channel]));
const IDS: Identity[] = PAID_PLATFORMS.map((p) => ({ key: p.platform, label: p.channel, color: COLORS[p.platform] }));

/** Sous ce nombre de KYC sur la période, leur répartition entre plateformes est signalée comme peu fiable. */
const MIN_KYC = 10;

type Totals = Omit<PaidTotals, "platform">;
type PlatformRow = Totals & { platform: string; channel: string };

const EMPTY: Totals = { spend: 0, impressions: 0, clicks: 0, leads: 0, rdv: 0, hub: 0, kyc: 0, clients: 0, invested: 0 };
const sum = (rows: Totals[]): Totals =>
  rows.reduce(
    (t, r) => ({
      spend: t.spend + r.spend,
      impressions: t.impressions + r.impressions,
      clicks: t.clicks + r.clicks,
      leads: t.leads + r.leads,
      rdv: t.rdv + r.rdv,
      hub: t.hub + r.hub,
      kyc: t.kyc + r.kyc,
      clients: t.clients + r.clients,
      invested: t.invested + r.invested,
    }),
    { ...EMPTY },
  );
const ratio = (a: number, b: number) => (a > 0 && b > 0 ? a / b : null);
const eur = (v: number | null) => (v == null ? "–" : fmtEur(v));
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Classements des publicités : par dépense (plateformes) ou par résultats rattachés (Attio). */
const AD_SORTS = {
  depense: { label: "Dépense", rank: (a: AdPerf) => -a.spend, keep: (a: AdPerf) => a.spend > 0 },
  collecte: { label: "Collecte", rank: (a: AdPerf) => -a.invested, keep: (a: AdPerf) => a.invested > 0 },
  rentabilite: { label: "Collecte par €", rank: (a: AdPerf) => -(a.invested / a.spend), keep: (a: AdPerf) => a.invested > 0 && a.spend > 0 },
  cout_kyc: { label: "Coût par KYC", rank: (a: AdPerf) => a.spend / a.kyc, keep: (a: AdPerf) => a.kyc > 0 && a.spend > 0 },
} as const;
type AdSort = keyof typeof AD_SORTS;
const AD_LIMIT = 15;
/** « 1 lead », « 3 leads » ; les mots invariables (rendez-vous) passent `same`. */
const plural = (n: number, word: string, same = false) => `${fmtInt(n)} ${word}${n > 1 && !same ? "s" : ""}`;
const frDate = (d: string) => d.split("-").reverse().join("/");
const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Tableau de bord Acquisition payante : ce que rapportent Meta, Google Ads et LinkedIn, du budget au client. */
export default async function PaidAcquisitionPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards/payant");
  const sp = await searchParams;
  // Cette page n'expose que la période : les segments d'une autre vue (source, expert, assigné) sont ignorés
  const parsed: DashboardFilters = { ...parseFilters(sp), expert: null, assigned: null, l1: null, l2: null, channel: null, operation: null };
  // Mode comparaison (même logique que la Vue globale) : la période comparée remplace le filtre de dates
  const comparison = parseComparison(sp);
  const filters: DashboardFilters = comparison
    ? { ...parsed, from: comparison.current.from, to: comparison.current.to }
    : parsed.from || parsed.to || one(sp.periode) === "tout" ? parsed : { ...parsed, from: lastDays(30).du, to: lastDays(30).au };

  const [totals, prevTotals, campaigns, ads, sync, months] = await Promise.all([
    getPaidTotals(filters),
    comparison ? getPaidTotals({ ...parsed, from: comparison.previous.from, to: comparison.previous.to }) : Promise.resolve(null),
    getCampaignPerformance(filters),
    getAdPerformance(filters),
    getAdSpendSync(),
    getPaidSpendByMonth(filters),
  ]);

  const toRows = (t: PaidTotals[]): PlatformRow[] => {
    const byPlatform = new Map(t.map((x) => [x.platform, x]));
    return PAID_PLATFORMS.map((p) => ({ ...EMPTY, ...byPlatform.get(p.platform), platform: p.platform, channel: p.channel }));
  };
  const rows = toRows(totals);
  const total = sum(rows);
  const prev = prevTotals ? sum(toRows(prevTotals)) : null;
  const refLabel = comparison?.previousLabel ?? "";
  /** Écart avec la période de référence (mode comparaison seulement). */
  const d = (cur: number | null, p: number | null, fmt: (n: number) => string, opts: { lowerIsBetter?: boolean; neutral?: boolean } = {}) =>
    prev ? <Delta cur={cur} prev={p} fmt={fmt} label={refLabel} {...opts} /> : null;
  const eurOr = (v: number) => fmtEur(v);

  const periodText = comparison
    ? comparison.currentLabel
    : filters.from && filters.to ? `du ${frDate(filters.from)} au ${frDate(filters.to)}`
    : filters.from ? `depuis le ${frDate(filters.from)}`
    : filters.to ? `jusqu'au ${frDate(filters.to)}`
    : "depuis le début";
  const days = new Map(IDS.map((id) => [id.key, months.filter((m) => m.platform === id.key).reduce((t, m) => t + m.days, 0)]));
  const maxSpend = Math.max(0, ...rows.map((r) => r.spend));
  const monthKeys = [...new Set(months.map((m) => m.month))];
  const monthSpend = (month: string, platform: string) => months.find((m) => m.month === month && m.platform === platform)?.spend ?? 0;
  const maxMonth = Math.max(0, ...monthKeys.map((m) => IDS.reduce((t, id) => t + monthSpend(m, id.key), 0)));
  const roi = total.clients > 0 ? ratio(total.invested, total.spend) : null;
  const prevRoi = prev && prev.clients > 0 ? ratio(prev.invested, prev.spend) : null;

  const tracking = IDS.map((id) => {
    const own = campaigns.filter((c) => c.platform === id.key);
    const leads = own.reduce((t, c) => t + c.leads, 0);
    const linked = own.filter((c) => c.campaignId).reduce((t, c) => t + c.leads, 0);
    const approx = own.reduce((t, c) => t + (c.approx ?? 0), 0);
    return { ...id, leads, linked, approx };
  }).filter((t) => t.leads > 0);
  const adSort: AdSort = one(sp.pubs) in AD_SORTS ? (one(sp.pubs) as AdSort) : "depense";
  const topAds = ads.filter(AD_SORTS[adSort].keep).sort((a, b) => AD_SORTS[adSort].rank(a) - AD_SORTS[adSort].rank(b)).slice(0, AD_LIMIT);
  const maxAdSpend = Math.max(0, ...topAds.map((a) => a.spend));
  const adLinkedLeads = ads.reduce((t, a) => t + a.leads, 0);
  const adHref = (sort: AdSort) => {
    const u = new URLSearchParams();
    // En comparaison, on garde les paramètres de la comparaison
    if (comparison) for (const k of ["cmp", "unite", "mois", "semaine"]) if (one(sp[k])) u.set(k, one(sp[k]));
    if (filters.from) u.set("du", filters.from);
    if (filters.to) u.set("au", filters.to);
    if (!filters.from && !filters.to) u.set("periode", "tout");
    if (filters.granularity === "month") u.set("g", "mois");
    if (sort !== "depense") u.set("pubs", sort);
    return `${BASE}?${u}#publicites`;
  };

  const preset = (days: number) => {
    const r = lastDays(days);
    return `${BASE}?du=${r.du}&au=${r.au}${filters.granularity === "month" ? "&g=mois" : ""}`;
  };

  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Acquisition payante.</h1>
      <p className="subtitle">
        Ce que rapporte chaque euro investi sur Meta, Google Ads et LinkedIn.
      </p>
      <DashboardTabs current="/dashboards/payant" />

      <div className="pv-toolbar">
        <PeriodToolbar
          action={BASE}
          comparison={comparison}
          months={monthOptions(todayParisDate())}
          weeks={weekOptions(todayParisDate())}
          from={filters.from}
          to={filters.to}
          exitHref={BASE}
          filterPanel={
            <>
              <nav className="presets" aria-label="Périodes rapides">
                <Link href={preset(30)}>30 derniers jours</Link>
                <Link href={preset(90)}>90 derniers jours</Link>
                <Link href={preset(365)}>12 derniers mois</Link>
                <Link href={`${BASE}?periode=tout${filters.granularity === "month" ? "&g=mois" : ""}`}>Depuis le début</Link>
              </nav>
              <FiltersForm action={BASE} filters={filters} segments={false} />
            </>
          }
        />
        {comparison && (
          <p className="period-banner">
            <strong>{comparison.currentLabel.charAt(0).toUpperCase() + comparison.currentLabel.slice(1)}</strong>, comparé à{" "}
            <strong>{comparison.previousLabel}</strong>
            {comparison.toDate && " : période en cours, comparée au même nombre de jours"}. Les résultats (rendez-vous, KYC,
            clients) sont ceux des leads arrivés pendant chaque période : une période récente n&apos;a pas encore fini de
            convertir.
          </p>
        )}
        <details className="pv-glossary">
          <summary>Lexique</summary>
          <dl>
            <dt>Lead</dt><dd>Investisseur qui a laissé ses coordonnées après une publicité (lien tracé ou formulaire).</dd>
            <dt>Rendez-vous</dt><dd>Rendez-vous complet (R1 dans Attio) : présentation de la maison et onboarding Hub, renseigné par les sales. Le premier contact (R0) n&apos;est pas compté.</dd>
            <dt>KYC complété</dt><dd>Vérification d&apos;identité et de profil investisseur terminée : le lead peut investir.</dd>
            <dt>Client</dt><dd>Lead qui a investi au moins une fois.</dd>
            <dt>Collecte</dt><dd>Souscriptions payées à ce jour par les clients issus des leads de la période (même règle que « Collecté » de la Vue globale).</dd>
            <dt>CTR · CPC</dt><dd>Part des impressions qui donnent un clic · coût moyen d&apos;un clic.</dd>
            <dt>Rattachement</dt><dd>Lien entre un lead et la campagne qui l&apos;a amené, grâce au paramètre utm_campaign du lien.</dd>
          </dl>
        </details>
      </div>

      {total.spend === 0 ? (
        <div className="card-empty">Aucune dépense publicitaire sur cette période. Les dépenses sont envoyées chaque nuit par l&apos;agence.</div>
      ) : (
        <>
          {/* 1. L'essentiel */}
          <div className="pv-hero">
            <div className="pv-verdict">
              <span className="kpi-label">L&apos;essentiel · {periodText}</span>
              <p className="pv-verdict-line">
                <strong>{fmtEurCompact(total.spend)}</strong> dépensés → <strong>{fmtInt(total.leads)}</strong> leads →{" "}
                <strong>{fmtInt(total.rdv)}</strong> rendez-vous → <strong>{fmtInt(total.kyc)}</strong> KYC →{" "}
                <strong>{fmtInt(total.clients)}</strong> clients
              </p>
              {prev && (
                <p className="pv-verdict-prev">
                  {comparison?.previousLabel} : {fmtEurCompact(prev.spend)} → {fmtInt(prev.leads)} leads → {fmtInt(prev.rdv)} rendez-vous
                  → {fmtInt(prev.kyc)} KYC → {fmtInt(prev.clients)} clients
                </p>
              )}
              <div className="pv-roi">
                <span className="pv-roi-value">{roi == null ? "–" : `${nf1.format(roi)} €`}</span>
                {d(roi, prevRoi, (v) => `${nf1.format(v)} €`)}
                <span className="pv-roi-text">
                  investis par les clients acquis, pour 1 € de publicité
                  <span className="pv-roi-sub">
                    {roi == null
                      ? "Pas encore de client issu des leads de la période."
                      : `${fmtEurCompact(total.invested)} investis à ce jour par ${plural(total.clients, "client")} issu${total.clients > 1 ? "s" : ""} de ces leads`}
                  </span>
                </span>
              </div>
              <div className="pv-hero-kpis">
                {[
                  { label: "Dépense", value: fmtEurCompact(total.spend), delta: d(total.spend, prev?.spend ?? null, fmtEurCompact, { neutral: true }) },
                  { label: "Coût par lead", value: eur(ratio(total.spend, total.leads)), delta: d(ratio(total.spend, total.leads), prev && ratio(prev.spend, prev.leads), eurOr, { lowerIsBetter: true }) },
                  { label: "Coût par RDV", value: eur(ratio(total.spend, total.rdv)), delta: d(ratio(total.spend, total.rdv), prev && ratio(prev.spend, prev.rdv), eurOr, { lowerIsBetter: true }) },
                  { label: "Coût par KYC", value: eur(ratio(total.spend, total.kyc)), delta: d(ratio(total.spend, total.kyc), prev && ratio(prev.spend, prev.kyc), eurOr, { lowerIsBetter: true }) },
                  { label: "Coût par client", value: eur(ratio(total.spend, total.clients)), delta: d(ratio(total.spend, total.clients), prev && ratio(prev.spend, prev.clients), eurOr, { lowerIsBetter: true }) },
                ].map((k) => (
                  <div key={k.label} className="pv-hero-kpi">
                    <span className="pv-hero-kpi-label">{k.label}</span>
                    <span className="pv-hero-kpi-value">{k.value}</span>
                    {k.delta}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 2. Budget par régie */}
          <h2 className="section-title">Budget par régie.</h2>
          <p className="section-text">
            Ce qui a été dépensé sur chaque plateforme sur la période, d&apos;après les montants envoyés chaque nuit par l&apos;agence.
          </p>
          <div className="pv-budget-split" aria-hidden="true">
            {rows.filter((r) => r.spend > 0).map((r) => (
              <span key={r.platform} style={{ width: `${(r.spend / total.spend) * 100}%`, background: COLORS[r.platform] }} />
            ))}
          </div>
          <div className="table-scroll">
            <table className="table pv-table">
              <thead>
                <tr>
                  <th>Régie</th>
                  <th>Dépense</th>
                  <th className="num">Part du budget</th>
                  <th className="num" title="Jours avec une dépense sur la période">Jours de diffusion</th>
                  <th className="num">Par jour de diffusion</th>
                  <th className="num">Impressions</th>
                  <th className="num">Clics</th>
                  <th className="num">CPC</th>
                  <th className="num">CTR</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const nDays = days.get(r.platform) ?? 0;
                  return (
                    <tr key={r.platform}>
                      <td><i className="key" style={{ background: COLORS[r.platform] }} /> {r.channel}</td>
                      <td><InlineBar value={r.spend} max={maxSpend} color={COLORS[r.platform]} label={fmtEur(r.spend)} /></td>
                      <td className="num">{fmtPct(r.spend, total.spend)}</td>
                      <td className="num">{nDays ? fmtInt(nDays) : "–"}</td>
                      <td className="num">{nDays ? fmtEur(r.spend / nDays) : "–"}</td>
                      <td className="num">{r.impressions ? fmtInt(r.impressions) : "–"}</td>
                      <td className="num">{r.clicks ? fmtInt(r.clicks) : "–"}</td>
                      <td className="num">{r.clicks ? fmtEurCents(r.spend / r.clicks) : "–"}</td>
                      <td className="num">{r.impressions ? fmtPct(r.clicks, r.impressions) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{fmtEur(total.spend)}</td>
                  <td className="num">100 %</td>
                  <td className="num" />
                  <td className="num" />
                  <td className="num">{fmtInt(total.impressions)}</td>
                  <td className="num">{fmtInt(total.clicks)}</td>
                  <td className="num">{total.clicks ? fmtEurCents(total.spend / total.clicks) : "–"}</td>
                  <td className="num">{fmtPct(total.clicks, total.impressions)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {monthKeys.length > 1 && (
            <div className="chart-card pv-gap">
              <h3 className="chart-title">Mois par mois</h3>
              <p className="pv-card-text">Les mois coupés par la période sélectionnée sont partiels.</p>
              <div className="table-scroll">
                <table className="table table-compact pv-table">
                  <thead>
                    <tr>
                      <th>Mois</th>
                      {IDS.map((id) => <th key={id.key} className="num"><i className="key" style={{ background: id.color }} /> {id.label}</th>)}
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthKeys.map((m) => {
                      const t = IDS.reduce((a, id) => a + monthSpend(m, id.key), 0);
                      return (
                        <tr key={m}>
                          <td>{fmtMonthLong(m)}</td>
                          {IDS.map((id) => {
                            const v = monthSpend(m, id.key);
                            return <td key={id.key} className="num">{v > 0 ? fmtEur(v) : "–"}</td>;
                          })}
                          <td><InlineBar value={t} max={maxMonth} color="var(--noir)" label={fmtEur(t)} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. Le parcours */}
          <h2 className="section-title">Le parcours, de l&apos;euro au client.</h2>
          <p className="section-text">
            Chaque étape, son volume, ce qu&apos;elle coûte et la part qui passe à l&apos;étape suivante. Les KYC et les clients
            arrivent plusieurs semaines après le lead : sur une période récente, leurs coûts sont provisoirement élevés.
          </p>
          <FunnelFlow
            steps={[
              { label: "Clics", value: total.clicks, cost: ratio(total.spend, total.clicks), costLabel: "par clic", rate: { value: ratio(total.clicks, total.impressions), label: "Impressions qui donnent un clic (CTR)" } },
              { label: "Leads", value: total.leads, cost: ratio(total.spend, total.leads), costLabel: "par lead", rate: { value: ratio(total.leads, total.clicks), label: "Clics qui deviennent des leads" } },
              { label: "Rendez-vous", value: total.rdv, cost: ratio(total.spend, total.rdv), costLabel: "par rendez-vous", rate: { value: ratio(total.rdv, total.leads), label: "Leads qui obtiennent un rendez-vous" } },
              { label: "Comptes Hub", value: total.hub, cost: ratio(total.spend, total.hub), costLabel: "par compte ouvert", rate: { value: ratio(total.hub, total.rdv), label: "Comptes Hub ouverts rapportés aux rendez-vous : le compte s'ouvre pendant le R1, ce taux doit être proche de 100 %", text: `${total.rdv ? fmtPct(total.hub, total.rdv) : "–"} des rendez-vous` } },
              { label: "KYC complétés", value: total.kyc, cost: ratio(total.spend, total.kyc), costLabel: "par KYC", rate: { value: ratio(total.kyc, total.hub), label: "Comptes Hub dont le KYC est complété" } },
              { label: "Clients", value: total.clients, cost: ratio(total.spend, total.clients), costLabel: "par client", rate: { value: ratio(total.clients, total.kyc), label: "KYC qui deviennent clients" } },
            ]}
          />
          <div className="chart-card pv-gap">
            <h3 className="chart-title">Coût de chaque étape, par plateforme</h3>
            <p className="pv-card-text">Plus la barre est courte, moins l&apos;étape coûte. Un coût n&apos;apparaît qu&apos;à partir d&apos;un résultat.</p>
            <CostMatrix
              columns={["Par lead", "Par rendez-vous", "Par KYC", "Par client"]}
              rows={rows.map((r) => ({
                key: r.platform,
                label: r.channel,
                color: COLORS[r.platform],
                costs: [ratio(r.spend, r.leads), ratio(r.spend, r.rdv), ratio(r.spend, r.kyc), ratio(r.spend, r.clients)],
              }))}
              total={[ratio(total.spend, total.leads), ratio(total.spend, total.rdv), ratio(total.spend, total.kyc), ratio(total.spend, total.clients)]}
            />
          </div>

          {/* 4. Budget ou résultats */}
          <h2 className="section-title">Budget ou résultats : qui fait quoi.</h2>
          <p className="section-text">
            Une ligne par plateforme : sa part du budget, puis sa part des résultats. En vert, une part de résultats
            supérieure à la part du budget ; en rouge, inférieure.
            {total.kyc < MIN_KYC && " * peu de volume sur la période, à lire avec prudence."}
          </p>
          <ShareSentences
            identities={IDS}
            budget={rows.map((r) => r.spend)}
            metrics={[
              { key: "leads", label: "Leads", values: rows.map((r) => r.leads), format: fmtInt },
              { key: "rdv", label: "Rendez-vous", values: rows.map((r) => r.rdv), format: fmtInt },
              { key: "kyc", label: "KYC", values: rows.map((r) => r.kyc), format: fmtInt },
              { key: "clients", label: "Clients", values: rows.map((r) => r.clients), format: fmtInt },
            ]}
            lowVolume={new Set(total.kyc < MIN_KYC ? ["kyc", "clients"] : [])}
          />

          {/* 6. Tracking */}
          {tracking.length > 0 && (
            <>
              <h2 className="section-title">Qualité du tracking.</h2>
              <p className="section-text">
                Part des leads payants que l&apos;on sait relier à la campagne qui les a amenés. Sous 80 %, les liens des publicités sont à corriger. Les
                rattachements « par approximation » viennent d&apos;anciens liens au libellé fixe (par ex. « brand ») : fiables
                tant qu&apos;une seule campagne de ce nom diffuse à la fois.
              </p>
              <div className="pv-tracking">
                {tracking.map((t) => {
                  const share = t.linked / t.leads;
                  return (
                    <div key={t.key} className="pv-track">
                      <span className="pv-track-head">
                        <span><i className="key" style={{ background: t.color }} /> {t.label}</span>
                        <strong>{fmtPct(t.linked, t.leads)}</strong>
                      </span>
                      <span className="pv-track-bar" aria-hidden="true"><span style={{ width: `${share * 100}%`, background: t.color }} /></span>
                      <span className="cell-sub">
                        {fmtInt(t.linked)} sur {plural(t.leads, "lead")}
                        {t.approx > 0 && `, dont ${fmtInt(t.approx)} par approximation`}
                        {share < 0.8 ? " · liens à corriger (convention UTM)" : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* 7. Publicités */}
          <h2 className="section-title" id="publicites">Les publicités.</h2>
          <p className="section-text">
            Classez les publicités par dépense ou par ce qu&apos;elles rapportent. Les résultats (leads, KYC, clients, collecte)
            viennent d&apos;Attio, grâce au paramètre utm_content du lien : {fmtPct(adLinkedLeads, total.leads)} des leads payants
            sont reliés à leur publicité
            {total.leads > 0 && adLinkedLeads / total.leads < 0.8
              ? ". Tant que les liens Meta et LinkedIn ne transmettent pas l'identifiant de la publicité, les classements par résultats restent incomplets."
              : "."}
          </p>
          <nav className="pv-sort" aria-label="Classer les publicités">
            {(Object.keys(AD_SORTS) as AdSort[]).map((k) => (
              <Link key={k} href={adHref(k)} className={k === adSort ? "pv-sort-item pv-sort-active" : "pv-sort-item"} aria-current={k === adSort ? "true" : undefined}>
                {AD_SORTS[k].label}
              </Link>
            ))}
          </nav>
          {topAds.length === 0 ? (
            <div className="card-empty">
              Aucune publicité avec {adSort === "cout_kyc" ? "un KYC" : "de la collecte"} rattaché sur la période : les liens des
              publicités ne transmettent pas encore leur identifiant (utm_content).
            </div>
          ) : (
            <div className="table-scroll">
              <table className="table table-compact pv-table">
                <thead>
                  <tr>
                    <th>Publicité</th>
                    <th>Dépense</th>
                    <th className="num">Leads</th>
                    <th className="num">KYC</th>
                    <th className="num">Coût / KYC</th>
                    <th className="num">Clients</th>
                    <th className="num">Collecte</th>
                    <th className="num">Collecte / €</th>
                    <th className="num">CTR</th>
                    <th className="num">CPC</th>
                    <th className="num" title="Leads déclarés par la plateforme, selon ses propres règles">Leads plateforme</th>
                  </tr>
                </thead>
                <tbody>
                  {topAds.map((a) => (
                    <tr key={`${a.platform}-${a.adId}-${a.campaign}`}>
                      <td className="pv-campaign">
                        <i className="key" style={{ background: COLORS[a.platform] }} /> {a.ad}
                        <span className="cell-sub">{LABEL[a.platform]} · {a.adset} · {a.campaign}</span>
                      </td>
                      <td><InlineBar value={a.spend} max={maxAdSpend} color={COLORS[a.platform]} label={fmtEur(a.spend)} /></td>
                      <td className="num">{a.leads ? fmtInt(a.leads) : "–"}</td>
                      <td className="num">{a.kyc ? fmtInt(a.kyc) : "–"}</td>
                      <td className={`num${adSort === "cout_kyc" ? " pv-strong" : ""}`}>{eur(ratio(a.spend, a.kyc))}</td>
                      <td className="num">{a.clients ? fmtInt(a.clients) : "–"}</td>
                      <td className={`num${adSort === "collecte" ? " pv-strong" : ""}`}>{a.invested > 0 ? fmtEurCompact(a.invested) : "–"}</td>
                      <td className={`num${adSort === "rentabilite" ? " pv-strong" : ""}`}>{a.invested > 0 && a.spend > 0 ? `${fmtInt(a.invested / a.spend)} €` : "–"}</td>
                      <td className="num">{a.impressions > 0 ? fmtPct(a.clicks, a.impressions) : "–"}</td>
                      <td className="num">{a.clicks > 0 ? fmtEurCents(a.spend / a.clicks) : "–"}</td>
                      <td className="num">{a.platformLeads > 0 ? fmtInt(a.platformLeads) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <p className="footnote">
        Sources : dépenses envoyées chaque nuit par l&apos;agence (obj_ad_spend_daily), leads et étapes depuis Attio. Leads
        payants = lien tracé Meta, Google Ads ou LinkedIn (le LinkedIn organique est exclu), comptés depuis le premier jour de
        dépense de chaque plateforme.{" "}
        {sync.length > 0 && `Dernier envoi : ${sync.map((s) => `${LABEL[s.platform] ?? s.platform} ${s.lastSync}`).join(" · ")}.`}
      </p>
    </section>
  );
}
