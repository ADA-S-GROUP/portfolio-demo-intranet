import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { FilterMultiSelect } from "@/components/calls/FilterMultiSelect";
import { ErrorTrendChart } from "@/components/charts/ErrorTrendChart";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { ErrorWorklist, LevelPill } from "@/components/dashboards/ErrorWorklist";
import { InfoTip } from "@/components/InfoTip";
import { todayParisDate, type SearchParams } from "@/lib/filters";
import { fmtInt } from "@/lib/format";
import {
  countAllResolutions, countErrors, countResolved, getErrorFilterOptions, getFirstErrorDay, getNewErrorTrend, getOpenGroups,
  getRecentErrors, getSystemHealth, hasErrorLogs, OPEN_DAYS, type ErrorFilters, type SystemHealth, type TrendPoint,
} from "@/lib/queries/errors";
import {
  entityUrl, ERROR_MARKERS, executionUrl, isLevel, LEVEL_HELP, LEVEL_LABEL, LEVELS, N8N_BASE_URL, STACK, systemLabel, toolsOf,
} from "@/lib/stack";

export const metadata = { title: "Stack & erreurs — Portail Démo" };

const BASE = "/dashboards/erreurs";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const many = (v: string | string[] | undefined) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).filter(Boolean))];
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const frDate = (d: string) => d.split("-").reverse().join("/");
/** « 2026-10-27T14:05 » → « 27/10 14:05 ». */
const frStamp = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;

/** Plages du graphique ; les KPI, eux, sont toujours sur 7 jours. */
const RANGES = [
  { key: "7", label: "7 jours", days: 7 },
  { key: "30", label: "30 jours", days: 30 },
  { key: "tout", label: "Depuis le début", days: null },
] as const;
const JOURNAL_PAGE = 10;
const JOURNAL_MAX = 500;

type Counts = { critical: number; error: number; warning: number };
const sum = (points: TrendPoint[]): Counts =>
  points.reduce((a, p) => ({ critical: a.critical + p.critical, error: a.error + p.error, warning: a.warning + p.warning }), { critical: 0, error: 0, warning: 0 });

/** État d'une puce de la stack : rouge = critique ou erreur depuis 24 h, orange = erreurs sur 7 jours, or = alertes. */
type Health = { critical: number; error: number; warning: number; last24h: number; lastSeen: string | null };
const merge = (rows: SystemHealth[]): Health =>
  rows.reduce<Health>(
    (a, r) => ({
      critical: a.critical + r.critical, error: a.error + r.error, warning: a.warning + r.warning, last24h: a.last24h + r.last24h,
      lastSeen: !a.lastSeen || (r.lastSeen && r.lastSeen > a.lastSeen) ? r.lastSeen : a.lastSeen,
    }),
    { critical: 0, error: 0, warning: 0, last24h: 0, lastSeen: null },
  );
const state = (h: Health) => (h.last24h > 0 ? "red" : h.critical + h.error > 0 ? "amber" : h.warning > 0 ? "warn" : "ok");
const STATE_LABEL = { red: "erreurs depuis 24 h", amber: "erreurs cette semaine", warn: "alertes seulement", ok: "rien à signaler" };

const NEW_HELP =
  "Problèmes (flux × code × objet) apparus pour la première fois ces 7 derniers jours, aujourd'hui compris, face aux 7 jours d'avant. Un problème qui revient n'est pas recompté : une hausse = des problèmes nouveaux, quelle que soit la fréquence des synchros.";
const RESOLVED_HELP =
  "Problèmes marqués résolus ces 7 derniers jours dans « À traiter » (une résolution de tout un code compte chacun de ses problèmes), face aux 7 jours d'avant.";

/** Tableau de bord « Stack & erreurs » : la stack, la tendance sur 7 jours, ce qu'il reste à traiter, puis le journal. */
export default async function ErrorsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireView(BASE);
  const sp = await searchParams;

  const header = (
    <>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Stack &amp; erreurs.</h1>
      <p className="subtitle">Nos outils, les erreurs que remontent leurs workflows, et de quoi les traiter.</p>
      <DashboardTabs current={BASE} />
    </>
  );
  if (!(await hasErrorLogs())) {
    return (
      <section className="pv">
        {header}
        <div className="card-empty">La table error_logs n&apos;existe pas encore dans cette base.</div>
      </section>
    );
  }

  const today = todayParisDate();
  const options = await getErrorFilterOptions();
  const all = options.systems;
  const tools = many(sp.outil).filter((k) => STACK.some((t) => t.key === k));
  const range = RANGES.find((r) => r.key === one(sp.plage)) ?? RANGES[0];
  const firstDay = range.days === null ? ((await getFirstErrorDay()) ?? today) : null;
  const from = range.days === null ? (firstDay! < today ? firstDay! : today) : addDays(today, -(range.days - 1));
  const span = daysBetween(from, today) + 1;
  const weekly = span > 92;

  /** Filtre commun du haut de page : l'outil choisi sur la stack, rien d'autre. */
  const top = (a: string, b: string): ErrorFilters => ({ from: a, to: b, tools, systems: [], levels: [], codes: [], workflows: [], q: null });

  // Le journal : sa propre recherche, plus récent d'abord, 10 par 10.
  const jf: ErrorFilters = {
    from: DATE.test(one(sp.jdu)) ? one(sp.jdu) : addDays(today, -364),
    to: DATE.test(one(sp.jau)) ? one(sp.jau) : today,
    tools: [],
    systems: many(sp.jflux).filter((v) => all.includes(v)),
    levels: many(sp.jniveau).filter(isLevel),
    codes: many(sp.jcode).filter((v) => options.codes.includes(v)),
    workflows: [],
    q: one(sp.jq).trim().slice(0, 120) || null,
  };
  if (jf.from > jf.to) [jf.from, jf.to] = [jf.to, jf.from];
  const jn = Math.min(JOURNAL_MAX, Math.max(JOURNAL_PAGE, Number.parseInt(one(sp.jn), 10) || JOURNAL_PAGE));
  const journalActive = ["jq", "jflux", "jniveau", "jcode", "jdu", "jau", "jn"].some((k) => one(sp[k]) !== "");

  const [health, trend, cur7, prev7, resCur, resPrev, groups, nResolutions, recent, nRows] = await Promise.all([
    getSystemHealth(),
    getNewErrorTrend(top(from, today), all, weekly),
    getNewErrorTrend(top(addDays(today, -6), today), all, false),
    getNewErrorTrend(top(addDays(today, -13), addDays(today, -7)), all, false),
    countResolved(addDays(today, -6), today),
    countResolved(addDays(today, -13), addDays(today, -7)),
    getOpenGroups(top(today, today), all),
    countAllResolutions(),
    getRecentErrors(jf, all, jn),
    countErrors(jf, all),
  ]);
  const cur = sum(cur7);
  const prev = sum(prev7);

  const href = (params: Record<string, string | string[] | null>, hash = "") => {
    const u = new URLSearchParams();
    const curP: Record<string, string | string[] | null> = {
      outil: tools, plage: range.key === "7" ? null : range.key,
      jq: jf.q, jflux: jf.systems, jniveau: jf.levels, jcode: jf.codes,
      jdu: one(sp.jdu) ? jf.from : null, jau: one(sp.jau) ? jf.to : null, jn: one(sp.jn) ? String(jn) : null,
    };
    for (const [k, v] of Object.entries({ ...curP, ...params })) for (const x of Array.isArray(v) ? v : v ? [v] : []) u.append(k, x);
    const q = u.toString();
    return `${BASE}${q ? `?${q}` : ""}${hash}`;
  };

  const toolCards = STACK.map((t) => ({ tool: t, h: merge(health.filter((r) => toolsOf(r.system).some((x) => x.key === t.key))) }));
  const unknown = [...new Set(health.map((r) => r.system))].filter((s) => toolsOf(s).length === 0);
  const toolNames = tools.map((k) => STACK.find((t) => t.key === k)?.name ?? k).join(", ");

  const delta = (c: number, p: number) => {
    if (p === 0) return c === 0 ? "comme les 7 j d'avant" : "aucun les 7 j d'avant";
    const r = (c - p) / p;
    return `${r > 0 ? "+" : ""}${Math.round(r * 100)} % vs 7 j d'avant (${fmtInt(p)})`;
  };
  /** Moins de nouveaux problèmes = mieux ; plus de résolus = mieux. */
  const deltaClass = (c: number, p: number, more = false) => (c === p ? "" : (c < p) !== more ? "er-better" : "er-worse");

  return (
    <section className="pv">
      {header}

      <h2 className="section-title">La stack.</h2>
      <div className="er-stack" aria-label="Outils de la stack, 7 derniers jours">
        {toolCards.map(({ tool, h }) => {
          const s = state(h);
          const n = h.critical + h.error;
          const active = tools.includes(tool.key);
          return (
            <Link
              key={tool.key}
              href={href({ outil: active ? null : tool.key })}
              className={`er-chip er-${s}${active ? " er-chip-active" : ""}`}
              title={`${tool.name} (${tool.role}) : ${STATE_LABEL[s]} sur 7 jours${h.lastSeen ? ` · dernière le ${frStamp(h.lastSeen)}` : ""}. Cliquez pour filtrer la page.`}
            >
              <i className="er-dot" />
              <span className="er-chip-name">{tool.name}</span>
              {(n > 0 || h.warning > 0) && <span className="er-chip-count">{fmtInt(n > 0 ? n : h.warning)}</span>}
            </Link>
          );
        })}
        {unknown.map((sys) => {
          const h = merge(health.filter((r) => r.system === sys));
          const s = state(h);
          const n = h.critical + h.error;
          return (
            <span key={sys} className={`er-chip er-${s}`} title={`Système « ${sys} », rattaché à aucun outil de la stack : ${STATE_LABEL[s]}`}>
              <i className="er-dot" />
              <span className="er-chip-name">{sys}</span>
              {(n > 0 || h.warning > 0) && <span className="er-chip-count">{fmtInt(n > 0 ? n : h.warning)}</span>}
            </span>
          );
        })}
      </div>
      <p className="section-text er-stack-note">
        Erreurs (sinon alertes) des 7 derniers jours. Rouge : erreur ou plantage depuis 24 h. Cliquez un outil pour filtrer
        la page{tools.length > 0 && <> : <strong>{toolNames}</strong> · <Link href={href({ outil: null })}>tout afficher</Link></>}.
      </p>

      <h2 className="section-title">Est-ce qu&apos;on s&apos;améliore ?</h2>
      <p className="section-text">Les nouveaux problèmes et ceux que nous avons résolus, sur les 7 derniers jours.</p>
      <div className="lv-hero">
        <div className="lv-levels er-kpis">
          {(["critical", "error", "warning"] as const).map((l) => (
            <div key={l} className="lv-level">
              <span className="lv-level-label">
                Nouveaux · {LEVEL_LABEL[l].toLowerCase()}s
                <InfoTip text={`${NEW_HELP} ${LEVEL_LABEL[l]} : ${LEVEL_HELP[l].toLowerCase()}`} />
              </span>
              <span className="lv-level-value">{fmtInt(cur[l])}</span>
              <span className={`lv-level-sub ${deltaClass(cur[l], prev[l])}`}>{delta(cur[l], prev[l])}</span>
            </div>
          ))}
          <div className="lv-level">
            <span className="lv-level-label">Résolus<InfoTip text={RESOLVED_HELP} /></span>
            <span className="lv-level-value">{fmtInt(resCur.issues)}</span>
            <span className={`lv-level-sub ${deltaClass(resCur.issues, resPrev.issues, true)}`}>{delta(resCur.issues, resPrev.issues)}</span>
          </div>
        </div>
      </div>
      <div className="chart-card er-chart">
        <div className="er-chart-head">
          <span className="er-chart-title">Nouveaux problèmes par {weekly ? "semaine" : "jour"}.</span>
          <div className="presets er-ranges">
            {RANGES.map((r) => (
              <Link key={r.key} href={href({ plage: r.key === "7" ? null : r.key })} scroll={false} className={r.key === range.key ? "preset-active" : undefined}>
                {r.label}
              </Link>
            ))}
          </div>
        </div>
        <ErrorTrendChart data={trend} from={from} to={today} weekly={weekly} markers={ERROR_MARKERS} unit="nouveaux problèmes" />
      </div>

      <h2 className="section-title" id="a-traiter">À traiter.</h2>
      <p className="section-text">
        Chaque problème (flux × code × objet) vu sur les {OPEN_DAYS} derniers jours et pas encore marqué résolu, rangé par
        niveau, puis flux, puis code. Allez voir, corrigez, relancez, puis marquez-le « Résolu… » avec un motif. Un problème
        résolu qui réapparaît revient ici, marqué « Revenu ». Sans résolution, il sort seul de la liste {OPEN_DAYS} jours après
        sa dernière apparition.
      </p>
      <ErrorWorklist groups={groups} tools={tools} resolutions={nResolutions} viewer={{ id: user.id, admin: user.role === "admin" }} />

      <details className="ew-journal" id="journal" open={journalActive}>
        <summary>
          <span className="section-title">Le journal.</span>
          <span className="section-text">Rechercher une erreur précise : un code, un objet, une exécution, une date.</span>
        </summary>
        <form method="get" action={`${BASE}#journal`} className="filters">
          {tools.map((t) => <input key={t} type="hidden" name="outil" value={t} />)}
          {range.key !== "7" && <input type="hidden" name="plage" value={range.key} />}
          <label className="filter ew-search">
            <span>Recherche</span>
            <input type="search" name="jq" defaultValue={jf.q ?? ""} placeholder="message, code, id d'objet, exécution…" />
          </label>
          <FilterMultiSelect name="jflux" label="Flux" allLabel="Tous" plural="flux" options={all.map((s) => ({ value: s, label: systemLabel(s) === s ? s : `${systemLabel(s)} (${s})` }))} values={jf.systems} searchable={all.length > 8} />
          <FilterMultiSelect name="jniveau" label="Niveau" allLabel="Hors info" plural="niveaux" options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))} values={jf.levels} />
          <FilterMultiSelect name="jcode" label="Code" allLabel="Tous" plural="codes" options={options.codes.map((c) => ({ value: c, label: c }))} values={jf.codes} searchable />
          <label className="filter"><span>Du</span><input type="date" name="jdu" defaultValue={jf.from} /></label>
          <label className="filter"><span>Au</span><input type="date" name="jau" defaultValue={jf.to} /></label>
          <div className="filter-actions">
            <button type="submit" className="btn-primary btn-small">Rechercher</button>
            <Link href={href({ jq: null, jflux: null, jniveau: null, jcode: null, jdu: null, jau: null, jn: null }, "#journal")} className="btn-link">Réinitialiser</Link>
          </div>
        </form>
        <p className="cell-sub">
          {fmtInt(nRows)} ligne{nRows > 1 ? "s" : ""} du {frDate(jf.from)} au {frDate(jf.to)}, la plus récente d&apos;abord. Dépliez une ligne pour son contexte technique.
          {!N8N_BASE_URL && " Le lien vers l'exécution n8n arrivera avec l'adresse de l'environnement et l'id du workflow dans details."}
        </p>
        {recent.length === 0 ? (
          <div className="card-empty">Aucune ligne sur cette recherche.</div>
        ) : (
          <ul className="er-log">
            {recent.map((r) => {
              const eu = entityUrl(r.entityType, r.entityId);
              const xu = executionUrl(r.executionId, r.details);
              return (
                <li key={r.id} className="er-row">
                  <details>
                    <summary>
                      <span className="er-when">{frStamp(r.lastSeen)}</span>
                      <LevelPill level={r.level} />
                      <span className="er-row-main">
                        <span className="er-row-head">
                          <strong>{systemLabel(r.system)}</strong>
                          {r.workflow && <span> · {r.workflow}</span>}
                          {r.code && <span className="er-code"> · {r.code}</span>}
                          {r.occurrences > 1 && <span className="er-times"> ×{r.occurrences}</span>}
                        </span>
                        <span className="er-row-msg">{r.message ?? "(pas de message)"}</span>
                      </span>
                    </summary>
                    <div className="er-row-body">
                      <dl className="er-facts">
                        {r.entityType && <><dt>Objet</dt><dd>{r.entityType} · {eu ? <a href={eu} target="_blank" rel="noreferrer">{r.entityId} ↗</a> : r.entityId ?? "–"}</dd></>}
                        {r.executionId && <><dt>Exécution</dt><dd>{xu ? <a href={xu} target="_blank" rel="noreferrer">{r.executionId} ↗</a> : r.executionId}</dd></>}
                        <dt>Première</dt><dd>{frStamp(r.createdAt)}{r.occurrences > 1 ? ` · ${r.occurrences} fois dans la journée` : ""}</dd>
                        <dt>Ligne</dt><dd>#{r.id}</dd>
                      </dl>
                      {r.details && <pre className="er-json">{JSON.stringify(r.details, null, 2)}</pre>}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
        {nRows > recent.length && (
          <p className="cell-sub ew-foot">
            {fmtInt(recent.length)} sur {fmtInt(nRows)}
            {recent.length < JOURNAL_MAX && (
              <>
                {" · "}
                <Link href={href({ jn: String(recent.length + JOURNAL_PAGE) }, "#journal")} scroll={false}>
                  Afficher {Math.min(JOURNAL_PAGE, nRows - recent.length)} de plus
                </Link>
              </>
            )}
            {recent.length >= JOURNAL_MAX && " · affinez la recherche pour voir les suivantes"}
          </p>
        )}
      </details>

      <p className="footnote">
        Source : table error_logs, alimentée par les workflows (critical, error, warning, info) ; les info ne sont jamais
        comptées comme des erreurs. Résolutions : table error_resolutions, saisies depuis cette page. Une correction de fond
        se note avec « Noter une action », qui en mesure l&apos;effet dans le journal des actions.
      </p>
    </section>
  );
}
