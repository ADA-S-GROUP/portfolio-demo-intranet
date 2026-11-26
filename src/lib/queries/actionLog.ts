import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { parseFilters } from "@/lib/filters";
import {
  BASELINE_N,
  KPIS,
  cohortImpact,
  daysBetween,
  isKpi,
  shiftCohort,
  type ActionItem,
  type CohortImpact,
  type Curve,
  type Granularity,
  type Kpi,
} from "@/lib/actionLog";
import { compareAround, type MaturityRow } from "@/lib/maturity";
import { ACC_PROFILE, HUB_PROFILE_JOIN } from "./dashboards";
import { FIRST_PAYMENT, getCohortMaturity, stageDayColumns } from "./maturity";

/** Le journal, les actions les plus récentes d'abord (quelques dizaines de lignes). */
export async function getActions(): Promise<ActionItem[]> {
  const a = schema.actionLog;
  const u = schema.users;
  const rows = await db
    .select({ id: a.id, kind: a.kind, startedOn: a.startedOn, title: a.title, note: a.note, params: a.params, kpis: a.kpis, scope: a.scope, granularity: a.granularity, cohorts: a.cohorts, name: u.name, email: u.email })
    .from(a)
    .leftJoin(u, eq(u.id, a.createdBy))
    .orderBy(desc(a.startedOn), desc(a.createdAt));
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind === "errors" ? "errors" : "cohort",
    errors: r.kind === "errors" ? { systems: strings(r.params.systems), codes: strings(r.params.codes) } : null,
    startedOn: r.startedOn,
    title: r.title,
    note: r.note,
    kpis: r.kpis.filter(isKpi),
    scope: r.scope === "from_date" ? "from_date" : "cohorts",
    granularity: r.granularity === "month" ? "month" : "week",
    cohorts: r.cohorts,
    author: r.name || (r.email ? r.email.split("@")[0] : null),
  }));
}

/** Jour du premier lead investisseur (début de la liste des cohortes à la saisie). */
export async function getFirstLeadDay(): Promise<string> {
  const r = await db.execute<{ d: string | null }>(sql`
    SELECT to_char(MIN(created_at), 'YYYY-MM-DD') AS d FROM mart_investor_funnel WHERE lower(person_type) = 'investor'`);
  return r[0]?.d ?? new Date().toISOString().slice(0, 10);
}

/** Plafond des courbes (jours depuis le début de la cohorte). */
const MAX_DAYS = 1000;

/**
 * Courbes jour par jour de cohortes données (par date d'entrée du lead) : pour chaque étape, la part de la cohorte qui
 * l'avait atteinte au jour d depuis le début de la cohorte, de 0 à aujourd'hui. Une étape atteinte avant le début de
 * la cohorte compte au jour 0 ; sans date, à aucun jour.
 */
async function getCurves(g: Granularity, starts: string[], today: string): Promise<Map<string, Record<Kpi, Curve>>> {
  const out = new Map<string, Record<Kpi, Curve>>();
  if (starts.length === 0) return out;
  const start = g === "month" ? sql`f.cohort_month` : sql`f.cohort_week`;
  const rows = await db.execute<{ start: string; stage: string | null; dd: number | null; n: number }>(sql`
    WITH ${ACC_PROFILE}, ${FIRST_PAYMENT},
    ev AS (
      SELECT ${start} AS start, ${await stageDayColumns()}
      FROM mart_investor_funnel f
      LEFT JOIN inv ON inv.profile_id = f.profile_hub_id
      ${HUB_PROFILE_JOIN}
      WHERE lower(f.person_type) = 'investor' AND ${start} = ANY(${`{${starts.join(",")}}`}::date[])
    )
    SELECT to_char(start, 'YYYY-MM-DD') AS start, NULL::text AS stage, NULL::int AS dd, COUNT(*)::int AS n FROM ev GROUP BY 1
    UNION ALL
    SELECT to_char(start, 'YYYY-MM-DD'), s.stage, GREATEST(s.d - start, 0), COUNT(*)::int
    FROM ev CROSS JOIN LATERAL (VALUES ('r0', r0_d), ('r1', r1_d), ('hub', hub_d), ('kyc', kyc_d), ('client', client_d)) AS s(stage, d)
    WHERE s.d IS NOT NULL
    GROUP BY 1, 2, 3`);
  const sizes = new Map<string, number>();
  const hist = new Map<string, Map<number, number>>();
  for (const r of rows) {
    if (r.stage == null) sizes.set(r.start, Number(r.n));
    else {
      const k = `${r.start}|${r.stage}`;
      if (!hist.has(k)) hist.set(k, new Map());
      hist.get(k)!.set(Number(r.dd), Number(r.n));
    }
  }
  for (const s of starts) {
    const size = sizes.get(s) ?? 0;
    const len = Math.min(MAX_DAYS, Math.max(0, daysBetween(s, today))) + 1;
    const curves = {} as Record<Kpi, Curve>;
    for (const { key } of KPIS) {
      const h = hist.get(`${s}|${key}`);
      const rates: number[] = [];
      let cum = 0;
      for (let d = 0; d < len; d++) {
        cum += h?.get(d) ?? 0;
        rates.push(size > 0 ? cum / size : 0);
      }
      curves[key] = { size, rates };
    }
    out.set(s, curves);
  }
  return out;
}

export type FixedAgeVerdict = {
  kpi: Kpi;
  age: number;
  before: { rate: number; n: number; cohorts: number } | null;
  after: { rate: number; n: number; cohorts: number } | null;
  nextReadable: string | null;
};
export type ActionImpact = { cohorts: CohortImpact[]; fixedAge: FixedAgeVerdict[] };

/** Âges de lecture d'une action « toutes les cohortes à partir de la date ». */
export const FROM_DATE_AGES = [14, 30];

/**
 * Cohortes de la normale d'une cohorte visée : les BASELINE_N qui la précèdent, en sautant celles que l'action vise
 * aussi (une liste de novembre à mai : la normale de décembre est faite de cohortes d'avant novembre, pas de novembre).
 */
function baselineOf(c: string, targeted: string[], g: Granularity): string[] {
  const out: string[] = [];
  for (let x = shiftCohort(c, g, -1); out.length < BASELINE_N; x = shiftCohort(x, g, -1)) if (!targeted.includes(x)) out.push(x);
  return out;
}

/** Impact de chaque action « Cohortes & KPI » du journal, recalculé depuis les dates des étapes (tous les leads, sans filtre). */
export async function getActionImpacts(actions: ActionItem[], today: string): Promise<Record<string, ActionImpact>> {
  const out: Record<string, ActionImpact> = {};
  for (const g of ["week", "month"] as const) {
    const mine = actions.filter((a) => a.kind === "cohort" && a.granularity === g);
    if (mine.length === 0) continue;
    // Cohortes visées et leurs BASELINE_N précédentes (la normale).
    const needed = new Set<string>();
    for (const a of mine)
      if (a.scope === "cohorts") for (const c of a.cohorts) [c, ...baselineOf(c, a.cohorts, g)].forEach((x) => needed.add(x));
    const curves = await getCurves(g, [...needed], today);
    const maturity: MaturityRow[] = mine.some((a) => a.scope === "from_date")
      ? (await getCohortMaturity({ ...parseFilters({}), granularity: g }, "lead")).rows
      : [];
    for (const a of mine) {
      if (a.scope === "cohorts") {
        const cohorts = a.cohorts.flatMap((c) =>
          a.kpis.map((k) => {
            const cur = curves.get(c)?.[k] ?? { size: 0, rates: [0] };
            const prev = baselineOf(c, a.cohorts, g).map((x) => curves.get(x)?.[k]).filter((x): x is Curve => !!x);
            return cohortImpact(c, g, k, a.startedOn, today, cur, prev);
          }),
        );
        out[a.id] = { cohorts, fixedAge: [] };
      } else {
        const fixedAge = a.kpis.flatMap((k) =>
          FROM_DATE_AGES.map((age) => {
            const c = compareAround(maturity, k, age, a.startedOn, g);
            const side = (r: typeof c.beforeRate, n: number) => (r ? { rate: r.rate, n: r.n, cohorts: n } : null);
            return { kpi: k, age, before: side(c.beforeRate, c.before.length), after: side(c.afterRate, c.after.length), nextReadable: c.nextReadable };
          }),
        );
        out[a.id] = { cohorts: [], fixedAge };
      }
    }
  }
  return out;
}
