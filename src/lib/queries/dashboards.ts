import "server-only";
import { COHORT_AGE_DAYS } from "@/lib/cohortAge";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import type { DashboardFilters } from "@/lib/filters";
import { STAGES, subRule, type LeadFlags, type Segment, type StageKey } from "@/lib/cohortTargets";

/**
 * Requêtes communes des tableaux de bord (cohortes, filtres). La Vue globale est dans ./global.ts.
 * Sources (schéma public, alimenté par l'ETL n8n Attio → Postgres, lecture seule pour l'app) :
 *  - mart_investor_funnel : une ligne par lead (étape = lifecycle Attio), rafraîchie toutes les heures ;
 *  - mart_investments     : une ligne par souscription, rafraîchie par l'ETL toutes les heures à 45 ;
 *  - obj_profile_hub / obj_accounts : comptes Hub d'un profil (relation 1:n) et date de complétion KYC ;
 *  - obj_ad_spend_daily   : dépenses publicitaires poussées par l'agence.
 */


/**
 * Horodatage d'obj_* / mart_* lu tel quel : l'ETL n8n convertit déjà les dates Attio (en UTC) à l'heure de Paris avant
 * de les écrire (`DateTime.fromISO(…).toFormat(…)`, fuseau de l'instance n8n = Europe/Paris), en `timestamp` sans
 * fuseau. Il ne faut donc PAS les reconvertir depuis l'UTC (+1 h l'hiver, +2 h l'été, bascule au lendemain après 22 h).
 * Vaut aussi pour une date pure (R0, R1, inscription Hub). Ne pas utiliser sur un vrai `timestamptz` (tables de l'app,
 * error_logs) : pour ceux-là, `col AT TIME ZONE 'Europe/Paris'`.
 */
export const parisTs = (col: SQL): SQL => sql`(${col})::timestamp`;

/** Jour (heure de Paris) d'un horodatage d'obj_* / mart_* (voir parisTs). */
export const parisDay = (col: SQL): SQL => sql`(${col})::date`;

/* ───────────────────────── Inscription Hub d'une personne ───────────────────────── */

/**
 * Colonne « Hub Sign Up Date » du profil Hub : obj_profile_hub.hub_signup_date, créée hors init-database.
 * Sa présence est vérifiée une fois (seule la présence est mise en cache) : sans elle, hubDay() se rabat sur les comptes.
 */
const SIGNUP_COLUMN = "hub_signup_date";
let signupColumn: string | null = null;
export async function hubSignupColumn(): Promise<string | null> {
  if (!signupColumn) {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_profile_hub' AND column_name = ${SIGNUP_COLUMN}`);
    if (r[0]?.n) signupColumn = SIGNUP_COLUMN;
  }
  return signupColumn;
}

/** Jointure du profil Hub d'un lead (alias f), nécessaire à hubDay(). */
export const HUB_PROFILE_JOIN = sql`LEFT JOIN obj_profile_hub pvs ON pvs.record_id = f.profile_hub_id`;

/**
 * Jour où une personne est entrée dans Hub (heure de Paris) : sa date d'inscription Hub (Hub Sign Up Date du
 * profil), à défaut la création de son plus ancien compte, à défaut sa première complétion KYC. Une personne = une
 * date, quel que soit son nombre de comptes (nom propre, société…). Requiert HUB_PROFILE_JOIN.
 */
export async function hubDay(): Promise<SQL> {
  const fallback = sql`LEAST(f.first_account_created_at, f.first_kyc_completed_at)`;
  const col = await hubSignupColumn();
  if (!col) return parisDay(fallback);
  // Texte, date ou horodatage selon l'ETL : on ne garde qu'une valeur qui commence par une date AAAA-MM-JJ
  const raw = sql`pvs.${sql.identifier(col)}::text`;
  const signup = sql`CASE WHEN ${raw} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(${raw}, 19)::timestamp END`;
  return parisDay(sql`COALESCE(${signup}, ${fallback})`);
}

/* ───────────────────────── Montants investis ───────────────────────── */

/** CTE : comptes Hub → profil investisseur (relation 1:n). */
export const ACC_PROFILE = sql`
  acc_profile AS (
    SELECT u.account_id::text AS account_id, pv.record_id AS profile_id
    FROM obj_profile_hub pv CROSS JOIN LATERAL unnest(pv.hub_accounts_many) AS u(account_id)
    WHERE NOT pv.is_deleted
  )`;

/**
 * CTE (après ACC_PROFILE) : chaque souscription payée (date de paiement renseignée, supprimées exclues par
 * mart_investments) rattachée à UNE fiche au plus, souscription → compte → profil Hub → fiche People. Quand
 * plusieurs fiches pointent le même profil (ou qu'un compte est dans plusieurs profils), la fiche Investor l'emporte,
 * puis la plus ancienne : un montant n'est jamais compté deux fois. person_id NULL = lien manquant.
 */
export const PAID_ATTRIBUTION = sql`
  paid_attribution AS (
    SELECT DISTINCT ON (i.record_id)
           i.record_id, i.intent_amount AS amount, ap.profile_id, m.person_id,
           lower(m.person_type) = 'investor' AS is_investor
    FROM mart_investments i
    LEFT JOIN acc_profile ap ON ap.account_id = i.account::text
    LEFT JOIN mart_investor_funnel m ON m.profile_hub_id = ap.profile_id
    WHERE i.payment_date IS NOT NULL
    ORDER BY i.record_id, (m.person_id IS NOT NULL) DESC, (lower(m.person_type) = 'investor') DESC NULLS LAST,
             m.created_at, m.person_id
  )`;

/**
 * CTEs (après ACC_PROFILE) : montant payé à ce jour par lead (fiche People), selon PAID_ATTRIBUTION.
 * Même règle que « Collecté ». Joindre lead_invested sur f.person_id.
 */
export const LEAD_INVESTED = sql`
  ${PAID_ATTRIBUTION},
  lead_invested AS (
    SELECT person_id, SUM(amount)::float8 AS amount FROM paid_attribution WHERE person_id IS NOT NULL GROUP BY 1
  )`;

export type MonthPoint = { month: string; value: number };

/* ───────────────────────── Cohortes ───────────────────────── */

export type CohortRow = {
  start: string; // date de début de période AAAA-MM-JJ
  label: string; // 2025-W46 ou 2025-11
  leads: number;
  kyc: number;
  r0: number;
  r1: number;
  hub: number;
  clients: number;
  repeaters: number;
  /** Montant payé à ce jour par les personnes de la cohorte. */
  invested: number;
};

/** Valeur d'un champ vide, telle que mart_investor_funnel l'écrit pour les sources trackées. */
export const NOT_FILLED = "(non renseigné)";

/**
 * Sources renseignées dans Attio, lues sur la fiche People (alias `people`) et non sur mart_investor_funnel : le mart
 * est une photo prise à son dernier rafraîchissement, la fiche est à jour dès la synchro n8n. Vide = NOT_FILLED.
 * Une seule lecture pour tout l'intranet (anneaux, canaux, filtres), pour que les chiffres concordent d'un onglet à l'autre.
 */
export const SOURCE_COLUMNS = { l1: "source_trackee_l1", l2: "source_trackee_l2", channel: "lead_channel" } as const;
export type SourceDim = keyof typeof SOURCE_COLUMNS;
export const sourceRaw = (dim: SourceDim, people = "p"): SQL =>
  sql`NULLIF(btrim(${sql.raw(people)}.${sql.identifier(SOURCE_COLUMNS[dim])}::text), '')`;
export const sourceValue = (dim: SourceDim, people = "p"): SQL => sql`COALESCE(${sourceRaw(dim, people)}, ${NOT_FILLED})`;

/** Segment d'un lead : conseiller, assigné, sources renseignées dans Attio (L1, L2, lead channel), opération. */
export type LeadSegment = Partial<Pick<DashboardFilters, "expert" | "assigned" | "l1" | "l2" | "channel" | "operation">>;

/**
 * Conditions du segment sur la ligne du funnel (alias `alias`) et la fiche People (alias `people`, à joindre).
 * Une valeur « (non renseigné) » sélectionne les leads dont le champ est vide. Opération = le lead a au moins une
 * souscription (toutes étapes, supprimées exclues) sur l'opération, via son profil Hub → ses comptes.
 */
export function segmentConditions(s: LeadSegment, alias = "f", people = "p"): SQL[] {
  const a = sql.raw(alias);
  const p = sql.raw(people);
  const c: SQL[] = [];
  if (s.expert) c.push(sql`${a}.advisor_id = ${s.expert}::uuid`);
  if (s.assigned) c.push(sql`${p}.assigned_to = ${s.assigned}::uuid`);
  if (s.l1) c.push(sql`${sourceValue("l1", people)} = ${s.l1}`);
  if (s.l2) c.push(sql`${sourceValue("l2", people)} = ${s.l2}`);
  if (s.channel) c.push(sql`${sourceValue("channel", people)} = ${s.channel}`);
  if (s.operation) {
    c.push(sql`EXISTS (
      SELECT 1 FROM obj_profile_hub pvo JOIN mart_investments io ON io.account = ANY (pvo.hub_accounts_many)
      WHERE pvo.record_id = ${a}.profile_hub_id AND NOT pvo.is_deleted AND io.operation = ${s.operation}::uuid)`);
  }
  return c;
}

/** Un filtre de segment est-il actif ? */
export const hasSegment = (s: LeadSegment) => !!(s.expert || s.assigned || s.l1 || s.l2 || s.channel || s.operation);

/** Conditions communes aux tableaux filtrables (plage de dates sur la date d'entrée du lead, segments). */
export function funnelConditions(f: DashboardFilters, alias = "f", day?: SQL): SQL {
  const a = sql.raw(alias);
  const d = day ?? sql`${a}.created_at`;
  const c: SQL[] = [sql`lower(${a}.person_type) = 'investor'`];
  if (f.from) c.push(sql`${d} >= ${f.from}::date`);
  if (f.to) c.push(sql`${d} < (${f.to}::date + 1)`);
  c.push(...segmentConditions(f, alias, "p"));
  return sql.join(c, sql` AND `);
}

/** Date qui définit la cohorte : entrée du lead, ou ouverture de son compte Hub. */
export type CohortBase = "lead" | "hub";

/**
 * Cohortes par semaine ou par mois, avec les étapes atteintes.
 * base « lead » : leads regroupés par date d'entrée (colonne leads = leads de la cohorte).
 * base « hub » : personnes ayant un compte Hub, regroupées par date d'entrée dans Hub (hubDay : une personne
 * compte une fois, à la date de son inscription, même avec plusieurs comptes). Colonne leads = ces personnes ; celles
 * sans aucune date sont écartées, cf. getUndatedHub.
 */
export async function getCohorts(f: DashboardFilters, base: CohortBase = "lead", channel?: SQL): Promise<CohortRow[]> {
  const unit = f.granularity === "month" ? "month" : "week";
  const vd = base === "hub" ? await hubDay() : null;
  const start = vd
    ? sql`date_trunc(${sql.raw(`'${unit}'`)}, (${vd})::timestamp)::date`
    : f.granularity === "month" ? sql`f.cohort_month` : sql`f.cohort_week`;
  const label = f.granularity === "month" ? sql`to_char(${start}, 'YYYY-MM')` : sql`to_char(${start}, 'IYYY-"W"IW')`;
  const baseCond = vd ? sql`AND f.has_hub_account AND ${vd} IS NOT NULL` : sql``;
  const rows = await db.execute<CohortRow>(sql`
    WITH ${ACC_PROFILE}, ${LEAD_INVESTED}
    SELECT to_char(${start}, 'YYYY-MM-DD')                      AS start,
           ${label}                                             AS label,
           COUNT(*)::int                                        AS leads,
           COUNT(*) FILTER (WHERE f.has_kyc)::int               AS kyc,
           COUNT(*) FILTER (WHERE f.has_r0)::int                AS r0,
           COUNT(*) FILTER (WHERE f.has_r1)::int                AS r1,
           COUNT(*) FILTER (WHERE f.has_hub_account)::int     AS hub,
           COUNT(*) FILTER (WHERE f.is_client)::int             AS clients,
           COUNT(*) FILTER (WHERE f.is_repeater)::int           AS repeaters,
           COALESCE(SUM(pi.amount), 0)::float8                  AS invested
           ${channel ? sql`, ${channel} AS channel` : sql``}
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    LEFT JOIN lead_invested pi ON pi.person_id = f.person_id
    ${HUB_PROFILE_JOIN}
    WHERE ${funnelConditions(f, "f", vd ?? undefined)} ${baseCond}
    GROUP BY 1, 2 ${channel ? sql`, ${channel}` : sql``}
    ORDER BY 1`);
  return [...rows];
}

export type CohortAgeRow = Pick<CohortRow, "start" | "r0" | "r1" | "hub" | "kyc" | "clients" | "repeaters">;

/**
 * Cohortes mesurées au même âge : pour chaque personne, une étape compte si elle a eu lieu au plus COHORT_AGE_DAYS
 * jours après son entrée (création du lead, ou inscription Hub pour la base Hub). Mêmes dates d'étape que la Vue
 * globale (R0 = date de R0 ou de R1, R1, inscription Hub, première complétion KYC, premier paiement, paiement sur une
 * 2e opération). Une étape sans date n'est pas comptée. Mêmes filtres et mêmes cohortes que getCohorts.
 */
export async function getCohortsAtAge(f: DashboardFilters, base: CohortBase = "lead"): Promise<CohortAgeRow[]> {
  const unit = f.granularity === "month" ? "month" : "week";
  const vd = await hubDay();
  const isHub = base === "hub";
  const start = isHub
    ? sql`date_trunc(${sql.raw(`'${unit}'`)}, (${vd})::timestamp)::date`
    : f.granularity === "month" ? sql`f.cohort_month` : sql`f.cohort_week`;
  const entry = isHub ? vd : sql`f.created_at::date`;
  const baseCond = isHub ? sql`AND f.has_hub_account AND ${vd} IS NOT NULL` : sql``;
  // Écart en jours (date − date = entier) ; l'âge est écrit en dur pour éviter un paramètre au type ambigu
  const by = (has: SQL, d: SQL) =>
    sql`COUNT(*) FILTER (WHERE ${has} AND (${d})::date - (${entry})::date <= ${sql.raw(String(Math.trunc(COHORT_AGE_DAYS)))})::int`;
  const rows = await db.execute<CohortAgeRow>(sql`
    WITH ${ACC_PROFILE},
    inv AS (
      SELECT ap.profile_id, i.operation, MIN(i.payment_date) AS d
      FROM mart_investments i JOIN acc_profile ap ON ap.account_id = i.account::text
      WHERE i.payment_date IS NOT NULL
      GROUP BY 1, 2
    ),
    firsts AS (
      SELECT profile_id, MIN(d) AS client_d, (array_agg(d ORDER BY d))[2] AS repeater_d FROM inv GROUP BY 1
    )
    SELECT to_char(${start}, 'YYYY-MM-DD') AS start,
           ${by(sql`f.has_r0`, parisDay(sql`LEAST(f.r0_at, f.r1_at)`))} AS r0,
           ${by(sql`f.has_r1`, parisDay(sql`f.r1_at`))} AS r1,
           ${by(sql`f.has_hub_account`, vd)} AS hub,
           ${by(sql`f.has_kyc`, parisDay(sql`f.first_kyc_completed_at`))} AS kyc,
           ${by(sql`f.is_client`, sql`COALESCE(fi.client_d, ${parisDay(sql`f.first_investment_at`)})`)} AS clients,
           ${by(sql`f.is_repeater`, sql`fi.repeater_d`)} AS repeaters
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    LEFT JOIN firsts fi ON fi.profile_id = f.profile_hub_id
    ${HUB_PROFILE_JOIN}
    WHERE ${funnelConditions(f, "f", isHub ? vd : undefined)} ${baseCond}
    GROUP BY 1
    ORDER BY 1`);
  return [...rows];
}

/** Personnes avec un compte Hub mais sans aucune date (inscription, compte, KYC) : hors cohortes Hub. */
export async function getUndatedHub(f: DashboardFilters): Promise<number> {
  const rows = await db.execute<{ n: number }>(sql`
    SELECT COUNT(*)::int AS n
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    ${HUB_PROFILE_JOIN}
    WHERE ${funnelConditions({ ...f, from: null, to: null })} AND f.has_hub_account AND ${await hubDay()} IS NULL`);
  return Number(rows[0]?.n ?? 0);
}

export type Option = { value: string; label: string };
/** `channels` vide tant que la colonne lead_channel n'existe pas. */
export type FilterOptions = { experts: Option[]; assignees: Option[]; l1: Option[]; l2: Option[]; channels: Option[] };

/** Valeurs proposées dans les listes déroulantes de filtres (sources : de la plus fréquente à la moins fréquente, vide en dernier). */
export async function getFilterOptions(): Promise<FilterOptions> {
  const hasChannel = !!(await leadChannelColumn());
  const counted = (dim: SourceDim) => db.execute<Option>(sql`
    SELECT v AS value, v || ' (' || COUNT(*) || ')' AS label
    FROM (SELECT ${sourceValue(dim)} AS v
          FROM mart_investor_funnel f LEFT JOIN obj_people p ON p.record_id = f.person_id
          WHERE lower(f.person_type) = 'investor') s
    GROUP BY v ORDER BY (v = ${NOT_FILLED}), COUNT(*) DESC, v`);
  const [experts, assignees, l1, l2, channels] = await Promise.all([
    db.execute<Option>(sql`
      SELECT DISTINCT advisor_id::text AS value, advisor_name AS label
      FROM mart_investor_funnel WHERE advisor_id IS NOT NULL ORDER BY 2`),
    db.execute<Option>(sql`
      SELECT DISTINCT p.assigned_to::text AS value, COALESCE(w.full_name, p.assigned_to::text) AS label
      FROM obj_people p LEFT JOIN obj_workspace_users w ON w.member_id = p.assigned_to::text
      WHERE p.assigned_to IS NOT NULL AND NOT p.is_deleted ORDER BY 2`),
    counted("l1"),
    counted("l2"),
    hasChannel ? counted("channel") : Promise.resolve([] as Option[]),
  ]);
  return { experts: [...experts], assignees: [...assignees], l1: [...l1], l2: [...l2], channels: [...channels] };
}

/** Complète les mois sans valeur (0) du premier mois (ou `first`) jusqu'au mois courant (ou `last`) inclus. */
export function fillMonths(rows: MonthPoint[], first?: string, last?: string): MonthPoint[] {
  if (rows.length === 0) return [];
  const byMonth = new Map(rows.map((r) => [r.month, Number(r.value)]));
  const [y0, m0] = (first ?? rows[0].month).split("-").map(Number);
  const now = new Date();
  const [y1, m1] = last ? last.split("-").map(Number) : [now.getFullYear(), now.getMonth() + 1];
  const end = y1 * 12 + (m1 - 1);
  const out: MonthPoint[] = [];
  for (let i = y0 * 12 + (m0 - 1); i <= end; i++) {
    const month = `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
    out.push({ month, value: byMonth.get(month) ?? 0 });
  }
  return out;
}

/* ───────────────────────── Ciblage par cohorte ───────────────────────── */

/**
 * Lost Reason du profil Hub (obj_profile_hub.input_lost_reason), poussée par l'ETL n8n. Sa présence est vérifiée
 * une fois (seule la présence est mise en cache) : sans elle, les leads perdus ne se distinguent pas des autres.
 */
const LOST_COLUMN = "input_lost_reason";
let lostColumn: string | null = null;
export async function lostReasonColumn(): Promise<string | null> {
  if (!lostColumn) {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_profile_hub' AND column_name = ${LOST_COLUMN}`);
    if (r[0]?.n) lostColumn = LOST_COLUMN;
  }
  return lostColumn;
}

/**
 * Prochaine interaction prévue d'un lead (obj_people.next_interaction, ajoutée par init-database et alimentée par
 * l'ETL n8n). Sa présence est vérifiée une fois (seule la présence est mise en cache) : sans elle, personne n'a
 * d'interaction prévue.
 */
const NEXT_COLUMN = "next_interaction";
let nextColumn: string | null = null;
export async function nextInteractionColumn(): Promise<string | null> {
  if (!nextColumn) {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_people' AND column_name = ${NEXT_COLUMN}`);
    if (r[0]?.n) nextColumn = NEXT_COLUMN;
  }
  return nextColumn;
}

/**
 * Canal du lead tel que renseigné dans Attio (obj_people.lead_channel, ajoutée par init-database et alimentée par
 * l'ETL n8n). Sa présence est vérifiée une fois (seule la présence est mise en cache).
 */
const LEAD_CHANNEL_COLUMN = "lead_channel";
let channelColumn: string | null = null;
export async function leadChannelColumn(): Promise<string | null> {
  if (!channelColumn) {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_people' AND column_name = ${LEAD_CHANNEL_COLUMN}`);
    if (r[0]?.n) channelColumn = LEAD_CHANNEL_COLUMN;
  }
  return channelColumn;
}

/** Interaction prévue aujourd'hui ou plus tard (heure de Paris), sur l'alias p. Date, horodatage ou texte AAAA-MM-JJ… */
export async function plannedSql(): Promise<SQL> {
  const col = await nextInteractionColumn();
  if (!col) return sql`false`;
  const raw = sql`p.${sql.identifier(col)}::text`;
  return sql`(CASE WHEN ${raw} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(${raw}, 10)::date END >= (now() AT TIME ZONE 'Europe/Paris')::date)`;
}

/** Combinaison d'étapes et un nombre de leads, par cohorte : le client en déduit les segments (cohortTargets.ts). */
export type CohortFlagRow = LeadFlags & { start: string; label: string; n: number };

/** Lost Reason renseignée (profil Hub), sur l'alias pvs de HUB_PROFILE_JOIN. */
export async function lostSql(): Promise<SQL> {
  const col = await lostReasonColumn();
  return col
    ? sql`(COALESCE(btrim(pvs.${sql.identifier(col)}::text), '') NOT IN ('', '{}', '[]', 'null'))`
    : sql`false`;
}
/** Au moins un numéro de téléphone sur la fiche People (alias p). */
const HAS_PHONE = sql`(COALESCE(btrim(p.phone_number), '') <> '' OR COALESCE(cardinality(array_remove(p.phone_numbers, '')), 0) > 0)`;
const STAGE_SQL: Record<StageKey, SQL> = {
  r0: sql`f.has_r0`,
  r1: sql`f.has_r1`,
  hub: sql`f.has_hub_account`,
  kyc: sql`f.has_kyc`,
  client: sql`f.is_client`,
};
const cohortStart = (f: DashboardFilters) => (f.granularity === "month" ? sql`f.cohort_month` : sql`f.cohort_week`);

/** Leads de chaque cohorte (date d'entrée), comptés par combinaison d'étapes atteintes, lost et téléphone. */
export async function getCohortFlags(f: DashboardFilters): Promise<{ rows: CohortFlagRow[]; hasLost: boolean; hasPlanned: boolean }> {
  const start = cohortStart(f);
  const label = f.granularity === "month" ? sql`to_char(${start}, 'YYYY-MM')` : sql`to_char(${start}, 'IYYY-"W"IW')`;
  const [L, P] = await Promise.all([lostSql(), plannedSql()]);
  const rows = await db.execute<CohortFlagRow>(sql`
    SELECT to_char(${start}, 'YYYY-MM-DD') AS start, ${label} AS label,
           COALESCE(f.has_r0, false) AS r0, COALESCE(f.has_r1, false) AS r1,
           COALESCE(f.has_hub_account, false) AS hub, COALESCE(f.has_kyc, false) AS kyc,
           COALESCE(f.is_client, false) AS client, ${L} AS lost, COALESCE(${P}, false) AS planned, ${HAS_PHONE} AS phone,
           COUNT(*)::int AS n
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    ${HUB_PROFILE_JOIN}
    WHERE ${funnelConditions(f)}
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
    ORDER BY 1`);
  return { rows: [...rows], hasLost: !!(await lostReasonColumn()), hasPlanned: !!(await nextInteractionColumn()) };
}

export type TargetPerson = { id: string; name: string; cohort: string; created: string };

/** Les leads d'un segment (mêmes règles que segmentOf), pour une cohorte ou toute la plage. 300 au plus. */
export async function getTargetPeople(
  f: DashboardFilters,
  stage: StageKey,
  segment: Segment,
  cohort: string | null,
  sub: StageKey | null = null,
): Promise<TargetPerson[]> {
  const spec = STAGES.find((s) => s.key === stage)!;
  const [L, P0] = await Promise.all([lostSql(), plannedSql()]);
  const P = sql`COALESCE(${P0}, false)`;
  const later = spec.later.length ? sql.join(spec.later.map((k) => STAGE_SQL[k]), sql` OR `) : sql`false`;
  const prevOk = spec.prev ? STAGE_SQL[spec.prev] : sql`true`;
  const c: SQL[] = [sql`NOT COALESCE(${STAGE_SQL[stage]}, false)`];
  if (segment === "lost") c.push(L);
  else {
    c.push(sql`NOT ${L}`);
    if (segment === "later") c.push(sql`COALESCE(${later}, false)`);
    else {
      c.push(sql`NOT COALESCE(${later}, false)`);
      if (segment === "planned") c.push(P);
      else {
        c.push(sql`NOT ${P}`);
        if (segment === "nophone") c.push(sql`NOT ${HAS_PHONE}`);
        else {
          c.push(HAS_PHONE);
          c.push(segment === "upstream" ? sql`NOT COALESCE(${prevOk}, false)` : sql`COALESCE(${prevOk}, false)`);
        }
      }
    }
  }
  if (sub && (segment === "later" || segment === "upstream")) {
    const rule = subRule(spec, segment, sub);
    for (const k of rule.has) c.push(sql`COALESCE(${STAGE_SQL[k]}, false)`);
    for (const k of rule.not) c.push(sql`NOT COALESCE(${STAGE_SQL[k]}, false)`);
  }
  if (cohort) c.push(sql`${cohortStart(f)} = ${cohort}::date`);
  const rows = await db.execute<TargetPerson>(sql`
    SELECT f.person_id::text AS id, COALESCE(NULLIF(btrim(p.full_name), ''), p.email_address, '(sans nom)') AS name,
           to_char(${cohortStart(f)}, 'YYYY-MM-DD') AS cohort, to_char(f.created_at, 'YYYY-MM-DD') AS created
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    ${HUB_PROFILE_JOIN}
    WHERE ${funnelConditions(f)} AND ${sql.join(c, sql` AND `)}
    ORDER BY f.created_at DESC
    LIMIT 300`);
  return [...rows];
}
