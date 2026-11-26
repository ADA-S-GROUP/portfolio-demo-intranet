import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { MonthlyBarChart } from "@/components/charts/MonthlyBarChart";
import { InfoTip } from "@/components/InfoTip";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { Delta } from "@/components/dashboards/Delta";
import { ExpertSelect, FiltersForm, OperationSelect, SourceSelects } from "@/components/dashboards/FiltersForm";
import { PeriodToolbar } from "@/components/dashboards/PeriodToolbar";
import { DEF } from "@/lib/definitions";
import {
  lastDays,
  monthOptions,
  parseComparison,
  parseGlobalFilters,
  segmentParams,
  todayParisDate,
  weekOptions,
  type GlobalFilters,
  type SearchParams,
} from "@/lib/filters";
import { fmtEur, fmtEurCompact, fmtInt, fmtPct } from "@/lib/format";
import { getFilterOptions, hasSegment } from "@/lib/queries/dashboards";
import { getCollecteMensuelle, getGlobalStats, getKycMensuel, type GlobalStats, type Steps } from "@/lib/queries/global";
import { getOperationOptions } from "@/lib/queries/levees";

export const metadata = { title: "Vue globale — Portail Démo" };

const BASE = "/dashboards";
const frDate = (d: string) => d.split("-").reverse().join("/");

type StepKey = Exclude<keyof Steps, "r0">;
const STEPS: { key: StepKey; label: string; cost: string; def: string }[] = [
  { key: "leads", label: "Leads investisseurs", cost: "Coût par lead", def: DEF.leads },
  { key: "r1", label: "Rendez-vous (R1)", cost: "Coût par R1", def: DEF.r1 },
  { key: "hub", label: "Comptes Hub", cost: "Coût par compte Hub", def: DEF.hub },
  { key: "kyc", label: "KYC complétés", cost: "Coût par KYC", def: DEF.kyc },
  { key: "clients", label: "Clients", cost: "Coût par client", def: DEF.clients },
  { key: "repeaters", label: "Repeaters", cost: "Coût par repeater", def: DEF.repeaters },
];

/**
 * Tableaux de bord · accueil : vue globale, en valeur absolue. Ce qui s'est passé sur une période (collecte, KYC,
 * funnel, coûts), chaque étape étant comptée le jour où elle a eu lieu. Mode comparaison : la même lecture sur une
 * période de référence, affichée en petit à côté de chaque chiffre.
 */
export default async function DashboardsHome({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards");
  const sp = await searchParams;
  const filters = parseGlobalFilters(sp);
  const comparison = parseComparison(sp);
  // Segment de leads (Conseiller, sources Attio, opération) : il vaut pour la période, sa référence et les graphiques
  const segment = { expert: filters.expert, l1: filters.l1, l2: filters.l2, channel: filters.channel, operation: filters.operation };
  const current: GlobalFilters = comparison ? { ...comparison.current, ...segment } : filters;
  // En comparaison, les graphiques mensuels montrent tout l'historique (un seul mois n'y aurait qu'une barre)
  const chartFilters: GlobalFilters = comparison ? { from: null, to: null, ...segment } : filters;

  const [stats, prev, collecteMensuelle, kyc, options, operations] = await Promise.all([
    getGlobalStats(current),
    comparison ? getGlobalStats({ ...comparison.previous, ...segment }) : Promise.resolve(null),
    getCollecteMensuelle(chartFilters),
    getKycMensuel(chartFilters),
    getFilterOptions(),
    getOperationOptions(),
  ]);

  const today = todayParisDate();
  const allTime = !current.from && !current.to;
  const expertName = options.experts.find((o) => o.value === filters.expert)?.label;
  const operationName = operations.find((o) => o.id === filters.operation)?.name;
  // Segment en clair pour le bandeau de période
  const segmentText = [
    expertName && <>Conseiller : <strong>{expertName}</strong></>,
    filters.l1 && <>source trackée niv. 1 : <strong>{filters.l1}</strong></>,
    filters.l2 && <>source trackée niv. 2 : <strong>{filters.l2}</strong></>,
    filters.channel && <>lead channel : <strong>{filters.channel}</strong></>,
    operationName && <>opération : <strong>{operationName}</strong> (leads qui y ont souscrit ; collecte de cette opération seulement)</>,
  ]
    .filter(Boolean)
    .map((x, i) => <span key={i}> · {x}</span>);
  const refLabel = comparison?.previousLabel ?? "";
  const withSegment = (q: URLSearchParams) => {
    for (const [k, v] of Object.entries(segmentParams(segment))) q.set(k, v);
    const s = q.toString();
    return `${BASE}${s ? `?${s}` : ""}`;
  };
  const presets = [30, 90].map((n) => {
    const r = lastDays(n);
    return {
      label: `${n} derniers jours`,
      href: withSegment(new URLSearchParams({ du: r.du, au: r.au })),
      active: !comparison && filters.from === r.du && filters.to === r.au,
    };
  });
  presets.push({ label: "Depuis le début", href: withSegment(new URLSearchParams()), active: !comparison && allTime });

  const periodText = comparison
    ? comparison.currentLabel
    : presets.find((p) => p.active)?.label.toLowerCase() ??
      (current.from && current.to ? `du ${frDate(current.from)} au ${frDate(current.to)}`
      : current.from ? `depuis le ${frDate(current.from)}`
      : `jusqu'au ${frDate(current.to!)}`);
  const showOpen = !current.to || current.to >= today;

  const ticket = (s: GlobalStats) => (s.collecte.nbSubscriptions > 0 ? s.collecte.collected / s.collecte.nbSubscriptions : 0);
  const cost = (spend: number, n: number) => (spend > 0 && n > 0 ? spend / n : null);
  const d = (cur: number | null, p: number | null | undefined, fmt: (n: number) => string, lowerIsBetter = false) =>
    comparison ? <Delta cur={cur} prev={p} fmt={fmt} label={refLabel} lowerIsBetter={lowerIsBetter} /> : null;
  const segmented = hasSegment(segment);
  const costs = !segmented && stats.spend > 0;

  const filterPanel = (
    <>
      <nav className="presets" aria-label="Périodes rapides">
        {presets.map((p) => (
          <Link key={p.label} href={p.href} className={p.active ? "preset-active" : undefined} aria-current={p.active ? "true" : undefined}>
            {p.label}
          </Link>
        ))}
      </nav>
      <FiltersForm action={BASE} filters={filters} options={options} segments="sources" granularity={false} operations={operations} />
    </>
  );

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Vue globale.</h1>
      <p className="subtitle">Collecte, membres et funnel d&apos;acquisition, sur la période de votre choix.</p>
      <DashboardTabs current={BASE} />

      <p className="section-text view-intro">
        <strong>Lecture en valeur absolue.</strong> On compte ce qui s&apos;est passé pendant la période, tous leads
        confondus : chaque étape est comptée le jour où elle a eu lieu. Un KYC complété en octobre compte en octobre,
        même si le lead est arrivé en juin. Pour suivre ce que devient une génération de leads, passez par la{" "}
        <Link href="/dashboards/cohortes">Vue cohortes →</Link>
      </p>

      <PeriodToolbar
        action={BASE}
        filterPanel={filterPanel}
        comparison={comparison}
        segmentFields={
          <>
            <ExpertSelect expert={filters.expert} options={options} />
            <SourceSelects filters={filters} options={options} />
            <OperationSelect value={filters.operation} operations={operations} />
          </>
        }
        months={monthOptions(today)}
        weeks={weekOptions(today)}
        from={filters.from}
        to={filters.to}
        exitHref={withSegment(new URLSearchParams())}
      />

      <p className="period-banner">
        {comparison ? (
          <>
            <strong>{capitalize(comparison.currentLabel)}</strong>, comparé à <strong>{comparison.previousLabel}</strong>
            {comparison.toDate && " : période en cours, comparée au même nombre de jours"}
            {segmentText}. En petit à droite de chaque chiffre :
            la valeur de la période de référence et l&apos;écart.
          </>
        ) : (
          <>
            Période : <strong>{periodText}</strong>
            {segmentText}.
          </>
        )}
      </p>

      <div className="kpi-hero">
        <div className="kpi-card kpi-dark">
          <span className="kpi-label">Collecté<InfoTip text={DEF.collecte} /></span>
          <span className="kpi-row">
            <span className="kpi-value">{fmtEurCompact(stats.collecte.collected)}</span>
            {d(stats.collecte.collected, prev?.collecte.collected, fmtEurCompact)}
          </span>
          <span className="kpi-sub">
            {fmtInt(stats.collecte.nbSubscriptions)} souscriptions payées · {fmtInt(stats.collecte.nbInvestors)} investisseurs
            ({fmtInt(stats.collecte.nbAccounts)} comptes Hub) · ticket moyen {fmtEur(ticket(stats))}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{allTime ? "Membres KYC complétés" : "Nouveaux membres KYC complétés"}<InfoTip text={DEF.kyc} /></span>
          <span className="kpi-row">
            <span className="kpi-value">{fmtInt(stats.funnel.kyc)}</span>
            {d(stats.funnel.kyc, prev?.funnel.kyc, fmtInt)}
          </span>
          {allTime ? (
            <>
              <span className="kpi-sub">{fmtPct(stats.funnel.kyc, stats.funnel.leads)} des leads investisseurs</span>
              <span className="kpi-sub">
                dont {fmtInt(stats.funnel.clients)} ont investi ({fmtPct(stats.funnel.clients, stats.funnel.kyc)})
              </span>
            </>
          ) : (
            <span className="kpi-sub">{fmtInt(stats.funnel.clients)} nouveaux clients sur la même période</span>
          )}
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Opérations réalisées<InfoTip text={DEF.operations} /></span>
          <span className="kpi-row">
            <span className="kpi-value">{fmtInt(stats.operations.ended)}</span>
            {d(stats.operations.ended, prev?.operations.ended, fmtInt)}
          </span>
          {showOpen && stats.operations.open > 0 && <span className="kpi-sub">+ {fmtInt(stats.operations.open)} en cours</span>}
        </div>
      </div>

      <h2 className="section-title">{allTime ? "Funnel cumulé." : "Funnel de la période."}</h2>
      <p className="section-text">
        {allTime
          ? "Leads de type investisseur, depuis le premier lead : une étape atteinte inclut les suivantes."
          : "Nombre de leads investisseurs ayant franchi chaque étape pendant la période. Ce ne sont pas les mêmes personnes d'une étape à l'autre : les taux de conversion se lisent dans la Vue cohortes."}{" "}
        Survolez le « i » d&apos;une étape pour voir comment elle est comptée et datée.
      </p>
      <ol className="funnel">
        {STEPS.map((s, i) => (
          <li key={s.key} className="funnel-step">
            <span className="funnel-label">{s.label}<InfoTip text={s.def} /></span>
            <span className="kpi-row">
              <span className="funnel-value">{fmtInt(stats.funnel[s.key])}</span>
              {d(stats.funnel[s.key], prev?.funnel[s.key], fmtInt)}
            </span>
            {allTime && (
              <>
                <span className="funnel-pct">{i === 0 ? "100 %" : `${fmtPct(stats.funnel[s.key], stats.funnel.leads)} des leads`}</span>
                {i > 0 && (
                  <span className="funnel-step-pct">
                    {fmtPct(stats.funnel[s.key], stats.funnel[STEPS[i - 1].key])} de l&apos;étape précédente
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {!allTime && stats.undated.hub + stats.undated.clients > 0 && (
        <p className="section-note">
          Sans date, donc comptés seulement « depuis le début » : {fmtInt(stats.undated.hub)} comptes Hub (ni date de
          création de compte, ni KYC) et {fmtInt(stats.undated.clients)} clients (aucun paiement daté).
        </p>
      )}

      <h2 className="section-title">Coûts d&apos;acquisition.</h2>
      {segmented ? (
        <p className="section-text">
          Les dépenses publicitaires ne sont pas réparties par conseiller ni par source : retirez ces filtres pour voir
          les coûts.
        </p>
      ) : !costs ? (
        <p className="section-text">
          Aucune dépense publicitaire (Meta, Google Ads, LinkedIn) sur cette période : les coûts s&apos;afficheront dès
          qu&apos;il y en aura.
        </p>
      ) : (
        <>
          <p className="section-text">
            Dépenses publicitaires de la période (Meta, Google Ads, LinkedIn) : {fmtEur(stats.spend)}
            {comparison && prev && <> ({comparison.previousLabel} : {fmtEur(prev.spend)})</>}. Une baisse de coût est en vert.
          </p>
          <p className="funnel-row-title">Tous canaux : payant et organique confondus.<InfoTip text={DEF.cost} /></p>
          <ol className="funnel funnel-costs" aria-label="Coût d'acquisition par étape, tous canaux">
            {STEPS.map((s) => {
              const c = cost(stats.spend, stats.funnel[s.key]);
              return (
                <li key={s.key} className="funnel-step funnel-cost">
                  <span className="funnel-label">{s.cost}</span>
                  <span className="kpi-row">
                    <span className="funnel-cost-value">{c == null ? "—" : fmtEur(c)}</span>
                    {d(c, prev ? cost(prev.spend, prev.funnel[s.key]) : undefined, fmtEur, true)}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="funnel-row-title">Payant seul : leads Meta, Google Ads et LinkedIn Ads.<InfoTip text={DEF.costPaid} /></p>
          <ol className="funnel funnel-costs funnel-costs-paid" aria-label="Coût d'acquisition par étape, leads payants">
            {STEPS.map((s) => {
              const c = cost(stats.spend, stats.paid[s.key]);
              return (
                <li key={s.key} className="funnel-step funnel-cost">
                  <span className="funnel-label">{s.cost}</span>
                  <span className="kpi-row">
                    <span className="funnel-cost-value">{c == null ? "—" : fmtEur(c)}</span>
                    {d(c, prev ? cost(prev.spend, prev.paid[s.key]) : undefined, fmtEur, true)}
                  </span>
                  <span className="funnel-step-pct">sur {fmtInt(stats.paid[s.key])} payants</span>
                </li>
              );
            })}
          </ol>
          <p className="section-note">
            Détail par plateforme, campagne et publicité : <Link href="/dashboards/payant">Acquisition payante →</Link>
          </p>
        </>
      )}

      <div className="chart-grid-2">
        <div className="chart-card">
          <h2 className="chart-title">Collecte mensuelle.<InfoTip text={DEF.collecteMensuelle} /></h2>
          <p className="chart-text">
            Souscriptions payées, par mois de paiement{comparison ? ", tout l'historique" : ""}. Total :{" "}
            {fmtEurCompact(collecteMensuelle.reduce((s, p) => s + p.value, 0))}.
          </p>
          <MonthlyBarChart data={collecteMensuelle} unit="eur" label="Montant collecté par mois et cumul" />
        </div>
        <div className="chart-card">
          <h2 className="chart-title">Nouveaux membres KYC complétés.<InfoTip text={DEF.kycMensuel} /></h2>
          <p className="chart-text">
            Par mois de première complétion KYC, comptes refusés exclus{comparison ? ", tout l'historique" : ""}. Total :{" "}
            {fmtInt(kyc.dated)} membres.
          </p>
          <MonthlyBarChart data={kyc.points} unit="count" label="Nouveaux membres KYC complétés par mois et cumul" />
        </div>
      </div>

      <p className="footnote">
        Sources : Attio, synchronisé toutes les heures. Le mois en cours est partiel. Le détail de chaque calcul
        s&apos;affiche au survol du « i ».
      </p>
    </section>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
