import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { ACC_PROFILE, parisDay } from "@/lib/queries/dashboards";

/**
 * Requêtes du tableau de bord « Sales » (Tableaux de bord › Sales) : la journée d'un conseiller et ce qui fait sa
 * commission. Un conseiller = un utilisateur Attio (obj_workspace_users.member_id). Rattachements :
 *  - leads (R0, R1) : conseiller de la fiche, à défaut l'assigné (`COALESCE(f.advisor_id, p.assigned_to)`) ;
 *  - KYC : conseiller de la fiche People du profil Hub du compte (même règle que la commission KYC) ;
 *  - souscriptions (intentions, signatures, paiements, collecte) : closer de la souscription (`advisor_1`),
 *    comme la commission OP ;
 *  - appels : nom du sales de mart_calls (sales_phone_mapping) = nom de l'utilisateur Attio, casse et espaces ignorés.
 * `expert` null = toute l'équipe (appels non attribués et souscriptions sans closer compris).
 */

/** CTE (après ACC_PROFILE) : un profil Hub par compte. */
const ONE_PROFILE = sql`
  one_profile AS (
    SELECT DISTINCT ON (account_id) account_id, profile_id FROM acc_profile ORDER BY account_id, profile_id
  )`;

const CALL_DAY = sql`((COALESCE(startedat, createdat) AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Paris')`;
const CONNECTED = sql`lower(COALESCE(outcome, '')) IN ('connected', 'meeting booked')`;
/** Condition « R1 saisi le jour de l'ouverture du compte ou après » de la commission KYC (alias a = compte, pv = profil). */
const KYC_ELIGIBLE = sql`pv.input_date_r1_8 IS NOT NULL AND (a.account_creation_date IS NULL OR pv.input_date_r1_8::date >= a.account_creation_date::date)`;

/** Utilisateurs Attio de la personne connectée (même adresse email). */
export async function getMyMemberIds(email: string): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    SELECT member_id::text AS id FROM obj_workspace_users
    WHERE lower(btrim(email_address)) = ${email.toLowerCase()} AND member_id IS NOT NULL`);
  return rows.map((r) => r.id);
}

export type SalesDay = {
  day: string;
  calls: number; // appels passés (sortants, hors jamais partis et annulés)
  reached: number; // contacts joints (au moins un appel connecté dans la journée)
  talkMinutes: number; // minutes en ligne sur les appels connectés
  r0: number;
  r1: number;
  kyc: number; // KYC complétés (première complétion du compte)
  kycEligible: number; // dont comptent pour la commission KYC (R1 saisi le jour de l'ouverture du compte ou après)
  signed: number; // montant signé, comme closer
};

const EMPTY = (day: string): SalesDay => ({ day, calls: 0, reached: 0, talkMinutes: 0, r0: 0, r1: 0, kyc: 0, kycEligible: 0, signed: 0 });

/** Activité jour par jour (heure de Paris) d'un conseiller, ou de l'équipe, du `from` au `to` inclus. */
export async function getSalesDays(expert: string | null, from: string, to: string): Promise<SalesDay[]> {
  const ex = expert ? sql`${expert}::uuid` : null;
  const between = (d: SQL) => sql`${d} BETWEEN ${from}::date AND ${to}::date`;
  const leadDay = (col: string) => parisDay(sql`f.${sql.raw(col)}`);
  const leadOwner = ex ? sql`AND COALESCE(f.advisor_id, p.assigned_to) = ${ex}` : sql``;

  const [calls, leads, kyc, subs] = await Promise.all([
    db.execute<{ day: string; calls: number; reached: number; talk: number }>(sql`
      SELECT to_char(${CALL_DAY}::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS calls,
        COUNT(DISTINCT phone) FILTER (WHERE ${CONNECTED})::int AS reached,
        COALESCE(SUM(duration) FILTER (WHERE ${CONNECTED}), 0)::float8 / 60 AS talk
      FROM mart_calls
      WHERE direction = 'outbound' AND COALESCE(status, '') NOT IN ('queued', 'initiated', 'canceled')
        AND ${between(sql`${CALL_DAY}::date`)}
        ${ex ? sql`AND lower(btrim(sales_full_name)) IN (
          SELECT lower(btrim(full_name)) FROM obj_workspace_users WHERE member_id::text = ${expert} AND full_name IS NOT NULL)` : sql``}
      GROUP BY 1`),
    db.execute<{ day: string; r0: number; r1: number }>(sql`
      WITH l AS (
        SELECT ${leadDay("r0_at")} AS r0_d, ${leadDay("r1_at")} AS r1_d
        FROM mart_investor_funnel f LEFT JOIN obj_people p ON p.record_id = f.person_id
        WHERE lower(f.person_type) = 'investor' ${leadOwner}
      )
      SELECT to_char(d, 'YYYY-MM-DD') AS day, SUM(r0)::int AS r0, SUM(r1)::int AS r1 FROM (
        SELECT r0_d AS d, 1 AS r0, 0 AS r1 FROM l WHERE ${between(sql`r0_d`)}
        UNION ALL
        SELECT r1_d, 0, 1 FROM l WHERE ${between(sql`r1_d`)}
      ) x GROUP BY 1`),
    db.execute<{ day: string; kyc: number; eligible: number }>(sql`
      WITH ${ACC_PROFILE}, ${ONE_PROFILE}
      SELECT to_char(${parisDay(sql`a.kyc_first_completion_ts`)}, 'YYYY-MM-DD') AS day, COUNT(*)::int AS kyc,
        COUNT(*) FILTER (WHERE ${KYC_ELIGIBLE})::int AS eligible
      FROM obj_accounts a
      JOIN one_profile op ON op.account_id = a.record_id
      JOIN obj_profile_hub pv ON pv.record_id = op.profile_id
      LEFT JOIN LATERAL (
        SELECT p.advisor FROM obj_people p WHERE p.profile_hub::text = pv.record_id AND NOT p.is_deleted
        ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at LIMIT 1
      ) pe ON true
      WHERE a.kyc_first_completion_ts IS NOT NULL AND NOT a.is_deleted AND NOT pv.is_deleted
        AND ${between(parisDay(sql`a.kyc_first_completion_ts`))}
        ${ex ? sql`AND pe.advisor::text = ${expert}` : sql``}
      GROUP BY 1`),
    db.execute<{ day: string; signed: number }>(sql`
      SELECT to_char(signature_date::date, 'YYYY-MM-DD') AS day, COALESCE(SUM(intent_amount), 0)::float8 AS signed
      FROM mart_investments
      WHERE signature_date IS NOT NULL AND ${between(sql`signature_date::date`)}
        ${ex ? sql`AND advisor_1 = ${ex}` : sql``}
      GROUP BY 1`),
  ]);

  const out = new Map<string, SalesDay>();
  const at = (day: string) => out.get(day) ?? out.set(day, EMPTY(day)).get(day)!;
  for (const r of calls) Object.assign(at(r.day), { calls: Number(r.calls), reached: Number(r.reached), talkMinutes: Math.round(Number(r.talk)) });
  for (const r of leads) Object.assign(at(r.day), { r0: Number(r.r0), r1: Number(r.r1) });
  for (const r of kyc) Object.assign(at(r.day), { kyc: Number(r.kyc), kycEligible: Number(r.eligible) });
  for (const r of subs) at(r.day).signed = Number(r.signed);
  // Tous les jours de la plage, même vides
  const days: SalesDay[] = [];
  for (let d = from; d <= to; d = nextDay(d)) days.push(out.get(d) ?? EMPTY(d));
  return days;
}

const nextDay = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};

export type CloserLine = {
  memberId: string | null; // null = souscriptions sans closer
  name: string;
  paid: number; // collecte payée sur l'opération (base de la commission OP)
  paidToday: number;
  signed: number; // montant signé (payé ou non)
  paidSubscriptions: number;
  newClients: number; // personnes dont c'est la première opération (souscriptions payées), base du bonus
};

/**
 * Une opération, closer par closer : collecte payée (dont aujourd'hui), signé, nouveaux clients (profil Hub du
 * compte dont `first_investment_operation` est l'opération, souscriptions payées). Mêmes règles que Commissions.
 */
export async function getCloserLines(op: string, today: string): Promise<CloserLine[]> {
  const rows = await db.execute<CloserLine>(sql`
    WITH ${ACC_PROFILE}, ${ONE_PROFILE}
    SELECT i.advisor_1::text AS "memberId", COALESCE(NULLIF(btrim(w.full_name), ''), 'Sans conseiller') AS name,
      COALESCE(SUM(i.intent_amount) FILTER (WHERE i.payment_date IS NOT NULL), 0)::float8 AS paid,
      COALESCE(SUM(i.intent_amount) FILTER (WHERE i.payment_date::date = ${today}::date), 0)::float8 AS "paidToday",
      COALESCE(SUM(i.intent_amount) FILTER (WHERE i.signature_date IS NOT NULL), 0)::float8 AS signed,
      COUNT(*) FILTER (WHERE i.payment_date IS NOT NULL)::int AS "paidSubscriptions",
      COUNT(DISTINCT op.profile_id) FILTER (WHERE i.payment_date IS NOT NULL AND pv.first_investment_operation::text = i.operation::text)::int AS "newClients"
    FROM mart_investments i
    LEFT JOIN obj_workspace_users w ON w.member_id::text = i.advisor_1::text
    LEFT JOIN one_profile op ON op.account_id = i.account::text
    LEFT JOIN obj_profile_hub pv ON pv.record_id = op.profile_id
    WHERE i.operation = ${op}::uuid
    GROUP BY 1, 2
    HAVING COUNT(*) FILTER (WHERE i.signature_date IS NOT NULL) > 0
    ORDER BY 3 DESC, 5 DESC, 2`);
  return [...rows];
}

/** Collecte payée de l'opération par jour et par closer (courbes cumulées de l'équipe). */
export async function getCloserPaidDays(op: string): Promise<{ memberId: string | null; day: string; paid: number }[]> {
  const rows = await db.execute<{ memberId: string | null; day: string; paid: number }>(sql`
    SELECT advisor_1::text AS "memberId", to_char(payment_date::date, 'YYYY-MM-DD') AS day, SUM(intent_amount)::float8 AS paid
    FROM mart_investments WHERE operation = ${op}::uuid AND payment_date IS NOT NULL
    GROUP BY 1, 2 ORDER BY 2`);
  return [...rows];
}

export type KycWeekLine = { memberId: string; name: string; kyc: number; eligible: number };

/** KYC complétés de la semaine (du lundi `monday` au `today`) par conseiller, et ceux qui comptent pour la commission. */
export async function getKycWeekByExpert(monday: string, today: string): Promise<KycWeekLine[]> {
  const day = parisDay(sql`a.kyc_first_completion_ts`);
  const rows = await db.execute<KycWeekLine>(sql`
    WITH ${ACC_PROFILE}, ${ONE_PROFILE}
    SELECT pe.advisor::text AS "memberId", COALESCE(NULLIF(btrim(w.full_name), ''), 'Sans nom') AS name,
      COUNT(*)::int AS kyc, COUNT(*) FILTER (WHERE ${KYC_ELIGIBLE})::int AS eligible
    FROM obj_accounts a
    JOIN one_profile op ON op.account_id = a.record_id
    JOIN obj_profile_hub pv ON pv.record_id = op.profile_id
    JOIN LATERAL (
      SELECT p.advisor FROM obj_people p WHERE p.profile_hub::text = pv.record_id AND NOT p.is_deleted
      ORDER BY lower(p.person_type) = 'investor' DESC NULLS LAST, p.created_at LIMIT 1
    ) pe ON pe.advisor IS NOT NULL
    LEFT JOIN obj_workspace_users w ON w.member_id::text = pe.advisor::text
    WHERE a.kyc_first_completion_ts IS NOT NULL AND NOT a.is_deleted AND NOT pv.is_deleted
      AND ${day} BETWEEN ${monday}::date AND ${today}::date
    GROUP BY 1, 2
    ORDER BY 4 DESC, 3 DESC, 2`);
  return [...rows];
}
