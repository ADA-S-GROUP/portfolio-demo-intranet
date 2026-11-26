import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import type { DashboardFilters } from "@/lib/filters";
import type { SnapCounts, SnapStep } from "@/lib/cohortSnapshot";
import { MATURITY_AGES, type MaturityPoint, type MaturityRow, type MaturityStage } from "@/lib/maturity";
import { ACC_PROFILE, HUB_PROFILE_JOIN, funnelConditions, parisDay, hubDay, type CohortBase } from "./dashboards";

/** Une cohorte à une date de photo. */
export type SnapRowAt = SnapCounts & { start: string; label: string };

/** CTE (après ACC_PROFILE) : premier paiement de chaque profil Hub, pour dater l'étape client. */
export const FIRST_PAYMENT = sql`
  inv AS (
    SELECT ap.profile_id, MIN(i.payment_date) AS d
    FROM mart_investments i JOIN acc_profile ap ON ap.account_id = i.account::text
    WHERE i.payment_date IS NOT NULL
    GROUP BY 1
  )`;

/**
 * Jour (heure de Paris) où un lead a atteint chaque étape, NULL si pas atteinte ou sans date : colonnes r0_d, r1_d,
 * hub_d, kyc_d, client_d. Mêmes dates que la Vue globale. Requiert f, HUB_PROFILE_JOIN et
 * `LEFT JOIN inv ON inv.profile_id = f.profile_hub_id` (FIRST_PAYMENT).
 */
export async function stageDayColumns(): Promise<SQL> {
  const day = (has: SQL, d: SQL) => sql`CASE WHEN ${has} THEN ${d} END`;
  return sql`
    ${day(sql`f.has_r0`, parisDay(sql`LEAST(f.r0_at, f.r1_at)`))} AS r0_d,
    ${day(sql`f.has_r1`, parisDay(sql`f.r1_at`))} AS r1_d,
    ${day(sql`f.has_hub_account`, await hubDay())} AS hub_d,
    ${day(sql`f.has_kyc`, parisDay(sql`f.first_kyc_completed_at`))} AS kyc_d,
    ${day(sql`f.is_client`, sql`COALESCE(inv.d::date, ${parisDay(sql`f.first_investment_at`)})`)} AS client_d`;
}

/**
 * Maturation des cohortes : pour chaque cohorte et chaque âge (jours depuis l'entrée), la part qui a atteint chaque
 * étape à cet âge. Chaque étape est datée comme dans la Vue globale (R0 = date de R0 ou de R1, KYC = première
 * complétion hors refusés, client = premier paiement…). Une étape atteinte avant l'entrée compte au jour 0 ; une étape
 * atteinte mais sans date ne compte à aucun âge (cf. undated). À un âge donné, seules les personnes entrées depuis au
 * moins ce nombre de jours sont dans le dénominateur (eligible).
 */
export async function getCohortMaturity(f: DashboardFilters, base: CohortBase): Promise<{ rows: MaturityRow[]; undated: Record<MaturityStage, number> }> {
  const unit = f.granularity === "month" ? "month" : "week";
  const vd = base === "hub" ? await hubDay() : null;
  const entry = vd ?? sql`f.created_at::date`;
  const start = vd
    ? sql`date_trunc(${sql.raw(`'${unit}'`)}, (${vd})::timestamp)::date`
    : f.granularity === "month" ? sql`f.cohort_month` : sql`f.cohort_week`;
  const label = f.granularity === "month" ? sql`to_char(start, 'YYYY-MM')` : sql`to_char(start, 'IYYY-"W"IW')`;
  const baseCond = vd ? sql`AND f.has_hub_account AND ${vd} IS NOT NULL` : sql``;
  // Pas de GREATEST(…, 0) : il ignore les NULL et compterait une étape non atteinte au jour 0. Avant l'entrée = jour 0.
  const reachedAt = (k: MaturityStage) =>
    sql`COUNT(*) FILTER (WHERE age >= ag.a AND ${sql.raw(`${k}_d`)} - entry <= ag.a)::int AS ${sql.raw(k)}`;
  const STAGE_KEYS: MaturityStage[] = ["r0", "r1", "hub", "kyc", "client"];

  const rows = await db.execute<{ start: string; label: string; age: number; eligible: number } & Record<MaturityStage, number>>(sql`
    WITH ${ACC_PROFILE},
    ${FIRST_PAYMENT},
    ev AS (
      SELECT ${start} AS start,
             (${entry})::date AS entry,
             (now() AT TIME ZONE 'Europe/Paris')::date - (${entry})::date AS age,
             ${await stageDayColumns()}
      FROM mart_investor_funnel f
      LEFT JOIN obj_people p ON p.record_id = f.person_id
      LEFT JOIN inv ON inv.profile_id = f.profile_hub_id
      ${HUB_PROFILE_JOIN}
      WHERE ${funnelConditions(f, "f", vd ?? undefined)} ${baseCond}
    )
    SELECT to_char(start, 'YYYY-MM-DD') AS start, ${label} AS label, ag.a AS age,
           COUNT(*) FILTER (WHERE age >= ag.a)::int AS eligible,
           ${sql.join(STAGE_KEYS.map(reachedAt), sql`, `)}
    FROM ev CROSS JOIN unnest(${sql.raw(`ARRAY[${MATURITY_AGES.join(",")}]`)}::int[]) AS ag(a)
    GROUP BY start, ag.a
    ORDER BY start, ag.a`);

  const undatedRows = await db.execute<Record<MaturityStage, number>>(sql`
    SELECT COUNT(*) FILTER (WHERE f.has_r0 AND LEAST(f.r0_at, f.r1_at) IS NULL)::int AS r0,
           COUNT(*) FILTER (WHERE f.has_r1 AND f.r1_at IS NULL)::int AS r1,
           COUNT(*) FILTER (WHERE f.has_hub_account AND ${await hubDay()} IS NULL)::int AS hub,
           COUNT(*) FILTER (WHERE f.has_kyc AND f.first_kyc_completed_at IS NULL)::int AS kyc,
           0 AS client
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    ${HUB_PROFILE_JOIN}
    WHERE ${funnelConditions(f, "f", vd ?? undefined)} ${baseCond}`);

  const byCohort = new Map<string, MaturityRow>();
  for (const r of rows) {
    let c = byCohort.get(r.start);
    if (!c) {
      c = { start: r.start, label: r.label, leads: 0, points: [] };
      byCohort.set(r.start, c);
    }
    const point: MaturityPoint = { age: Number(r.age), eligible: Number(r.eligible), r0: r.r0, r1: r.r1, hub: r.hub, kyc: r.kyc, client: r.client };
    if (point.age === 0) c.leads = point.eligible;
    c.points.push(point);
  }
  const u = undatedRows[0];
  return {
    rows: [...byCohort.values()],
    undated: { r0: Number(u?.r0 ?? 0), r1: Number(u?.r1 ?? 0), hub: Number(u?.hub ?? 0), kyc: Number(u?.kyc ?? 0), client: 0 },
  };
}

/**
 * Photos du tableau des cohortes à plusieurs dates (mode « Comparer à une photo passée », cf. lib/cohortSnapshot.ts) :
 * à la fin du jour `asOf`, une personne est dans sa cohorte si elle était entrée (lead créé, ou inscrit Hub), et une
 * étape compte si elle avait eu lieu (mêmes dates que la Vue globale ; repeater = premier paiement sur une deuxième
 * opération). Une étape atteinte mais sans date ne compte à aucune date : `undated` les recense. Les deux photos
 * suivent la même règle, l'écart ne mesure donc que ce qui s'est passé entre les deux dates.
 */
export async function getCohortSnapshots(
  f: DashboardFilters,
  base: CohortBase,
  dates: string[],
): Promise<{ rows: Map<string, SnapRowAt[]>; undated: Record<SnapStep, number> }> {
  const unit = f.granularity === "month" ? "month" : "week";
  const vd = base === "hub" ? await hubDay() : null;
  const entry = vd ?? sql`f.created_at::date`;
  const start = vd
    ? sql`date_trunc(${sql.raw(`'${unit}'`)}, (${vd})::timestamp)::date`
    : f.granularity === "month" ? sql`f.cohort_month` : sql`f.cohort_week`;
  const label = f.granularity === "month" ? sql`to_char(start, 'YYYY-MM')` : sql`to_char(start, 'IYYY-"W"IW')`;
  const baseCond = vd ? sql`AND f.has_hub_account AND ${vd} IS NOT NULL` : sql``;
  const STEPS: [SnapStep, string, string][] = [
    ["r0", "r0_d", "has_r0"],
    ["r1", "r1_d", "has_r1"],
    ["hub", "hub_d", "has_hub_account"],
    ["kyc", "kyc_d", "has_kyc"],
    ["clients", "client_d", "is_client"],
    ["repeaters", "repeater_d", "is_repeater"],
  ];
  const at = STEPS.map(([k, d]) => sql`COUNT(*) FILTER (WHERE entry <= a.asof AND ${sql.raw(d)} <= a.asof)::int AS ${sql.raw(k)}`);
  const undatedCols = STEPS.map(([k, d, has]) => sql`COUNT(*) FILTER (WHERE ${sql.raw(`h_${has}`)} AND ${sql.raw(d)} IS NULL)::int AS ${sql.raw(k)}`);

  const ev = sql`
    WITH ${ACC_PROFILE},
    inv_op AS (
      SELECT ap.profile_id, i.operation, MIN(i.payment_date) AS d
      FROM mart_investments i JOIN acc_profile ap ON ap.account_id = i.account::text
      WHERE i.payment_date IS NOT NULL
      GROUP BY 1, 2
    ),
    inv AS (SELECT profile_id, MIN(d) AS d, (array_agg(d ORDER BY d))[2] AS rep_d FROM inv_op GROUP BY 1),
    ev AS (
      SELECT ${start} AS start,
             (${entry})::date AS entry,
             ${await stageDayColumns()},
             CASE WHEN f.is_repeater THEN inv.rep_d::date END AS repeater_d,
             ${sql.join(STEPS.map(([, , has]) => sql`f.${sql.raw(has)} AS ${sql.raw(`h_${has}`)}`), sql`, `)}
      FROM mart_investor_funnel f
      LEFT JOIN obj_people p ON p.record_id = f.person_id
      LEFT JOIN inv ON inv.profile_id = f.profile_hub_id
      ${HUB_PROFILE_JOIN}
      WHERE ${funnelConditions(f, "f", vd ?? undefined)} ${baseCond}
    )`;

  const [rows, undatedRows] = await Promise.all([
    db.execute<{ asof: string; start: string; label: string; leads: number } & Record<SnapStep, number>>(sql`
      ${ev}
      SELECT to_char(a.asof, 'YYYY-MM-DD') AS asof, to_char(start, 'YYYY-MM-DD') AS start, ${label} AS label,
             COUNT(*) FILTER (WHERE entry <= a.asof)::int AS leads,
             ${sql.join(at, sql`, `)}
      FROM ev CROSS JOIN unnest(${`{${dates.join(",")}}`}::date[]) AS a(asof)
      GROUP BY a.asof, start
      HAVING COUNT(*) FILTER (WHERE entry <= a.asof) > 0
      ORDER BY a.asof, start`),
    db.execute<Record<SnapStep, number>>(sql`${ev} SELECT ${sql.join(undatedCols, sql`, `)} FROM ev`),
  ]);

  const out = new Map<string, SnapRowAt[]>(dates.map((d) => [d, []]));
  for (const r of rows) {
    out.get(r.asof)?.push({
      start: r.start,
      label: r.label,
      leads: Number(r.leads),
      r0: Number(r.r0), r1: Number(r.r1), hub: Number(r.hub), kyc: Number(r.kyc),
      clients: Number(r.clients), repeaters: Number(r.repeaters),
    });
  }
  const u = undatedRows[0];
  const undated = Object.fromEntries(STEPS.map(([k]) => [k, Number(u?.[k] ?? 0)])) as Record<SnapStep, number>;
  return { rows: out, undated };
}
