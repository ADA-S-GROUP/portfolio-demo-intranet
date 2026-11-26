import "server-only";
import { asc, eq } from "drizzle-orm";
import { sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { MILESTONES, PAYMENT_DELAY_DAYS, isTaskAudience, type MilestoneKey, type Task } from "@/lib/levees";

/**
 * Requêtes du tableau de bord « Levées » et de la rubrique Opérations.
 * Sources : mart_investments (une ligne par souscription non supprimée, rafraîchie par l'ETL n8n toutes les heures à 45, juste après l'écriture des souscriptions),
 * obj_operations (statut Hub, cible) ; tables de l'app operation_plans et levee_entries (saisies dans l'intranet).
 */

const TODAY = sql`(now() AT TIME ZONE 'Europe/Paris')::date`;

/**
 * Souscriptions suivies par un conseiller : celui saisi sur la souscription (advisor_1), à défaut celui de la
 * fiche People de l'investisseur (compte → profil Hub → People). Pour les requêtes FROM mart_investments sans alias.
 */
const expertFilter = (expert: string | null): SQL =>
  expert
    ? sql`AND ${expert}::uuid = COALESCE(mart_investments.advisor_1, (
        SELECT f.advisor_id FROM obj_profile_hub pv JOIN mart_investor_funnel f ON f.profile_hub_id = pv.record_id
        WHERE mart_investments.account = ANY (pv.hub_accounts_many)
        ORDER BY lower(f.person_type) = 'investor' DESC LIMIT 1))`
    : sql``;

export type OperationOption = { id: string; name: string; status: string | null; target: number; firstActivity: string | null };

/** Rang d'affichage : ouvertes d'abord, puis à venir, puis terminées (les plus récentes en premier). */
const STATUS_RANK = sql`CASE o.hub_status WHEN 'SUBSCRIPTION_OPEN' THEN 0 WHEN 'PRE_SUBSCRIPTION_OPENED' THEN 1
  WHEN 'BEFORE_LAUNCH' THEN 2 ELSE 3 END`;

export async function getOperationOptions(): Promise<OperationOption[]> {
  const rows = await db.execute<OperationOption>(sql`
    SELECT o.record_id AS id, o.deal_name AS name, o.hub_status AS status,
           COALESCE(o.target_amount, 0)::float8 AS target,
           to_char(MIN(COALESCE(i.intent_date, i.created_at::date)), 'YYYY-MM-DD') AS "firstActivity"
    FROM obj_operations o
    LEFT JOIN mart_investments i ON i.operation::text = o.record_id
    WHERE NOT o.is_deleted
    GROUP BY o.record_id, o.deal_name, o.hub_status, o.target_amount
    ORDER BY ${STATUS_RANK}, MIN(COALESCE(i.intent_date, i.created_at::date)) DESC NULLS LAST, o.deal_name`);
  return [...rows];
}

/** Étape atteinte par une souscription (exclusive, de la plus avancée à la moins avancée). */
export type Stage = "valide" | "paye" | "emis" | "signe" | "pre";

export type StageRow = { stage: Stage; subscriptions: number; accounts: number; amount: number };

export type LeveeSummary = {
  stages: StageRow[];
  preAccounts: number;
  preAmount: number;
  preMedian: number;
  signedAccounts: number;
  signedSubscriptions: number;
  signedAmount: number;
  signedMedian: number;
  lastUpdate: string | null;
};

export async function getLeveeSummary(op: string, expert: string | null = null): Promise<LeveeSummary> {
  const [stages, totals] = await Promise.all([
    db.execute<StageRow>(sql`
      SELECT CASE WHEN validation_date IS NOT NULL THEN 'valide'
                  WHEN payment_date IS NOT NULL THEN 'paye'
                  WHEN paiement_emis IS NOT NULL THEN 'emis'
                  WHEN signature_date IS NOT NULL THEN 'signe'
                  ELSE 'pre' END              AS stage,
             COUNT(*)::int                    AS subscriptions,
             COUNT(DISTINCT account)::int     AS accounts,
             COALESCE(SUM(intent_amount), 0)::float8 AS amount
      FROM mart_investments WHERE operation = ${op}::uuid ${expertFilter(expert)}
      GROUP BY 1`),
    db.execute<Omit<LeveeSummary, "stages">>(sql`
      SELECT COUNT(DISTINCT account) FILTER (WHERE signature_date IS NULL)::int                AS "preAccounts",
             COALESCE(SUM(intent_amount) FILTER (WHERE signature_date IS NULL), 0)::float8     AS "preAmount",
             COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY intent_amount) FILTER (WHERE signature_date IS NULL), 0)::float8 AS "preMedian",
             COUNT(DISTINCT account) FILTER (WHERE signature_date IS NOT NULL)::int            AS "signedAccounts",
             COUNT(*) FILTER (WHERE signature_date IS NOT NULL)::int                           AS "signedSubscriptions",
             COALESCE(SUM(intent_amount) FILTER (WHERE signature_date IS NOT NULL), 0)::float8 AS "signedAmount",
             COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY intent_amount) FILTER (WHERE signature_date IS NOT NULL), 0)::float8 AS "signedMedian",
             to_char(MAX(last_update) AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris', 'DD/MM à HH24:MI') AS "lastUpdate"
      FROM mart_investments WHERE operation = ${op}::uuid ${expertFilter(expert)}`),
  ]);
  return { stages: [...stages], ...totals[0] };
}

/**
 * Liens d'une souscription : fiche People Attio (compte → profil Hub → People, la fiche Investor d'abord, puis la
 * plus ancienne), fiche compte Attio, souscription Attio et compte Hub (back-office). Pour les requêtes FROM
 * mart_investments sans alias.
 */
const PERSON_ID = sql`(SELECT p.record_id::text FROM obj_profile_hub pv
  JOIN obj_people p ON p.profile_hub::text = pv.record_id::text AND NOT p.is_deleted
  WHERE NOT pv.is_deleted AND mart_investments.account::text = ANY (pv.hub_accounts_many::text[])
  ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at LIMIT 1)`;

/** Compte Hub (obj_accounts.hub_id) d'une souscription, pour le lien vers le back-office. */
const ACCOUNT_HUB_ID = sql`(SELECT a.hub_id::text FROM obj_accounts a WHERE a.record_id::text = mart_investments.account::text LIMIT 1)`;

export type RecordIds = {
  personId: string | null; // fiche People Attio (à privilégier)
  accountId: string | null; // fiche compte Attio
  investmentId: string | null; // souscription Attio
  hubId: string | null; // compte Hub (back-office)
};

const RECORD_IDS = sql`${PERSON_ID} AS "personId", mart_investments.account::text AS "accountId",
  mart_investments.record_id::text AS "investmentId", ${ACCOUNT_HUB_ID} AS "hubId"`;

export type GapRow = RecordIds & {
  name: string;
  amount: number;
  signedAt: string;
  emittedAt: string | null;
  /** Jours depuis la signature. */
  days: number;
  /** Signée il y a plus de PAYMENT_DELAY_DAYS jours sans paiement émis. */
  late: boolean;
};

export type PaymentGap = { notEmitted: GapRow[]; emitted: GapRow[] };

/**
 * Écart entre signé et payé. `notEmitted` = signés, paiement non émis (statut PendingPayment, paiement émis vide,
 * même filtre que la vue Attio), `late` au-delà de 72 h. `emitted` = paiement déclaré émis, pas encore reçu (date de
 * paiement vide). Signature la plus ancienne d'abord : les retardataires sont en tête.
 */
export async function getPaymentGap(op: string, expert: string | null = null): Promise<PaymentGap> {
  const rows = await db.execute<GapRow & { kind: "non_emis" | "emis" }>(sql`
    SELECT CASE WHEN paiement_emis IS NULL THEN 'non_emis' ELSE 'emis' END AS kind,
           COALESCE(account_hub_name, 'Compte sans nom') AS name,
           COALESCE(intent_amount, 0)::float8 AS amount,
           to_char(signature_date, 'YYYY-MM-DD') AS "signedAt",
           to_char(paiement_emis::date, 'YYYY-MM-DD') AS "emittedAt",
           (${TODAY} - signature_date::date)::int AS days,
           (signature_date::date < ${TODAY} - ${PAYMENT_DELAY_DAYS}::int) AS late,
           ${RECORD_IDS}
    FROM mart_investments
    WHERE operation = ${op}::uuid ${expertFilter(expert)} AND signature_date IS NOT NULL AND payment_date IS NULL
      AND (paiement_emis IS NOT NULL OR status = 'PendingPayment')
    ORDER BY signature_date, 2`);
  const all = [...rows];
  return { notEmitted: all.filter((r) => r.kind === "non_emis"), emitted: all.filter((r) => r.kind === "emis") };
}

export type KycSigner = RecordIds & {
  name: string;
  kyc: string;
  amount: number;
  signedAt: string;
  paid: boolean;
};
export type KycBreakdown = { status: string; accounts: number };

/** Statut KYC (obj_accounts.type_7) des comptes ayant signé, et liste de ceux qui ne sont pas VALIDATED. */
export async function getSignersKyc(op: string, expert: string | null = null): Promise<{ breakdown: KycBreakdown[]; pending: KycSigner[] }> {
  const [breakdown, pending] = await Promise.all([
    db.execute<KycBreakdown>(sql`
      SELECT COALESCE(account_type_7, 'INCONNU') AS status, COUNT(DISTINCT account)::int AS accounts
      FROM mart_investments WHERE operation = ${op}::uuid ${expertFilter(expert)} AND signature_date IS NOT NULL
      GROUP BY 1 ORDER BY 2 DESC`),
    db.execute<KycSigner>(sql`
      SELECT COALESCE(account_hub_name, 'Compte sans nom') AS name, COALESCE(account_type_7, 'INCONNU') AS kyc,
             COALESCE(intent_amount, 0)::float8 AS amount, to_char(signature_date, 'YYYY-MM-DD') AS "signedAt",
             (payment_date IS NOT NULL) AS paid, ${RECORD_IDS}
      FROM mart_investments
      WHERE operation = ${op}::uuid ${expertFilter(expert)} AND signature_date IS NOT NULL AND COALESCE(account_type_7, '') <> 'VALIDATED'
      ORDER BY CASE account_type_7 WHEN 'REFUSED' THEN 0 ELSE 1 END, signature_date`),
  ]);
  return { breakdown: [...breakdown], pending: [...pending] };
}

/** Une autre opération sur laquelle le compte avait déjà signé, avant cette souscription. */
export type PriorOperation = { operation: string; date: string; paid: boolean };

export type OutOfScopeSubscriber = RecordIds & {
  name: string;
  kyc: string;
  amount: number;
  stage: Stage; // étape atteinte sur l'opération affichée
  date: string; // signature, à défaut intention
  /** Opérations signées par le même compte avant celle-ci : vide = c'est sa première opération. */
  prior: PriorOperation[];
};

/**
 * Souscriptions de l'opération dont le compte est coché « Hors agrément » (obj_accounts.hors_agrement, propriété
 * Hub remontée via Attio ; colonne vérifiée par `horsAgrementColumn`). Toutes étapes, souscriptions supprimées
 * exclues. Sur une opération publique, un compte hors agrément n'a droit qu'à sa première opération : `prior` liste
 * les autres opérations que le compte avait déjà signées avant celle-ci (à l'échelle du compte Hub).
 * Ordre : déjà investis ailleurs d'abord (à traiter), puis par étape et par nom.
 */
export async function getOutOfScopeSubscribers(op: string, expert: string | null = null): Promise<OutOfScopeSubscriber[]> {
  const day = sql`COALESCE(mart_investments.signature_date, mart_investments.intent_date, mart_investments.created_at::date)`;
  const rows = await db.execute<OutOfScopeSubscriber>(sql`
    SELECT ${PERSON_ID} AS "personId", mart_investments.account::text AS "accountId",
      mart_investments.record_id::text AS "investmentId", a.hub_id::text AS "hubId",
      COALESCE(mart_investments.account_hub_name, 'Compte sans nom') AS name,
      COALESCE(mart_investments.account_type_7, 'INCONNU') AS kyc,
      COALESCE(mart_investments.intent_amount, 0)::float8 AS amount,
      CASE WHEN mart_investments.validation_date IS NOT NULL THEN 'valide'
           WHEN mart_investments.payment_date IS NOT NULL THEN 'paye'
           WHEN mart_investments.paiement_emis IS NOT NULL THEN 'emis'
           WHEN mart_investments.signature_date IS NOT NULL THEN 'signe'
           ELSE 'pre' END AS stage,
      to_char(${day}, 'YYYY-MM-DD') AS date,
      COALESCE((
        SELECT json_agg(json_build_object('operation', COALESCE(o.deal_name, 'Opération sans nom'),
                 'date', to_char(j.signature_date, 'YYYY-MM-DD'), 'paid', j.payment_date IS NOT NULL) ORDER BY j.signature_date)
        FROM mart_investments j LEFT JOIN obj_operations o ON o.record_id = j.operation::text
        WHERE j.account = mart_investments.account AND j.operation <> mart_investments.operation
          AND j.signature_date IS NOT NULL AND j.signature_date < ${day}
      ), '[]'::json) AS prior
    FROM mart_investments
    JOIN obj_accounts a ON a.record_id::text = mart_investments.account::text
    WHERE mart_investments.operation = ${op}::uuid ${expertFilter(expert)}
      AND COALESCE(a.hors_agrement::text, '') IN ('true', 't', '1')
    ORDER BY ${day}, name`);
  // Déjà investis ailleurs d'abord (tri stable : l'ordre par date est gardé dans chaque groupe)
  return [...rows].sort((x, y) => Number(y.prior.length > 0) - Number(x.prior.length > 0));
}

export type DailyPoint = { day: string; engaged: number; signed: number; paid: number };

/** Montants par jour (pré-souscrits à la date d'intention, signés, payés) : base de la courbe cumulée. */
export async function getLeveeDaily(op: string, expert: string | null = null): Promise<DailyPoint[]> {
  const rows = await db.execute<DailyPoint>(sql`
    WITH ev AS (
      SELECT COALESCE(intent_date, created_at::date) AS day, intent_amount AS engaged, 0 AS signed, 0 AS paid
        FROM mart_investments WHERE operation = ${op}::uuid ${expertFilter(expert)}
      UNION ALL
      SELECT signature_date, 0, intent_amount, 0 FROM mart_investments WHERE operation = ${op}::uuid ${expertFilter(expert)} AND signature_date IS NOT NULL
      UNION ALL
      SELECT payment_date, 0, 0, intent_amount FROM mart_investments WHERE operation = ${op}::uuid ${expertFilter(expert)} AND payment_date IS NOT NULL
    )
    SELECT to_char(day, 'YYYY-MM-DD') AS day, SUM(engaged)::float8 AS engaged, SUM(signed)::float8 AS signed, SUM(paid)::float8 AS paid
    FROM ev WHERE day IS NOT NULL GROUP BY day ORDER BY day`);
  return [...rows];
}

/* ───────────────────────── Saisies de l'intranet ───────────────────────── */

export type OperationPlan = typeof schema.operationPlans.$inferSelect;

export async function getOperationPlan(op: string): Promise<OperationPlan | null> {
  const rows = await db.select().from(schema.operationPlans).where(eq(schema.operationPlans.operationId, op)).limit(1);
  return rows[0] ?? null;
}

export type LeveeEntry = typeof schema.leveeEntries.$inferSelect;

export async function getLeveeEntries(op: string): Promise<LeveeEntry[]> {
  return db
    .select()
    .from(schema.leveeEntries)
    .where(eq(schema.leveeEntries.operationId, op))
    .orderBy(asc(schema.leveeEntries.createdAt));
}

/* ───────────────────────── Rubrique Opérations ───────────────────────── */

export type Observed = Partial<Record<MilestoneKey, string>>;

export type OperationTimeline = OperationOption & {
  plan: OperationPlan | null;
  observed: Observed;
  /** Dernière activité constatée (paiement, signature ou validation), pour borner la barre. */
  lastActivity: string | null;
};

type TimelineRow = OperationOption & {
  firstIntent: string | null;
  firstSignature: string | null;
  allocSigned: string | null;
  allocPaid: string | null;
  lastValidation: string | null;
  lastActivity: string | null;
};

/**
 * Toutes les opérations avec leurs jalons constatés dans les souscriptions (allocation atteinte = premier jour
 * où le cumul signé / payé dépasse la cible ; validation = dernière validation d'une opération terminée) et leur planning saisi.
 */
export async function getOperationTimelines(): Promise<OperationTimeline[]> {
  const [rows, plans] = await Promise.all([
    db.execute<TimelineRow>(sql`
      WITH inv AS (
        SELECT i.operation::text AS op, i.intent_amount, COALESCE(i.intent_date, i.created_at::date) AS intent_day,
               i.signature_date, i.payment_date, i.validation_date
        FROM mart_investments i
      ),
      sig AS (
        SELECT op, signature_date AS day, SUM(intent_amount) OVER (PARTITION BY op ORDER BY signature_date) AS cum
        FROM inv WHERE signature_date IS NOT NULL
      ),
      pay AS (
        SELECT op, payment_date AS day, SUM(intent_amount) OVER (PARTITION BY op ORDER BY payment_date) AS cum
        FROM inv WHERE payment_date IS NOT NULL
      ),
      agg AS (
        SELECT op, MIN(intent_day) AS first_intent, MIN(signature_date) AS first_sig, MAX(validation_date) AS last_valid,
               GREATEST(MAX(signature_date), MAX(payment_date), MAX(validation_date), MAX(intent_day)) AS last_activity
        FROM inv GROUP BY op
      )
      SELECT o.record_id AS id, o.deal_name AS name, o.hub_status AS status, COALESCE(o.target_amount, 0)::float8 AS target,
             to_char(a.first_intent, 'YYYY-MM-DD')   AS "firstActivity",
             to_char(a.first_intent, 'YYYY-MM-DD')   AS "firstIntent",
             to_char(a.first_sig, 'YYYY-MM-DD')      AS "firstSignature",
             to_char((SELECT MIN(day) FROM sig WHERE sig.op = o.record_id AND o.target_amount > 0 AND cum >= o.target_amount), 'YYYY-MM-DD') AS "allocSigned",
             to_char((SELECT MIN(day) FROM pay WHERE pay.op = o.record_id AND o.target_amount > 0 AND cum >= o.target_amount), 'YYYY-MM-DD') AS "allocPaid",
             to_char(a.last_valid, 'YYYY-MM-DD')     AS "lastValidation",
             to_char(a.last_activity, 'YYYY-MM-DD')  AS "lastActivity"
      FROM obj_operations o LEFT JOIN agg a ON a.op = o.record_id
      WHERE NOT o.is_deleted
      ORDER BY ${STATUS_RANK}, a.first_intent DESC NULLS LAST, o.deal_name`),
    db.select().from(schema.operationPlans),
  ]);
  const planById = new Map(plans.map((p) => [p.operationId, p]));
  return rows.map((r) => {
    const observed: Observed = {};
    if (r.firstIntent) observed.presubOpenAt = r.firstIntent;
    if (r.firstSignature) observed.subOpenAt = r.firstSignature;
    if (r.allocSigned) observed.allocSignedAt = r.allocSigned;
    if (r.allocPaid) observed.allocPaidAt = r.allocPaid;
    // Hub valide au fil de l'eau : la validation n'est bouclée qu'une fois l'opération terminée
    if (r.lastValidation && r.status === "SUBSCRIPTION_ENDED") observed.validationAt = r.lastValidation;
    return {
      id: r.id,
      name: r.name,
      status: r.status,
      target: r.target,
      firstActivity: r.firstActivity,
      plan: planById.get(r.id) ?? null,
      observed,
      lastActivity: r.lastActivity,
    };
  });
}

/**
 * Jalon d'une opération. `done` = date réalisée : saisie à la main, sinon déduite des souscriptions (`doneSource`).
 * `date` = date affichée : la réalisée si elle existe, sinon la prévue.
 */
export type EffectiveMilestone = {
  index: number;
  date: string;
  done: string | null;
  doneSource: "saisie" | "souscriptions" | null;
  deduced: string | null;
  planned: string | null;
};

export function effectiveMilestones(t: Pick<OperationTimeline, "plan" | "observed">): (EffectiveMilestone | null)[] {
  return MILESTONES.map((m, index) => {
    const typed = t.plan?.[m.done] ?? null;
    const deduced = t.observed[m.key] ?? null;
    const done = typed ?? deduced;
    const planned = t.plan?.[m.key] ?? null;
    const date = done ?? planned;
    return date ? { index, date, done, doneSource: typed ? "saisie" : deduced ? "souscriptions" : null, deduced, planned } : null;
  });
}

/** En retard : date prévue passée (avant aujourd'hui) et aucune date réalisée. */
export const isLate = (m: EffectiveMilestone | null, today: string) => !!m && !m.done && !!m.planned && m.planned < today;

/** Jours de retard (0 si à l'heure). */
export const lateDays = (m: EffectiveMilestone | null, today: string) =>
  isLate(m, today) ? Math.round((Date.parse(today) - Date.parse(m!.planned!)) / 86_400_000) : 0;

/**
 * Phase en cours : celle qui mène au premier jalon pas encore réalisé (0 = préparation). Une date prévue dépassée
 * ne fait pas avancer la phase : le jalon est alors en retard. null si tous les jalons sont réalisés.
 */
export function currentPhase(ms: (EffectiveMilestone | null)[], today: string): number | null {
  const i = ms.findIndex((m) => !m?.done || m.done > today);
  return i === -1 ? null : i;
}

/** Standard des tâches (table operation_tasks), dans l'ordre phase puis position. */
export async function getStandardTasks(): Promise<Task[]> {
  const t = schema.operationTasks;
  const rows = await db.select().from(t).orderBy(asc(t.phase), asc(t.position), asc(t.action));
  return rows.map((r) => ({
    id: r.id,
    phase: r.phase,
    action: r.action,
    who: r.who,
    tool: r.tool,
    audience: isTaskAudience(r.audience) ? r.audience : "both",
  }));
}

/** Tâches standard cochées, par opération. */
export async function getTaskChecks(): Promise<Map<string, Set<string>>> {
  const rows = await db.select({ op: schema.operationTaskChecks.operationId, task: schema.operationTaskChecks.taskId }).from(schema.operationTaskChecks);
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.op, (out.get(r.op) ?? new Set()).add(r.task));
  return out;
}

export const todayParis = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
