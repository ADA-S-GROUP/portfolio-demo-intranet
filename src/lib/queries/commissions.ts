import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { KYC_START } from "@/lib/commissions";
import { ACC_PROFILE, parisDay } from "@/lib/queries/dashboards";

/**
 * Requêtes de Tableaux de bord › Commissions (admins, ou chacun ses commissions : `CommissionScope`). Sources : mart_investments (souscriptions non
 * supprimées), obj_accounts / obj_profile_hub / obj_people (KYC), tables de l'app prestataires et
 * commission_invoices. Les montants sont calculés dans src/lib/commissions.ts.
 */

/**
 * Périmètre des commissions, obligatoire pour chaque requête qui touche aux montants d'un prestataire : "all" (admins,
 * ou restriction « ses propres commissions » non cochée) ou les utilisateurs Attio de la personne connectée
 * (`getCommissionScope`). Le rendre obligatoire = une requête ne peut pas oublier le filtre.
 */
export type CommissionScope = "all" | { memberIds: string[] };

/** Condition SQL : `col` (un member_id Attio) dans le périmètre. Périmètre vide = rien. */
function inScope(scope: CommissionScope, col: SQL): SQL {
  if (scope === "all") return sql`true`;
  if (scope.memberIds.length === 0) return sql`false`;
  return sql`${col} IN (${sql.join(scope.memberIds.map((id) => sql`${id}`), sql`, `)})`;
}

/**
 * Périmètre de la personne connectée : ses utilisateurs Attio (obj_workspace_users, même adresse email). `scoped` =
 * la restriction de la vue s'applique à elle (requireView).
 */
export async function getCommissionScope(email: string, scoped: boolean): Promise<CommissionScope> {
  if (!scoped) return "all";
  const rows = await db.execute<{ id: string }>(sql`
    SELECT member_id AS id FROM obj_workspace_users WHERE lower(btrim(email_address)) = ${email.toLowerCase()} AND member_id IS NOT NULL`);
  return { memberIds: rows.map((r) => r.id) };
}

/** CTE (après ACC_PROFILE) : un profil Hub par compte (un compte rattaché à plusieurs profils n'est compté qu'une fois). */
const ONE_PROFILE = sql`
  one_profile AS (
    SELECT DISTINCT ON (account_id) account_id, profile_id FROM acc_profile ORDER BY account_id, profile_id
  )`;

export type Prestataire = {
  id: string;
  name: string;
  memberId: string | null;
  memberName: string | null;
  entity: string;
  vatRate: number;
  active: boolean;
};

export async function getPrestataires(scope: CommissionScope): Promise<Prestataire[]> {
  const rows = await db.execute<Prestataire>(sql`
    SELECT p.id::text, p.name, p.member_id AS "memberId", w.full_name AS "memberName", p.entity,
           p.vat_rate::float8 AS "vatRate", p.active
    FROM prestataires p LEFT JOIN obj_workspace_users w ON w.member_id = p.member_id
    WHERE ${inScope(scope, sql`p.member_id`)}
    ORDER BY p.active DESC, p.name`);
  return [...rows];
}

/** Utilisateurs Attio, pour rattacher un prestataire à ses commissions. */
export async function getWorkspaceMembers(): Promise<{ value: string; label: string }[]> {
  const rows = await db.execute<{ value: string; label: string }>(sql`
    SELECT member_id AS value, COALESCE(NULLIF(btrim(full_name), ''), email_address, member_id) AS label
    FROM obj_workspace_users ORDER BY 2`);
  return [...rows];
}

export type Invoice = {
  id: string;
  prestataireId: string;
  invoiceNumber: string | null;
  issuedOn: string;
  kind: string;
  operationId: string | null;
  operationName: string | null;
  kycUntil: string | null;
  amountHt: number;
  vatRate: number;
  status: string;
  baseAmount: number | null;
  comment: string | null;
  updatedAt: string;
};

export async function getInvoices(scope: CommissionScope): Promise<Invoice[]> {
  const rows = await db.execute<Invoice>(sql`
    SELECT i.id::text, i.prestataire_id::text AS "prestataireId", i.invoice_number AS "invoiceNumber",
           to_char(i.issued_on, 'YYYY-MM-DD') AS "issuedOn", i.kind, i.operation_id AS "operationId",
           o.deal_name AS "operationName", to_char(i.kyc_until, 'YYYY-MM-DD') AS "kycUntil",
           i.amount_ht::float8 AS "amountHt", i.vat_rate::float8 AS "vatRate", i.status,
           i.base_amount::float8 AS "baseAmount", i.comment,
           i.updated_at::text AS "updatedAt"
    FROM commission_invoices i
    JOIN prestataires p ON p.id = i.prestataire_id
    LEFT JOIN obj_operations o ON o.record_id = i.operation_id
    WHERE ${inScope(scope, sql`p.member_id`)}
    ORDER BY i.issued_on DESC, i.created_at DESC`);
  return [...rows];
}

/** Opérations (pour les listes déroulantes du suivi), les plus récentes d'abord. */
export async function getCommissionOperations(): Promise<{ id: string; name: string; status: string | null }[]> {
  const rows = await db.execute<{ id: string; name: string; status: string | null }>(sql`
    SELECT o.record_id AS id, o.deal_name AS name, o.hub_status AS status
    FROM obj_operations o LEFT JOIN mart_investments i ON i.operation::text = o.record_id
    WHERE NOT o.is_deleted
    GROUP BY o.record_id, o.deal_name, o.hub_status
    ORDER BY MAX(i.payment_date) DESC NULLS LAST, o.deal_name`);
  return [...rows];
}

export type OpCloserRow = {
  operationId: string;
  operationName: string;
  status: string | null;
  lastPayment: string | null;
  /** closer (advisor_1) ; null = souscription sans conseiller */
  memberId: string | null;
  memberName: string | null;
  collected: number;
  subscriptions: number;
  /** personnes (profils Hub) dont c'est la première opération */
  newClients: number;
};

/**
 * Collecte payée de chaque opération par closer (souscription → `advisor_1`), et nouveaux clients : personnes
 * (profil Hub du compte) dont `first_investment_operation` est cette opération. Une ligne par opération × closer.
 */
export async function getOpCloserRows(scope: CommissionScope): Promise<OpCloserRow[]> {
  const rows = await db.execute<OpCloserRow>(sql`
    WITH ${ACC_PROFILE}, ${ONE_PROFILE}
    SELECT i.operation::text AS "operationId", COALESCE(o.deal_name, '(opération inconnue)') AS "operationName",
           o.hub_status AS status, to_char(MAX(MAX(i.payment_date)) OVER (PARTITION BY i.operation), 'YYYY-MM-DD') AS "lastPayment",
           i.advisor_1::text AS "memberId", w.full_name AS "memberName",
           SUM(i.intent_amount)::float8 AS collected, COUNT(*)::int AS subscriptions,
           COUNT(DISTINCT op.profile_id) FILTER (WHERE pv.first_investment_operation::text = i.operation::text)::int AS "newClients"
    FROM mart_investments i
    LEFT JOIN obj_operations o ON o.record_id = i.operation::text
    LEFT JOIN obj_workspace_users w ON w.member_id = i.advisor_1::text
    LEFT JOIN one_profile op ON op.account_id = i.account::text
    LEFT JOIN obj_profile_hub pv ON pv.record_id = op.profile_id
    WHERE i.payment_date IS NOT NULL AND ${inScope(scope, sql`i.advisor_1::text`)}
    GROUP BY i.operation, o.deal_name, o.hub_status, i.advisor_1, w.full_name
    ORDER BY MAX(MAX(i.payment_date)) OVER (PARTITION BY i.operation) DESC, o.deal_name, w.full_name`);
  return [...rows];
}

export type NoCloserSubscription = {
  id: string;
  operationId: string;
  operationName: string;
  investor: string;
  personId: string | null;
  amount: number;
  paymentDate: string;
};

/**
 * Garde-fou : souscriptions payées sans conseiller (closer) saisi ; personne de rattachement pour le lien Attio.
 * Sans périmètre : elles ne sont à personne, et chacun doit pouvoir y reconnaître un oubli.
 */
export async function getNoCloserSubscriptions(): Promise<NoCloserSubscription[]> {
  const rows = await db.execute<NoCloserSubscription>(sql`
    WITH ${ACC_PROFILE}, ${ONE_PROFILE}
    SELECT i.record_id AS id, i.operation::text AS "operationId", COALESCE(o.deal_name, '(opération inconnue)') AS "operationName",
           COALESCE(NULLIF(btrim(pe.full_name), ''), NULLIF(btrim(a.hub_name), ''), '(sans nom)') AS investor,
           pe.record_id AS "personId", i.intent_amount::float8 AS amount, to_char(i.payment_date, 'YYYY-MM-DD') AS "paymentDate"
    FROM mart_investments i
    LEFT JOIN obj_operations o ON o.record_id = i.operation::text
    LEFT JOIN obj_accounts a ON a.record_id = i.account::text
    LEFT JOIN one_profile op ON op.account_id = i.account::text
    LEFT JOIN LATERAL (
      SELECT p.record_id, p.full_name FROM obj_people p WHERE p.profile_hub::text = op.profile_id AND NOT p.is_deleted
      ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at LIMIT 1
    ) pe ON true
    WHERE i.payment_date IS NOT NULL AND i.advisor_1 IS NULL
    ORDER BY i.payment_date DESC`);
  return [...rows];
}

export type KycWeekRow = { week: string; memberId: string | null; count: number };

/**
 * KYC complétés par semaine (lundi, heure de Paris) et par conseiller de la fiche People, depuis KYC_START.
 * Un compte compte s'il a un R1 saisi le jour de son ouverture ou après (`input_date_r1_8` ≥ `account_creation_date`) :
 * un R1 antérieur à l'ouverture du compte ne donne pas de commission KYC, un KYC sans R1 non plus. Les KYC refusés
 * comptent (le prestataire est allé au bout, la reprise des documents est faite à part). Un compte = un KYC.
 */
export async function getKycWeeks(scope: CommissionScope): Promise<KycWeekRow[]> {
  const day = parisDay(sql`a.kyc_first_completion_ts`);
  const rows = await db.execute<KycWeekRow>(sql`
    WITH ${ACC_PROFILE}, ${ONE_PROFILE}
    SELECT to_char(date_trunc('week', ${day})::date, 'YYYY-MM-DD') AS week, pe.advisor::text AS "memberId", COUNT(*)::int AS count
    FROM obj_accounts a
    JOIN one_profile op ON op.account_id = a.record_id
    JOIN obj_profile_hub pv ON pv.record_id = op.profile_id
    LEFT JOIN LATERAL (
      SELECT p.advisor FROM obj_people p WHERE p.profile_hub::text = pv.record_id AND NOT p.is_deleted
      ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at LIMIT 1
    ) pe ON true
    WHERE a.kyc_first_completion_ts IS NOT NULL AND NOT a.is_deleted AND NOT pv.is_deleted
      AND ${day} >= ${KYC_START}::date
      AND pv.input_date_r1_8 IS NOT NULL
      AND (a.account_creation_date IS NULL OR pv.input_date_r1_8::date >= a.account_creation_date::date)
      AND ${inScope(scope, sql`pe.advisor::text`)}
    GROUP BY 1, 2
    ORDER BY 1`);
  return [...rows];
}

/** Collecte payée par mois (« Collecté » : date de paiement, supprimées exclues). Onglet Coûts, admins seulement. */
export async function getMonthlyCollected(): Promise<{ month: string; amount: number }[]> {
  const rows = await db.execute<{ month: string; amount: number }>(sql`
    SELECT to_char(date_trunc('month', payment_date), 'YYYY-MM') AS month, SUM(intent_amount)::float8 AS amount
    FROM mart_investments WHERE payment_date IS NOT NULL GROUP BY 1 ORDER BY 1`);
  return [...rows];
}
