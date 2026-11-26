import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { FilterMultiSelect } from "@/components/calls/FilterMultiSelect";
import { KycCohortChart, KycPendingChart, KycShareChart } from "@/components/charts/KycCharts";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { InfoTip } from "@/components/InfoTip";
import { KycAccountList } from "@/components/kyc/KycAccountList";
import { KycLevels } from "@/components/kyc/KycLevels";
import { KycTabs } from "@/components/kyc/KycTabs";
import { DEF } from "@/lib/definitions";
import { todayParisDate, type Granularity, type Range, type SearchParams } from "@/lib/filters";
import { fmtInt, fmtPct } from "@/lib/format";
import { isKycState, KYC_BASES, KYC_STATES, kycState, LATE_DAYS, PENDING_TARGET, type KycBase, type KycState } from "@/lib/kyc";
import {
  ACCOUNTS_LIMIT, getFirstKycDay, getFirstRefusalDay, getKycCohorts, getKycSpeed, getKycSummary, getPendingDaily,
  getValidatedShare, kycColumns, type KycSpeed,
} from "@/lib/queries/kyc";

export const metadata = { title: "KYC — Portail Démo" };

const BASE = "/dashboards/kyc";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DAYS = 90;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const many = (v: string | string[] | undefined) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).filter(Boolean))];
const realDate = (v: string) => DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const frDate = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
const cohortLabel = (c: string, weekly: boolean) => (weekly ? `Semaine du ${frDate(c)}` : `${monthName(c)} ${c.slice(0, 4)}`);
const fmtDays = (d: number) => (d < 1 ? `${Math.max(1, Math.round(d * 24))} h` : `${d.toFixed(1).replace(".", ",").replace(/,0$/, "")} j`);
const share = (s: KycSpeed) => (s.judged > 0 ? s.fast / s.judged : null);

/**
 * Tableau de bord KYC : la pile des KYC en attente de notre décision (objectif 0 à 10), la vitesse de traitement mois
 * par mois, la part des KYC validés, le traitement par cohorte et la liste des comptes à traiter (lien Hub).
 * Reprise du classeur « BI - KYC ».
 */
export default async function KycPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards/kyc");
  const sp = await searchParams;
  const today = todayParisDate();

  // Période : 90 derniers jours par défaut, « depuis le début » = periode=tout
  const all = one(sp.periode) === "tout";
  let from: string | null = realDate(one(sp.du)) ? one(sp.du) : all ? null : addDays(today, -(DEFAULT_DAYS - 1));
  let to: string | null = realDate(one(sp.au)) ? one(sp.au) : null;
  if (from && to && from > to) [from, to] = [to, from];
  if (to && to > today) to = today;
  const range: Range = { from, to };
  const base: KycBase = one(sp.base) === "compte" ? "compte" : "kyc";
  const gran: Granularity = one(sp.g) === "mois" ? "month" : "week";
  const weekly = gran === "week";
  const statuses = many(sp.statut).filter(isKycState);

  const [cols, firstDay, firstRefusal] = await Promise.all([kycColumns(), getFirstKycDay(), getFirstRefusalDay()]);
  const curveFrom = from ?? firstDay ?? today;
  const curveTo = to ?? today;

  // Cohortes : sans filtre de statut = tous les états (« pas encore complétés » seulement sur la base compte ouvert)
  const chartStates: KycState[] = (statuses.length ? statuses : KYC_STATES.map((s) => s.key)).filter((s) => base === "compte" || s !== "todo");
  // Listes repliées, chargées à l'ouverture : en attente et refusés (les deux états à traiter), plus les autres
  // états choisis dans le filtre
  const otherStates = statuses.filter((s) => s !== "pending" && s !== "refused");

  const [summary, speed, pendingDaily, validatedShare, cohorts] = await Promise.all([
    getKycSummary(range),
    cols.validation ? getKycSpeed(6) : Promise.resolve([]),
    cols.validation ? getPendingDaily(curveFrom, curveTo) : Promise.resolve([]),
    cols.validation ? getValidatedShare(curveFrom, curveTo) : Promise.resolve([]),
    getKycCohorts(base, gran, range),
  ]);

  const periodLabel = from || to ? `du ${frDate(from ?? firstDay ?? today)} au ${frDate(to ?? today)}` : "depuis le début";
  const over = summary.pendingNow - PENDING_TARGET;
  // Mois en cours face au précédent ; en tout début de mois (rien encore à mesurer), le dernier mois mesuré
  const ci = speed.length > 1 && speed[speed.length - 1].judged === 0 ? speed.length - 2 : speed.length - 1;
  const cur = speed[ci];
  const prev = ci > 0 ? speed[ci - 1] : undefined;
  const curShare = cur ? share(cur) : null;
  const prevShare = prev ? share(prev) : null;
  const firstTryFrom = firstRefusal ? firstRefusal.slice(0, 7) : null;

  const href = (params: Record<string, string | string[] | null>, hash = "") => {
    const u = new URLSearchParams();
    const curP: Record<string, string | string[] | null> = {
      periode: all && !sp.du ? "tout" : null, du: sp.du ? from : null, au: sp.au ? to : null,
      base: base === "compte" ? "compte" : null, g: weekly ? null : "mois", statut: statuses,
    };
    for (const [k, v] of Object.entries({ ...curP, ...params })) for (const x of Array.isArray(v) ? v : v ? [v] : []) u.append(k, x);
    const q = u.toString();
    return `${BASE}${q ? `?${q}` : ""}${hash}`;
  };
  const preset = (n: number | null) => (n === null ? href({ periode: "tout", du: null, au: null }) : href({ periode: null, du: addDays(today, -(n - 1)), au: null }));
  const activePreset = (n: number | null) => (sp.au ? false : n === null ? all && !sp.du : from === addDays(today, -(n - 1)));
  const total = (c: (typeof cohorts)[number]) => chartStates.reduce((a, s) => a + c[s], 0);

  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>KYC.</h1>
      <p className="subtitle">Les KYC qui attendent notre décision, la vitesse à laquelle on les traite, cohorte par cohorte.</p>
      <DashboardTabs current={BASE} />
      <KycTabs current={BASE} />

      <form method="get" action={BASE} className="filters">
        <label className="filter"><span>Du</span><input type="date" name="du" defaultValue={from ?? ""} /></label>
        <label className="filter"><span>Au</span><input type="date" name="au" defaultValue={to ?? ""} /></label>
        <FilterMultiSelect
          name="statut"
          label="Statut du KYC"
          allLabel="Tous"
          plural="statuts"
          options={KYC_STATES.map((s) => ({ value: s.key, label: s.label }))}
          values={statuses}
        />
        {base === "compte" && <input type="hidden" name="base" value="compte" />}
        {!weekly && <input type="hidden" name="g" value="mois" />}
        <div className="filter-actions">
          <button type="submit" className="btn-primary btn-small">Appliquer</button>
          <a href={BASE} className="btn-link">Réinitialiser</a>
        </div>
      </form>
      <div className="presets">
        <Link href={preset(30)} className={activePreset(30) ? "preset-active" : undefined}>30 derniers jours</Link>
        <Link href={preset(90)} className={activePreset(90) ? "preset-active" : undefined}>90 derniers jours</Link>
        <Link href={preset(365)} className={activePreset(365) ? "preset-active" : undefined}>12 mois</Link>
        <Link href={preset(null)} className={activePreset(null) ? "preset-active" : undefined}>Depuis le début</Link>
      </div>

      <div className="lv-hero kyc-hero">
        <div className="lv-hero-top">
          <div>
            <span className="kpi-label">En attente de notre décision<InfoTip text={DEF.kycPending} /></span>
            <div className={`lv-hero-value ${over > 0 ? "kyc-over" : "kyc-ok"}`}>
              {fmtInt(summary.pendingNow)}
              <span className="lv-hero-target"> / {PENDING_TARGET} max.</span>
            </div>
            {summary.pendingNow > 0 && (
              <span className="lv-hero-sub">
                {fmtInt(summary.lateNow)} depuis plus de {LATE_DAYS} j
                {summary.oldestPending && ` · plus ancien : ${daysBetween(summary.oldestPending, today)} j`}
              </span>
            )}
          </div>
          {cur && (
            <div className="lv-hero-side">
              <span className="kpi-label">Traités en {LATE_DAYS} j · {monthName(cur.month)}<InfoTip text={DEF.kycSpeed} /></span>
              <span className="lv-hero-side-value">{curShare === null ? "–" : fmtPct(cur.fast, cur.judged)}</span>
              <span className="lv-hero-sub">
                {prev && curShare !== null && prevShare !== null && (
                  <span
                    className={`kyc-speed-delta ${curShare > prevShare ? "er-better" : curShare < prevShare ? "er-worse" : ""}`}
                    title={`${monthName(prev.month)} : ${fmtPct(prev.fast, prev.judged)}`}
                  >
                    {curShare >= prevShare ? "+" : ""}{Math.round(100 * (curShare - prevShare))} pts vs {monthName(prev.month)}
                  </span>
                )}
                {cur.medianDays !== null && (
                  <span title={prev?.medianDays != null ? `${monthName(prev.month)} : ${fmtDays(prev.medianDays)}` : undefined}>
                    {" · "}médian {fmtDays(cur.medianDays)}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>
        <KycLevels
          counts={{ completed: summary.completed, validated: summary.validated, refused: summary.refused, returned: summary.returned, pending: summary.pending }}
          from={from}
          to={to}
          periodLabel={periodLabel}
        />
        <span className="kyc-hero-note">
          {periodLabel[0].toUpperCase() + periodLabel.slice(1)}
          <InfoTip
            text={`Ligne du dessous : KYC complétés ${periodLabel}, selon leur état aujourd'hui (% des KYC complétés). En attente et refusés = les deux états où nous avons une action à faire ; cliquez sur « Refusés » pour voir combien sont vraiment à relancer. Comptes ouverts sur la même période : ${fmtInt(summary.opened)}, dont ${fmtPct(summary.openedValidated, summary.opened)} avec un KYC validé (l'indicateur du classeur). En haut : maintenant, et le mois en cours face au précédent, quelle que soit la période.`}
          />
        </span>
      </div>

      <div className="chart-grid-2 kyc-curves">
        <div className="chart-card">
          <h2 className="chart-title">
            La pile, jour par jour.
            <InfoTip
              text={
                (cols.refusal && cols.recompletion
                  ? "Recoupé à partir des dates du compte : complété, décidé (validé ou refusé), recomplété. Aujourd'hui = maintenant. Les dates de refus et de recomplétion n'existent que depuis leur création : avant, un refusé ne compte pas et un dossier renvoyé compte depuis sa première complétion."
                  : "Recoupé à partir des dates du compte. Sans date de refus ni de recomplétion, un refusé ne compte jamais et un dossier renvoyé puis recomplété compte depuis sa première complétion : le passé est approché, aujourd'hui est exact.") +
                ` Période : celle des filtres (${periodLabel}).`
              }
            />
          </h2>
          <p className="chart-text">KYC en attente de notre décision en fin de journée. Objectif : rester dans la zone verte (0 à {PENDING_TARGET}).</p>
          {cols.validation ? (
            <KycPendingChart data={pendingDaily} width={520} />
          ) : (
            <div className="card-empty">La date de validation des KYC (kyc_first_validation_ts) n&apos;est pas encore dans la base : la courbe ne peut pas être reconstituée.</div>
          )}
        </div>
        <div className="chart-card">
          <h2 className="chart-title">
            La part des KYC validés.
            <InfoTip
              text={`En cumulé, jour après jour${daysBetween(curveFrom, curveTo) > 120 ? " (un point par semaine)" : ""} : les validés sur les KYC complétés (trait plein), et en gris sur les comptes ouverts (l'indicateur du classeur). Elle doit monter ou tenir : si elle baisse alors qu'il n'y a rien en attente, ce sont les refusés qu'on ne va pas chercher, ou des leads moins qualifiés.`}
            />
          </h2>
          <p className="chart-text">Le but : qu&apos;elle monte. Une baisse sans KYC en attente = des refusés qu&apos;on ne récupère pas.</p>
          {cols.validation ? (
            <KycShareChart data={validatedShare} width={520} />
          ) : (
            <div className="card-empty">La date de validation des KYC n&apos;est pas encore dans la base.</div>
          )}
        </div>
      </div>

      {speed.length > 0 && (
        <>
          <h2 className="section-title">La vitesse de traitement.</h2>
          <p className="section-text">
            Par mois de complétion du KYC : la part décidée (validée{cols.refusal ? " ou refusée" : ""}) en {LATE_DAYS} jours au
            plus. Un KYC toujours en attente compte comme hors délai dès qu&apos;il a plus de {LATE_DAYS} jours.
            {!cols.refusal && " Les refusés et les renvoyés n'ont pas encore de date de décision : ils sont hors calcul."}
          </p>
          <div className="table-scroll">
            <table className="table table-compact kyc-speed">
              <thead>
                <tr>
                  <th>Mois de complétion</th>
                  <th className="num">KYC complétés</th>
                  <th className="num">Pris en compte</th>
                  <th className="num">Traités en {LATE_DAYS} j</th>
                  <th className="num">%</th>
                  <th className="num">Délai médian</th>
                  <th className="num">Toujours en attente</th>
                  <th className="num">Sans date de décision</th>
                  {cols.refusal && <th className="num">Validés du premier coup</th>}
                </tr>
              </thead>
              <tbody>
                {[...speed].reverse().map((s) => (
                  <tr key={s.month}>
                    <td>{monthName(s.month)} {s.month.slice(0, 4)}{s.month === today.slice(0, 7) && <span className="cell-sub">en cours</span>}</td>
                    <td className="num">{fmtInt(s.completed)}</td>
                    <td className="num">{fmtInt(s.judged)}</td>
                    <td className="num">{fmtInt(s.fast)}</td>
                    <td className="num num-strong">{fmtPct(s.fast, s.judged)}</td>
                    <td className="num">{s.medianDays === null ? "–" : fmtDays(s.medianDays)}</td>
                    <td className={`num${s.waiting > 0 ? " kyc-late" : ""}`}>{fmtInt(s.waiting)}</td>
                    <td className="num">{fmtInt(s.undated)}</td>
                    {cols.refusal && (
                      <td className="num">{firstTryFrom && s.month >= firstTryFrom ? fmtPct(s.firstTry, s.decided) : "–"}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="section-title" id="cohortes">Le traitement par cohorte.</h2>
      <p className="section-text">
        Une barre par {weekly ? "semaine" : "mois"} de {base === "kyc" ? "complétion du KYC" : "d'ouverture du compte"} : sa
        hauteur = les {base === "kyc" ? "KYC complétés" : "comptes ouverts"}, empilés par état actuel. Les traités et ceux
        qui attendent l&apos;investisseur sont estompés ; en or plein, les KYC en attente de notre décision. Une cohorte
        passée qui garde de l&apos;or n&apos;est pas normale.
      </p>
      <div className="presets">
        {KYC_BASES.map((b) => (
          <Link key={b.key} href={href({ base: b.key === "compte" ? "compte" : null }, "#cohortes")} className={base === b.key ? "preset-active" : undefined}>{b.label}</Link>
        ))}
        <span className="kyc-sep" aria-hidden>·</span>
        <Link href={href({ g: null }, "#cohortes")} className={weekly ? "preset-active" : undefined}>Par semaine</Link>
        <Link href={href({ g: "mois" }, "#cohortes")} className={!weekly ? "preset-active" : undefined}>Par mois</Link>
      </div>
      <div className="chart-card">
        <KycCohortChart data={cohorts} states={chartStates} weekly={weekly} today={today} />
        {cohorts.length > 0 && (
          <details className="chart-data">
            <summary>Les chiffres par cohorte</summary>
            <div className="table-scroll">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>Cohorte</th>
                    <th className="num">{base === "kyc" ? "KYC" : "Comptes"}</th>
                    {KYC_STATES.filter((s) => chartStates.includes(s.key)).map((s) => <th key={s.key} className="num">{s.short}</th>)}
                    <th className="num">% validés</th>
                    <th className="num">% traités</th>
                  </tr>
                </thead>
                <tbody>
                  {[...cohorts].reverse().map((c) => {
                    const done = c.validated + c.refused + c.returned + c.pending;
                    return (
                      <tr key={c.cohort}>
                        <td>{cohortLabel(c.cohort, weekly)}</td>
                        <td className="num">{fmtInt(total(c))}</td>
                        {KYC_STATES.filter((s) => chartStates.includes(s.key)).map((s) => (
                          <td key={s.key} className={`num${s.key === "pending" && c.pending > 0 ? " kyc-cell-pending" : ""}`}>{fmtInt(c[s.key])}</td>
                        ))}
                        <td className="num">{fmtPct(c.validated, base === "kyc" ? done : done + c.todo)}</td>
                        <td className="num">{fmtPct(c.validated + c.refused, done)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="cell-sub">
              % validés : sur les {base === "kyc" ? "KYC complétés" : "comptes ouverts (l'indicateur du classeur)"}. % traités : validés ou refusés, sur les KYC complétés.
            </p>
          </details>
        )}
      </div>

      <h2 className="section-title" id="comptes">Les KYC à traiter.</h2>
      <p className="section-text">
        Les deux listes où nous avons une action à faire, chargées à l&apos;ouverture. « Hub » ouvre le KYC du compte dans le
        back-office, là où on le valide ou le refuse ; « Attio » ouvre la fiche de la personne.
      </p>
      <div className="kyc-lists">
        <KycAccountList
          title="En attente de notre décision"
          hint="Tous, quelle que soit la période : l'attente la plus ancienne d'abord."
          count={summary.pendingNow}
          states={["pending"]}
          from={from}
          to={to}
          today={today}
          limit={ACCOUNTS_LIMIT}
        />
        <KycAccountList
          title="Refusés"
          hint={`KYC complétés ${periodLabel}, les plus récents d'abord ; « À relancer » par défaut.`}
          count={summary.refused}
          states={["refused"]}
          from={from}
          to={to}
          today={today}
          limit={ACCOUNTS_LIMIT}
        />
        {otherStates.length > 0 && (
          <KycAccountList
            title={otherStates.map((s) => kycState(s).label).join(", ")}
            hint={`Filtre statut : ${otherStates.includes("todo") ? "comptes ouverts" : "KYC complétés"} ${periodLabel}, les plus récents d'abord.`}
            count={null}
            states={otherStates}
            from={from}
            to={to}
            today={today}
            limit={ACCOUNTS_LIMIT}
          />
        )}
      </div>

      <p className="footnote">
        Source : comptes Hub (obj_accounts, synchronisés depuis Attio), un compte = un KYC ; statut actuel (type_7),
        première complétion, première validation{cols.refusal ? ", premier refus" : ""}{cols.recompletion ? ", dernière complétion" : ""}.
        Rien n&apos;est historisé : le passé est recoupé à partir de ces dates. Qui a validé ou refusé (nous ou le prestataire KYC)
        n&apos;est pas connu.
      </p>
    </section>
  );
}
