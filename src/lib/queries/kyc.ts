import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import type { Granularity, Range } from "@/lib/filters";
import { LATE_DAYS, type KycBase, type KycState, type RefusedSegment } from "@/lib/kyc";
import { ACC_PROFILE, lostReasonColumn, lostSql, nextInteractionColumn, parisTs, plannedSql } from "@/lib/queries/dashboards";

/**
 * Requêtes du tableau de bord KYC (/dashboards/kyc). Source : obj_accounts (lecture seule), un compte Hub = un KYC :
 * statut actuel `type_7`, `account_creation_date`, `kyc_first_completion_ts`, `kyc_first_validation_ts`, et quand
 * ils existent (ajoutés hors init-database, présence vérifiée) `kyc_first_refusal_ts` et `kyc_last_completion_ts`.
 * Horodatages déjà à l'heure de Paris (convertis par l'ETL n8n, voir parisTs). Comptes supprimés d'Attio exclus.
 *
 * Rien n'est historisé : l'attente à une date passée est recoupée à partir de ces dates (voir pendingAt).
 */

/** Colonnes datées facultatives d'obj_accounts : leur présence est vérifiée (seule la présence est mise en cache). */
const OPTIONAL = {
  validation: "kyc_first_validation_ts",
  refusal: "kyc_first_refusal_ts",
  recompletion: "kyc_last_completion_ts",
} as const;
type Optional = keyof typeof OPTIONAL;
const present = new Set<Optional>();

export async function kycColumns(): Promise<Record<Optional, boolean>> {
  if (present.size < Object.keys(OPTIONAL).length) {
    const rows = await db.execute<{ column_name: string }>(sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_accounts'
        AND column_name IN (${sql.join(Object.values(OPTIONAL).map((c) => sql`${c}`), sql`, `)})`);
    for (const r of rows) {
      const k = (Object.keys(OPTIONAL) as Optional[]).find((x) => OPTIONAL[x] === r.column_name);
      if (k) present.add(k);
    }
  }
  return { validation: present.has("validation"), refusal: present.has("refusal"), recompletion: present.has("recompletion") };
}

/** Horodatage d'obj_accounts, déjà à l'heure de Paris (timestamp sans fuseau) : lu tel quel. */
const local = parisTs;
const NOW = sql`(now() AT TIME ZONE 'Europe/Paris')`;
const LATE = sql`make_interval(days => ${LATE_DAYS})`;

/**
 * CTE `acc` : un compte, son état (KycState, voir src/lib/kyc.ts) et ses dates à l'heure de Paris.
 *  - completed_at = première complétion ; validated_at = première validation ; refused_at = premier refus ;
 *    recompleted_at = dernière complétion (après un renvoi à l'investisseur) ;
 *  - decided_at = première décision datée (validation ou refus) ;
 *  - wait_from = début de l'attente en cours (dernière complétion si le dossier est revenu) ;
 *  - kyc_day = jour de la première complétion (à défaut de la validation), nul pour un compte jamais complété.
 */
async function accCte(): Promise<SQL> {
  const c = await kycColumns();
  const opt = (k: Optional) => (c[k] ? local(sql`a.${sql.identifier(OPTIONAL[k])}`) : sql`NULL::timestamp`);
  return sql`
    acc AS MATERIALIZED (
      SELECT x.*,
        LEAST(x.validated_at, x.refused_at) AS decided_at,
        CASE WHEN x.recompleted_at > x.completed_at THEN x.recompleted_at ELSE x.completed_at END AS wait_from,
        CASE WHEN x.state <> 'todo' THEN COALESCE(x.completed_at, x.validated_at)::date END AS kyc_day
      FROM (
        SELECT a.record_id::text AS record_id, a.hub_id::text AS hub_id, a.hub_name::text AS name,
          a.type_7::text AS status, a.account_creation_date::date AS opened,
          ${local(sql`a.kyc_first_completion_ts`)} AS completed_at,
          ${opt("validation")} AS validated_at,
          ${opt("refusal")} AS refused_at,
          ${opt("recompletion")} AS recompleted_at,
          CASE a.type_7::text
            WHEN 'COMPLETED' THEN 'pending' WHEN 'VALIDATED' THEN 'validated' WHEN 'REFUSED' THEN 'refused'
            ELSE CASE WHEN a.kyc_first_completion_ts IS NOT NULL THEN 'returned' ELSE 'todo' END
          END AS state
        FROM obj_accounts a
        WHERE NOT a.is_deleted
      ) x
    )`;
}

/**
 * Un KYC attend notre décision à l'instant t (deux tours au plus) :
 *  - 1er tour : complété avant t, et première décision (validation ou refus) après t ; sans décision datée, seulement
 *    s'il est toujours en attente et n'a pas été renvoyé entre-temps (dernière complétion = première) ;
 *  - dernier tour : recomplété après sa première décision (ou après un renvoi non daté), avant t, et validé après t
 *    ou toujours en attente.
 * Sans date de refus ni de dernière complétion, un refusé ne compte jamais et un dossier renvoyé puis recomplété
 * compte depuis sa première complétion : c'est ce que ces deux attributs corrigent.
 */
function pendingAt(t: SQL): { first: SQL; last: SQL } {
  return {
    first: sql`COALESCE(completed_at <= ${t} AND CASE WHEN decided_at IS NOT NULL THEN decided_at > ${t}
                 WHEN recompleted_at > completed_at THEN FALSE ELSE state = 'pending' END, FALSE)`,
    last: sql`COALESCE(recompleted_at > COALESCE(decided_at, completed_at) AND recompleted_at <= ${t}
                AND CASE WHEN validated_at > recompleted_at THEN validated_at > ${t} ELSE state = 'pending' END, FALSE)`,
  };
}

/** Condition « dans la période » (bornes incluses ; sans borne = depuis le début, dates vides comprises). */
function inRange(col: SQL, r: Range): SQL {
  if (r.from && r.to) return sql`${col} BETWEEN ${r.from}::date AND ${r.to}::date`;
  if (r.from) return sql`${col} >= ${r.from}::date`;
  if (r.to) return sql`${col} <= ${r.to}::date`;
  return sql`TRUE`;
}

/** Premier jour où un KYC a été complété (début de « depuis le début » pour les courbes). */
export async function getFirstKycDay(): Promise<string | null> {
  const rows = await db.execute<{ day: string | null }>(sql`
    WITH ${await accCte()}
    SELECT to_char(MIN(kyc_day), 'YYYY-MM-DD') AS day FROM acc`);
  return rows[0]?.day ?? null;
}

export type KycSummary = {
  pendingNow: number; // statut COMPLETED aujourd'hui
  lateNow: number; // dont en attente depuis plus de LATE_DAYS jours
  oldestPending: string | null; // AAAA-MM-JJ
  completed: number; // KYC complétés sur la période (jour de première complétion), selon leur état actuel :
  validated: number;
  refused: number;
  returned: number;
  pending: number;
  opened: number; // comptes ouverts sur la période
  openedValidated: number; // dont KYC validé aujourd'hui (indicateur du classeur)
};

/** État de la pile maintenant, puis les KYC de la période selon leur état actuel. */
export async function getKycSummary(r: Range): Promise<KycSummary> {
  const k = inRange(sql`kyc_day`, r);
  const o = inRange(sql`opened`, r);
  const rows = await db.execute<KycSummary>(sql`
    WITH ${await accCte()}
    SELECT
      COUNT(*) FILTER (WHERE state = 'pending')::int AS "pendingNow",
      COUNT(*) FILTER (WHERE state = 'pending' AND wait_from <= ${NOW} - ${LATE})::int AS "lateNow",
      to_char(MIN(wait_from) FILTER (WHERE state = 'pending'), 'YYYY-MM-DD') AS "oldestPending",
      COUNT(*) FILTER (WHERE state <> 'todo' AND ${k})::int AS completed,
      COUNT(*) FILTER (WHERE state = 'validated' AND ${k})::int AS validated,
      COUNT(*) FILTER (WHERE state = 'refused' AND ${k})::int AS refused,
      COUNT(*) FILTER (WHERE state = 'returned' AND ${k})::int AS returned,
      COUNT(*) FILTER (WHERE state = 'pending' AND ${k})::int AS pending,
      COUNT(*) FILTER (WHERE opened IS NOT NULL AND ${o})::int AS opened,
      COUNT(*) FILTER (WHERE opened IS NOT NULL AND state = 'validated' AND ${o})::int AS "openedValidated"
    FROM acc`);
  return rows[0];
}

export type KycSpeed = {
  month: string; // AAAA-MM, mois de la première complétion
  completed: number; // KYC complétés dans le mois
  judged: number; // dont décision datée, ou toujours en attente depuis plus de LATE_DAYS jours
  fast: number; // dont décision prise en LATE_DAYS jours au plus
  waiting: number; // toujours en attente, jamais décidés
  undated: number; // refusés ou renvoyés sans date de décision : hors calcul
  medianDays: number | null; // délai médian jusqu'à la décision (les KYC encore en attente comptent pour leur attente actuelle)
  decided: number; // décisions datées
  firstTry: number; // dont validés sans refus préalable (date de refus connue seulement)
};

/**
 * Vitesse de traitement par mois de première complétion (les `months` derniers mois, celui en cours compris) : part
 * des KYC décidés (validés ou refusés) en LATE_DAYS jours au plus. Un KYC toujours en attente compte comme pas traité
 * à temps dès qu'il a plus de LATE_DAYS jours ; un refus sans date est hors calcul (ni dans un sens ni dans l'autre).
 */
export async function getKycSpeed(months = 6): Promise<KycSpeed[]> {
  const judged = sql`(a.decided_at IS NOT NULL OR (a.state = 'pending' AND a.completed_at <= ${NOW} - ${LATE}))`;
  const delay = sql`GREATEST(0, EXTRACT(EPOCH FROM COALESCE(a.decided_at, ${NOW}) - a.completed_at) / 86400.0)`;
  const rows = await db.execute<KycSpeed>(sql`
    WITH ${await accCte()},
    m AS (
      SELECT generate_series(date_trunc('month', ${NOW}) - make_interval(months => ${months - 1}), date_trunc('month', ${NOW}), interval '1 month')::date AS month
    )
    SELECT to_char(m.month, 'YYYY-MM') AS month,
      COUNT(a.record_id)::int AS completed,
      COUNT(a.record_id) FILTER (WHERE ${judged})::int AS judged,
      COUNT(a.record_id) FILTER (WHERE a.decided_at IS NOT NULL AND a.decided_at <= a.completed_at + ${LATE})::int AS fast,
      COUNT(a.record_id) FILTER (WHERE a.decided_at IS NULL AND a.state = 'pending')::int AS waiting,
      COUNT(a.record_id) FILTER (WHERE a.decided_at IS NULL AND a.state IN ('refused', 'returned'))::int AS undated,
      (percentile_cont(0.5) WITHIN GROUP (ORDER BY ${delay}) FILTER (WHERE ${judged}))::float8 AS "medianDays",
      COUNT(a.record_id) FILTER (WHERE a.decided_at IS NOT NULL)::int AS decided,
      COUNT(a.record_id) FILTER (WHERE a.state = 'validated' AND a.validated_at IS NOT NULL AND a.refused_at IS NULL)::int AS "firstTry"
    FROM m
    LEFT JOIN acc a ON a.completed_at IS NOT NULL AND date_trunc('month', a.completed_at)::date = m.month
    GROUP BY m.month
    ORDER BY m.month`);
  return [...rows];
}

/** Premier jour où un refus a été daté (avant, « du premier coup » n'a pas de sens). */
export async function getFirstRefusalDay(): Promise<string | null> {
  if (!(await kycColumns()).refusal) return null;
  const rows = await db.execute<{ day: string | null }>(sql`
    WITH ${await accCte()}
    SELECT to_char(MIN(refused_at), 'YYYY-MM-DD') AS day FROM acc`);
  return rows[0]?.day ?? null;
}

export type PendingPoint = { day: string; pending: number; late: number };

/**
 * KYC en attente de notre décision à la fin de chaque jour (aujourd'hui : maintenant), recoupés à partir des dates du
 * compte (pendingAt). Dont en retard : en attente depuis plus de LATE_DAYS jours.
 */
export async function getPendingDaily(from: string, to: string): Promise<PendingPoint[]> {
  const t = sql`m.t`;
  const p = pendingAt(t);
  const lateLimit = sql`(${t} - ${LATE})`;
  const rows = await db.execute<PendingPoint>(sql`
    WITH ${await accCte()}
    SELECT to_char(g.d, 'YYYY-MM-DD') AS day, x.pending, x.late
    FROM generate_series(${from}::timestamp, ${to}::timestamp, interval '1 day') AS g(d)
    CROSS JOIN LATERAL (
      SELECT CASE WHEN g.d::date >= ${NOW}::date THEN ${NOW} ELSE g.d + interval '1 day' END AS t
    ) m
    CROSS JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE ${p.first} OR ${p.last})::int AS pending,
             COUNT(*) FILTER (WHERE (${p.last} AND recompleted_at <= ${lateLimit})
                               OR (NOT ${p.last} AND ${p.first} AND completed_at <= ${lateLimit}))::int AS late
      FROM acc
      WHERE completed_at <= ${t}
    ) x
    ORDER BY g.d`);
  return [...rows];
}

export type SharePoint = { day: string; validated: number; completed: number; opened: number; openedValidated: number };

/**
 * Cumul à la fin de chaque jour (ou de chaque semaine au-delà de 120 jours ; aujourd'hui : maintenant) : KYC validés,
 * KYC complétés, comptes ouverts. % validés = validés / complétés ; le classeur rapportait aux comptes ouverts.
 */
export async function getValidatedShare(from: string, to: string): Promise<SharePoint[]> {
  const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  const step = span > 120 ? "7 days" : "1 day";
  const rows = await db.execute<SharePoint>(sql`
    WITH ${await accCte()}
    SELECT to_char(g.d, 'YYYY-MM-DD') AS day, x.*
    FROM generate_series(${to}::timestamp, ${from}::timestamp, -${step}::interval) AS g(d)
    CROSS JOIN LATERAL (
      SELECT CASE WHEN g.d::date >= ${NOW}::date THEN ${NOW} ELSE g.d + interval '1 day' END AS t
    ) m
    CROSS JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE validated_at < m.t)::int AS validated,
             COUNT(*) FILTER (WHERE state <> 'todo' AND COALESCE(completed_at, validated_at) < m.t)::int AS completed,
             COUNT(*) FILTER (WHERE opened < m.t)::int AS opened,
             COUNT(*) FILTER (WHERE opened < m.t AND validated_at < m.t)::int AS "openedValidated"
      FROM acc
    ) x
    ORDER BY g.d`);
  return [...rows];
}

export type KycCohort = { cohort: string } & Record<KycState, number>;

/**
 * KYC par cohorte (semaine du lundi ou mois) de complétion du KYC, ou d'ouverture du compte (comptes jamais complétés
 * compris), selon leur état actuel. Cohortes qui commencent dans la période (la première peut déborder avant).
 */
export async function getKycCohorts(base: KycBase, gran: Granularity, r: Range): Promise<KycCohort[]> {
  const day = base === "kyc" ? sql`kyc_day` : sql`opened`;
  const unit = gran === "week" ? "week" : "month";
  const conds: SQL[] = [sql`${day} IS NOT NULL`];
  if (r.from) conds.push(sql`${day} >= date_trunc(${unit}, ${r.from}::date)::date`);
  if (r.to) conds.push(sql`${day} <= ${r.to}::date`);
  const rows = await db.execute<KycCohort>(sql`
    WITH ${await accCte()}
    SELECT to_char(date_trunc(${unit}, ${day})::date, 'YYYY-MM-DD') AS cohort,
      COUNT(*) FILTER (WHERE state = 'validated')::int AS validated,
      COUNT(*) FILTER (WHERE state = 'refused')::int AS refused,
      COUNT(*) FILTER (WHERE state = 'returned')::int AS returned,
      COUNT(*) FILTER (WHERE state = 'todo')::int AS todo,
      COUNT(*) FILTER (WHERE state = 'pending')::int AS pending
    FROM acc
    WHERE ${sql.join(conds, sql` AND `)}
    GROUP BY 1
    ORDER BY 1`);
  return [...rows];
}

/* ───────────────────────── Refusés : à relancer ou pas ───────────────────────── */

/**
 * Segment d'un compte refusé (voir REFUSED_SEGMENTS dans src/lib/kyc.ts), sur l'alias acc, après ACC_PROFILE :
 * autre compte validé de la même personne (même profil Hub), Lost Reason du profil, prochaine interaction prévue
 * sur la fiche People (aujourd'hui ou plus tard), sinon à relancer. Plus la Lost Reason et la prochaine interaction
 * pour l'affichage.
 */
async function refusedSql(): Promise<{ segment: SQL; lostReason: SQL; nextInteraction: SQL }> {
  const [L, P, lostCol, nextCol] = await Promise.all([lostSql(), plannedSql(), lostReasonColumn(), nextInteractionColumn()]);
  const elsewhere = sql`EXISTS (
    SELECT 1 FROM acc_profile ap
    JOIN acc_profile ap2 ON ap2.profile_id = ap.profile_id AND ap2.account_id <> ap.account_id
    JOIN obj_accounts a2 ON a2.record_id::text = ap2.account_id AND NOT a2.is_deleted AND a2.type_7::text = 'VALIDATED'
    WHERE ap.account_id = acc.record_id)`;
  const lost = sql`EXISTS (
    SELECT 1 FROM acc_profile ap JOIN obj_profile_hub pvs ON pvs.record_id = ap.profile_id
    WHERE ap.account_id = acc.record_id AND ${L})`;
  const planned = sql`EXISTS (
    SELECT 1 FROM acc_profile ap JOIN obj_people p ON p.profile_hub::text = ap.profile_id AND NOT p.is_deleted
    WHERE ap.account_id = acc.record_id AND COALESCE(${P}, false))`;
  return {
    segment: sql`CASE WHEN ${elsewhere} THEN 'elsewhere' WHEN ${lost} THEN 'lost' WHEN ${planned} THEN 'planned' ELSE 'chase' END`,
    lostReason: lostCol
      ? sql`(SELECT string_agg(DISTINCT btrim(pvs.${sql.identifier(lostCol)}::text, '{}[]" '), ', ')
             FROM acc_profile ap JOIN obj_profile_hub pvs ON pvs.record_id = ap.profile_id
             WHERE ap.account_id = acc.record_id AND ${L})`
      : sql`NULL::text`,
    nextInteraction: nextCol
      ? sql`(SELECT MIN(left(p.${sql.identifier(nextCol)}::text, 10))
             FROM acc_profile ap JOIN obj_people p ON p.profile_hub::text = ap.profile_id AND NOT p.is_deleted
             WHERE ap.account_id = acc.record_id AND COALESCE(${P}, false))`
      : sql`NULL::text`,
  };
}

export type RefusedBreakdown = Record<RefusedSegment, number> & { total: number; hasLost: boolean; hasPlanned: boolean };

/** KYC refusés de la période (même périmètre que le bandeau : première complétion dans la période), par segment. */
export async function getRefusedBreakdown(r: Range): Promise<RefusedBreakdown> {
  const { segment } = await refusedSql();
  const rows = await db.execute<Omit<RefusedBreakdown, "hasLost" | "hasPlanned">>(sql`
    WITH ${ACC_PROFILE}, ${await accCte()},
    s AS (SELECT ${segment} AS seg FROM acc WHERE acc.state = 'refused' AND ${inRange(sql`acc.kyc_day`, r)})
    SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE seg = 'elsewhere')::int AS elsewhere,
      COUNT(*) FILTER (WHERE seg = 'lost')::int AS lost,
      COUNT(*) FILTER (WHERE seg = 'planned')::int AS planned,
      COUNT(*) FILTER (WHERE seg = 'chase')::int AS chase
    FROM s`);
  const [lostCol, nextCol] = await Promise.all([lostReasonColumn(), nextInteractionColumn()]);
  return { ...rows[0], hasLost: !!lostCol, hasPlanned: !!nextCol };
}

export type KycAccount = {
  id: string;
  hubId: string | null;
  name: string | null;
  state: KycState;
  status: string | null;
  opened: string | null;
  completedAt: string | null; // AAAA-MM-JJTHH:MI, heure de Paris
  waitFrom: string | null; // début de l'attente en cours (dernière complétion si le dossier est revenu)
  validatedAt: string | null;
  refusedAt: string | null;
  personId: string | null; // fiche People (via le profil Hub ; Investor d'abord, puis la plus ancienne)
  segment: RefusedSegment | null; // refusés seulement : à relancer ou pas (voir REFUSED_SEGMENTS)
  lostReason: string | null; // refusés seulement
  nextInteraction: string | null; // refusés seulement, AAAA-MM-JJ, aujourd'hui ou plus tard
  total: number;
};

export const ACCOUNTS_LIMIT = 300;

/**
 * Comptes dans les états choisis. En attente : tous, de l'attente la plus ancienne à la plus récente (le travail à
 * faire). Autres états : KYC complétés dans la période (comptes ouverts dans la période pour « pas encore complétés »),
 * les plus récents d'abord.
 */
export async function getKycAccounts(states: KycState[], r: Range): Promise<KycAccount[]> {
  if (states.length === 0) return [];
  const list = sql.join(states.map((s) => sql`${s}`), sql`, `);
  const ts = (col: SQL) => sql`to_char(${col}, 'YYYY-MM-DD"T"HH24:MI')`;
  const ref = await refusedSql();
  const onlyRefused = (x: SQL) => sql`CASE WHEN acc.state = 'refused' THEN ${x} END`;
  const rows = await db.execute<KycAccount>(sql`
    WITH ${ACC_PROFILE}, ${await accCte()}
    SELECT acc.record_id AS id, acc.hub_id AS "hubId", acc.name, acc.state, acc.status,
      to_char(acc.opened, 'YYYY-MM-DD') AS opened,
      ${ts(sql`acc.completed_at`)} AS "completedAt",
      ${ts(sql`acc.wait_from`)} AS "waitFrom",
      ${ts(sql`acc.validated_at`)} AS "validatedAt",
      ${ts(sql`acc.refused_at`)} AS "refusedAt",
      pe.person_id AS "personId",
      ${onlyRefused(ref.segment)} AS segment,
      ${onlyRefused(ref.lostReason)} AS "lostReason",
      ${onlyRefused(ref.nextInteraction)} AS "nextInteraction",
      COUNT(*) OVER ()::int AS total
    FROM acc
    LEFT JOIN LATERAL (
      SELECT p.record_id::text AS person_id
      FROM acc_profile ap JOIN obj_people p ON p.profile_hub::text = ap.profile_id AND NOT p.is_deleted
      WHERE ap.account_id = acc.record_id
      ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at
      LIMIT 1
    ) pe ON true
    WHERE acc.state IN (${list})
      AND (acc.state = 'pending'
        OR (acc.state = 'todo' AND acc.opened IS NOT NULL AND ${inRange(sql`acc.opened`, r)})
        OR (acc.state NOT IN ('pending', 'todo') AND ${inRange(sql`acc.kyc_day`, r)}))
    ORDER BY acc.state = 'pending' DESC,
      CASE WHEN acc.state = 'pending' THEN acc.wait_from END ASC NULLS LAST,
      COALESCE(acc.validated_at, acc.refused_at, acc.completed_at, acc.opened::timestamp) DESC NULLS LAST
    LIMIT ${ACCOUNTS_LIMIT}`);
  return [...rows];
}

/* ───────────────────────── Hors agrément ───────────────────────── */

/**
 * Case « Hors agrément » d'un compte (domiciliation hors des pays agréés) : propriété Hub `hors_agrement`, remontée
 * dans Attio (attribut checkbox `hors_agrement` des accounts) par la synchro Hub → Attio, puis dans
 * obj_accounts.hors_agrement par l'ETL n8n. Colonne créée hors init-database : présence vérifiée (mise en cache
 * seulement quand elle existe).
 */
let horsAgrementPresent = false;
export async function horsAgrementColumn(): Promise<boolean> {
  if (!horsAgrementPresent) {
    const rows = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_accounts' AND column_name = 'hors_agrement'`);
    horsAgrementPresent = (rows[0]?.n ?? 0) > 0;
  }
  return horsAgrementPresent;
}

/** Une souscription d'un compte hors agrément : payée (« a investi ») ou ouverte sur une opération en cours. */
export type OutOfScopeSubscription = {
  operation: string;
  amount: number;
  /** Payée : date du paiement. Ouverte : étape atteinte (pré-souscrit, signé, paiement émis). */
  date: string | null;
  stage: "paye" | "emis" | "signe" | "pre";
  validated: boolean;
};

export type OutOfScopeAccount = {
  id: string;
  hubId: string | null;
  name: string | null;
  state: KycState;
  status: string | null;
  opened: string | null;
  completedAt: string | null;
  decidedAt: string | null; // AAAA-MM-JJ, validation ou refus
  personId: string | null;
  paid: OutOfScopeSubscription[];
  open: OutOfScopeSubscription[];
};

/**
 * Comptes cochés « Hors agrément », avec leur état KYC (même lecture que le suivi), les souscriptions payées du compte
 * (= il a déjà investi, même règle que « Collecté » : date de paiement renseignée) et ses souscriptions non payées
 * sur une opération en cours (PRE_SUBSCRIPTION_OPENED ou SUBSCRIPTION_OPEN) ; une souscription non payée sur une
 * opération terminée est ignorée. Souscriptions supprimées exclues (mart_investments).
 * Ordre : souscription ouverte d'abord (à traiter), puis KYC en attente, puis le reste par nom.
 */
export async function getOutOfScopeAccounts(): Promise<OutOfScopeAccount[]> {
  if (!(await horsAgrementColumn())) return [];
  const rows = await db.execute<OutOfScopeAccount>(sql`
    WITH ${ACC_PROFILE}, ${await accCte()},
    hors AS (
      SELECT acc.* FROM acc JOIN obj_accounts a ON a.record_id::text = acc.record_id
      WHERE COALESCE(a.hors_agrement::text, '') IN ('true', 't', '1')
    ),
    subs AS (
      SELECT i.account::text AS account_id, COALESCE(o.deal_name, 'Opération sans nom') AS operation,
        COALESCE(i.intent_amount, 0)::float8 AS amount,
        CASE WHEN i.payment_date IS NOT NULL THEN 'paye' WHEN i.paiement_emis IS NOT NULL THEN 'emis'
             WHEN i.signature_date IS NOT NULL THEN 'signe' ELSE 'pre' END AS stage,
        to_char(COALESCE(i.payment_date::date, i.paiement_emis::date, i.signature_date::date, i.intent_date::date, i.created_at::date), 'YYYY-MM-DD') AS date,
        i.validation_date IS NOT NULL AS validated,
        o.hub_status AS op_status
      FROM mart_investments i
      JOIN hors h ON h.record_id = i.account::text
      LEFT JOIN obj_operations o ON o.record_id = i.operation::text
    )
    SELECT h.record_id AS id, h.hub_id AS "hubId", h.name, h.state, h.status,
      to_char(h.opened, 'YYYY-MM-DD') AS opened,
      to_char(h.completed_at, 'YYYY-MM-DD') AS "completedAt",
      to_char(h.decided_at, 'YYYY-MM-DD') AS "decidedAt",
      pe.person_id AS "personId",
      COALESCE((SELECT json_agg(json_build_object('operation', s.operation, 'amount', s.amount, 'date', s.date,
                  'stage', s.stage, 'validated', s.validated) ORDER BY s.date DESC NULLS LAST)
                FROM subs s WHERE s.account_id = h.record_id AND s.stage = 'paye'), '[]'::json) AS paid,
      COALESCE((SELECT json_agg(json_build_object('operation', s.operation, 'amount', s.amount, 'date', s.date,
                  'stage', s.stage, 'validated', s.validated) ORDER BY s.date DESC NULLS LAST)
                FROM subs s WHERE s.account_id = h.record_id AND s.stage <> 'paye'
                  AND s.op_status IN ('PRE_SUBSCRIPTION_OPENED', 'SUBSCRIPTION_OPEN')), '[]'::json) AS open
    FROM hors h
    LEFT JOIN LATERAL (
      SELECT p.record_id::text AS person_id
      FROM acc_profile ap JOIN obj_people p ON p.profile_hub::text = ap.profile_id AND NOT p.is_deleted
      WHERE ap.account_id = h.record_id
      ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at
      LIMIT 1
    ) pe ON true
    ORDER BY EXISTS (SELECT 1 FROM subs s WHERE s.account_id = h.record_id AND s.stage <> 'paye'
                       AND s.op_status IN ('PRE_SUBSCRIPTION_OPENED', 'SUBSCRIPTION_OPEN')) DESC,
      h.state = 'pending' DESC, lower(h.name) NULLS LAST`);
  return [...rows];
}
