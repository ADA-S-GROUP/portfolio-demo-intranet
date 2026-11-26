import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import type { GlobalFilters, Range } from "@/lib/filters";
import { PAID_PLATFORM_OF_LEAD } from "./acquisition";
import { ACC_PROFILE, HUB_PROFILE_JOIN, fillMonths, parisDay, segmentConditions, hubDay, type MonthPoint } from "./dashboards";

/**
 * Requêtes de la Vue globale : ce qui s'est passé sur une période, chaque étape étant datée par le jour où elle a eu
 * lieu (et non par la date d'entrée du lead, qui est le principe des cohortes). Sans période = depuis le lancement,
 * et les étapes non datées comptent quand même.
 * Sources : mart_investor_funnel (une ligne par lead), mart_investments (souscriptions non supprimées),
 * obj_operations, obj_ad_spend_daily.
 */

/** Statuts Hub d'une opération (synchronisés dans obj_operations.hub_status). */
export const OPERATION_ENDED = "SUBSCRIPTION_ENDED";
export const OPERATIONS_OPEN = ["PRE_SUBSCRIPTION_OPENED", "SUBSCRIPTION_OPEN"];

/** Condition « la date tombe dans la période » ; TRUE sans période (les dates vides comptent alors aussi). */
function inRange(r: Range, day: SQL): SQL {
  const c: SQL[] = [];
  if (r.from) c.push(sql`${day} >= ${r.from}::date`);
  if (r.to) c.push(sql`${day} <= ${r.to}::date`);
  return c.length ? sql.join(c, sql` AND `) : sql`TRUE`;
}

/** Segment de leads (Conseiller, sources Attio) en conditions supplémentaires « AND … » sur f (funnel) et p (People). */
const segmentAnd = (f: GlobalFilters): SQL => {
  const c = segmentConditions(f);
  return c.length ? sql`AND ${sql.join(c, sql` AND `)}` : sql``;
};

/**
 * Souscription d'un investisseur du segment (via compte → profil → lead) ; toutes sans segment. Avec une opération
 * choisie, seules ses souscriptions comptent (collecte de l'opération par les investisseurs du segment).
 */
const segmentOfInvestment = (f: GlobalFilters): SQL => {
  const c = segmentConditions({ ...f, operation: null });
  const op = f.operation ? sql` AND i.operation = ${f.operation}::uuid` : sql``;
  return c.length
    ? sql`AND EXISTS (
        SELECT 1 FROM acc_profile ap
        JOIN mart_investor_funnel f ON f.profile_hub_id = ap.profile_id
        LEFT JOIN obj_people p ON p.record_id = f.person_id
        WHERE ap.account_id = i.account::text AND ${sql.join(c, sql` AND `)})${op}`
    : op;
};

export type Steps = { leads: number; r0: number; r1: number; hub: number; kyc: number; clients: number; repeaters: number };
export type Collecte = { collected: number; nbSubscriptions: number; nbAccounts: number; nbInvestors: number };

export type GlobalStats = {
  funnel: Steps;
  /** Mêmes étapes, leads des plateformes payantes seulement (arrivés après le premier jour de dépense). */
  paid: Steps;
  /** Étapes atteintes mais sans date : hors période, comptées seulement « depuis le début ». */
  undated: { hub: number; clients: number; repeaters: number };
  spend: number;
  collecte: Collecte;
  operations: { ended: number; open: number };
};

export async function getGlobalStats(f: GlobalFilters): Promise<GlobalStats> {
  const [funnel, collecte, operations, spend] = await Promise.all([getSteps(f), getCollecte(f), getOperations(f), getSpend(f)]);
  return { ...funnel, collecte, operations, spend };
}

const STEP_KEYS = ["leads", "r0", "r1", "hub", "kyc", "clients", "repeaters"] as const;

/**
 * Étapes du funnel sur la période, chacune à sa propre date :
 * lead = création de la fiche ; R0 = date de R0 (ou de R1) ; R1 = date de R1 ; compte Hub = inscription Hub de
 * la personne (cf. hubDay) ; KYC = première complétion ; client = premier paiement (à défaut, premier investissement
 * Hub) ; repeater = premier paiement sur une deuxième opération.
 */
async function getSteps(f: GlobalFilters): Promise<Pick<GlobalStats, "funnel" | "paid" | "undated">> {
  const reached: Record<(typeof STEP_KEYS)[number], [SQL, SQL]> = {
    leads: [sql`TRUE`, sql`lead_d`],
    r0: [sql`has_r0`, sql`r0_d`],
    r1: [sql`has_r1`, sql`r1_d`],
    hub: [sql`has_hub_account`, sql`hub_d`],
    kyc: [sql`has_kyc`, sql`kyc_d`],
    clients: [sql`is_client`, sql`client_d`],
    repeaters: [sql`is_repeater`, sql`repeater_d`],
  };
  const cols = STEP_KEYS.flatMap((k) => {
    const [has, d] = reached[k];
    return [
      sql`COUNT(*) FILTER (WHERE ${has} AND ${inRange(f, d)})::int AS ${sql.raw(k)}`,
      sql`COUNT(*) FILTER (WHERE is_paid AND ${has} AND ${inRange(f, d)})::int AS ${sql.raw(`paid_${k}`)}`,
    ];
  });
  const rows = await db.execute<Record<string, number>>(sql`
    WITH ${ACC_PROFILE},
    inv AS (
      SELECT ap.profile_id, i.operation, MIN(i.payment_date) AS d
      FROM mart_investments i JOIN acc_profile ap ON ap.account_id = i.account::text
      WHERE i.payment_date IS NOT NULL
      GROUP BY 1, 2
    ),
    firsts AS (
      SELECT profile_id, MIN(d) AS client_d, (array_agg(d ORDER BY d))[2] AS repeater_d FROM inv GROUP BY 1
    ),
    first_spend AS (SELECT platform, MIN(date) AS first_day FROM obj_ad_spend_daily GROUP BY 1),
    ev AS (
      SELECT f.created_at::date                                  AS lead_d,
             ${parisDay(sql`LEAST(f.r0_at, f.r1_at)`)}           AS r0_d,
             ${parisDay(sql`f.r1_at`)}                           AS r1_d,
             ${await hubDay()}                                 AS hub_d,
             ${parisDay(sql`f.first_kyc_completed_at`)}          AS kyc_d,
             COALESCE(fi.client_d, ${parisDay(sql`f.first_investment_at`)}) AS client_d,
             fi.repeater_d,
             f.has_r0, f.has_r1, f.has_hub_account, f.has_kyc, f.is_client, f.is_repeater,
             COALESCE(f.created_at >= fs.first_day, FALSE)       AS is_paid
      FROM mart_investor_funnel f
      LEFT JOIN obj_people p ON p.record_id = f.person_id
      LEFT JOIN firsts fi ON fi.profile_id = f.profile_hub_id
      LEFT JOIN first_spend fs ON fs.platform = ${PAID_PLATFORM_OF_LEAD}
      ${HUB_PROFILE_JOIN}
      WHERE lower(f.person_type) = 'investor' ${segmentAnd(f)}
    )
    SELECT ${sql.join(cols, sql`, `)},
           COUNT(*) FILTER (WHERE has_hub_account AND hub_d IS NULL)::int AS undated_hub,
           COUNT(*) FILTER (WHERE is_client AND client_d IS NULL)::int        AS undated_clients,
           COUNT(*) FILTER (WHERE is_repeater AND repeater_d IS NULL)::int    AS undated_repeaters
    FROM ev`);
  const r = rows[0];
  const pick = (prefix: string) =>
    Object.fromEntries(STEP_KEYS.map((k) => [k, Number(r[`${prefix}${k}`] ?? 0)])) as Steps;
  return {
    funnel: pick(""),
    paid: pick("paid_"),
    undated: { hub: Number(r.undated_hub), clients: Number(r.undated_clients), repeaters: Number(r.undated_repeaters) },
  };
}

/**
 * Montant collecté : souscriptions payées sur la période (date de paiement), sans attendre la validation Hub.
 * nbAccounts = comptes Hub distincts ; nbInvestors = profils Hub distincts (une personne peut avoir
 * plusieurs comptes : nom propre, société, compte joint…).
 */
async function getCollecte(f: GlobalFilters): Promise<Collecte> {
  const rows = await db.execute<Collecte>(sql`
    WITH ${ACC_PROFILE},
    paid AS (
      SELECT i.intent_amount, i.account::text AS account_id FROM mart_investments i
      WHERE i.payment_date IS NOT NULL AND ${inRange(f, sql`i.payment_date`)} ${segmentOfInvestment(f)}
    )
    SELECT
      COALESCE((SELECT SUM(intent_amount) FROM paid), 0)::float8                     AS "collected",
      (SELECT COUNT(*) FROM paid)::int                                                AS "nbSubscriptions",
      (SELECT COUNT(DISTINCT account_id) FROM paid)::int                              AS "nbAccounts",
      (SELECT COUNT(DISTINCT ap.profile_id) FROM paid JOIN acc_profile ap USING (account_id))::int AS "nbInvestors"`);
  return rows[0];
}

/**
 * Opérations réalisées : souscriptions fermées (SUBSCRIPTION_ENDED), datées par leur dernière validation
 * (à défaut, leur dernier paiement). En cours : pré-souscription ou souscription ouverte, aujourd'hui.
 * BEFORE_LAUNCH est trop tôt pour compter. Pas de filtre de segment (une opération est collective).
 */
async function getOperations(r: Range): Promise<GlobalStats["operations"]> {
  const rows = await db.execute<GlobalStats["operations"]>(sql`
    WITH last AS (
      SELECT operation::text AS op, COALESCE(MAX(validation_date), MAX(payment_date)) AS d
      FROM mart_investments GROUP BY 1
    )
    SELECT
      COUNT(*) FILTER (WHERE o.hub_status = ${OPERATION_ENDED} AND ${inRange(r, sql`l.d`)})::int AS ended,
      COUNT(*) FILTER (WHERE o.hub_status IN (${sql.join(OPERATIONS_OPEN.map((s) => sql`${s}`), sql`, `)}))::int AS open
    FROM obj_operations o LEFT JOIN last l ON l.op = o.record_id
    WHERE NOT o.is_deleted`);
  return rows[0];
}

/** Dépenses publicitaires de la période (EUR, jour de diffusion). 0 tant que l'agence n'a rien poussé. */
async function getSpend(r: Range): Promise<number> {
  const rows = await db.execute<{ spend: number }>(sql`
    SELECT COALESCE(SUM(spend_eur), 0)::float8 AS spend FROM obj_ad_spend_daily WHERE ${inRange(r, sql`date`)}`);
  return Number(rows[0]?.spend ?? 0);
}

const firstMonth = (r: Range) => r.from?.slice(0, 7);
const lastMonth = (r: Range) => r.to?.slice(0, 7);

/** Montant collecté par mois de paiement (souscriptions payées), sur la période. */
export async function getCollecteMensuelle(f: GlobalFilters): Promise<MonthPoint[]> {
  const rows = await db.execute<MonthPoint>(sql`
    WITH ${ACC_PROFILE}
    SELECT to_char(date_trunc('month', i.payment_date), 'YYYY-MM') AS month,
           SUM(i.intent_amount)::float8                            AS value
    FROM mart_investments i
    WHERE i.payment_date IS NOT NULL AND ${inRange(f, sql`i.payment_date`)} ${segmentOfInvestment(f)}
    GROUP BY 1 ORDER BY 1`);
  return fillMonths([...rows], firstMonth(f), lastMonth(f));
}

export type KycMensuel = { points: MonthPoint[]; dated: number };

/**
 * Nouveaux membres KYC complétés par mois : même population que « Membres KYC complétés » (has_kyc),
 * datée par la première complétion KYC de l'un de leurs comptes non refusés (heure de Paris).
 */
export async function getKycMensuel(f: GlobalFilters): Promise<KycMensuel> {
  const day = parisDay(sql`f.first_kyc_completed_at`);
  const rows = await db.execute<MonthPoint>(sql`
    SELECT to_char(${day}, 'YYYY-MM') AS month, COUNT(*)::int AS value
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    WHERE lower(f.person_type) = 'investor' AND f.has_kyc AND ${inRange(f, day)} ${segmentAnd(f)}
    GROUP BY 1 ORDER BY 1`);
  const points = fillMonths([...rows], firstMonth(f), lastMonth(f));
  return { points, dated: points.reduce((s, p) => s + p.value, 0) };
}
