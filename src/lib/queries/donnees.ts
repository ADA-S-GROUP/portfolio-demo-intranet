import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { hubSignupColumn } from "./dashboards";

/**
 * Requêtes du tableau de bord « Santé des données » : remplissage des champs clés du CRM et fiches retirées d'Attio.
 * Les contrôles (liaisons, anomalies, conseiller ↔ segment Hub) sont dans `dataChecks.ts`.
 */

export type Retired = { people: number; profilesOnlyDeleted: number; others: string | null };

/** Fiches retirées d'Attio (suppression logique) : exclues partout, à lire, pas à corriger. */
export async function getRetired(): Promise<Retired> {
  const [r] = await db.execute<Retired>(sql`
    SELECT
      (SELECT COUNT(*) FROM obj_people p WHERE p.is_deleted)::int AS people,
      (SELECT COUNT(DISTINCT p.profile_hub) FROM obj_people p WHERE p.is_deleted AND p.profile_hub IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM obj_people q WHERE q.profile_hub = p.profile_hub AND NOT q.is_deleted))::int AS "profilesOnlyDeleted",
      concat_ws(', ',
        (SELECT NULLIF(COUNT(*), 0) || ' profil(s) Hub' FROM obj_profile_hub WHERE is_deleted),
        (SELECT NULLIF(COUNT(*), 0) || ' compte(s) Hub' FROM obj_accounts WHERE is_deleted),
        (SELECT NULLIF(COUNT(*), 0) || ' souscription(s)' FROM obj_investments WHERE is_deleted),
        (SELECT NULLIF(COUNT(*), 0) || ' opération(s)' FROM obj_operations WHERE is_deleted)) AS others`);
  return { people: r?.people ?? 0, profilesOnlyDeleted: r?.profilesOnlyDeleted ?? 0, others: r?.others || null };
}

export type FillCheck = { key: string; label: string; population: string; total: number; filled: number; help: string };

/** Remplissage des champs clés, chacun sur la population où il devrait l'être. */
export async function getFillChecks(): Promise<FillCheck[]> {
  const signup = await hubSignupColumn();
  const signupFilled = signup ? sql`pv.${sql.identifier(signup)} IS NOT NULL` : sql`FALSE`;
  const rows = await db.execute<Record<string, number>>(sql`
    WITH f AS (SELECT * FROM mart_investor_funnel WHERE lower(person_type) = 'investor')
    SELECT
      (SELECT COUNT(*) FROM f)::int AS leads,
      (SELECT COUNT(*) FROM f WHERE utm_source <> '(non renseigné)' OR source_trackee_l1 <> '(non renseigné)')::int AS source,
      (SELECT COUNT(*) FROM f WHERE utm_source = 'linkedin')::int AS linkedin,
      (SELECT COUNT(*) FROM f WHERE utm_source = 'linkedin' AND utm_medium <> '(non renseigné)')::int AS linkedin_medium,
      (SELECT COUNT(*) FROM f WHERE is_paid)::int AS paid,
      (SELECT COUNT(*) FROM f WHERE is_paid AND utm_campaign <> '(non renseigné)')::int AS paid_campaign,
      (SELECT COUNT(*) FROM f WHERE has_hub_account)::int AS hub,
      (SELECT COUNT(*) FROM f WHERE has_hub_account AND advisor_id IS NOT NULL)::int AS hub_expert,
      (SELECT COUNT(*) FROM f WHERE lifecycle_rank >= 3)::int AS advanced,
      (SELECT COUNT(*) FROM f WHERE lifecycle_rank >= 3 AND has_r1)::int AS advanced_r1,
      (SELECT COUNT(*) FROM f WHERE has_r0)::int AS r0,
      (SELECT COUNT(*) FROM f JOIN obj_people p ON p.record_id = f.person_id WHERE f.has_r0 AND p.assigned_to IS NOT NULL)::int AS r0_assigned,
      (SELECT COUNT(*) FROM f JOIN obj_profile_hub pv ON pv.record_id = f.profile_hub_id WHERE f.has_hub_account)::int AS profiles,
      (SELECT COUNT(*) FROM f JOIN obj_profile_hub pv ON pv.record_id = f.profile_hub_id WHERE f.has_hub_account AND ${signupFilled})::int AS profiles_signup,
      (SELECT COUNT(*) FROM f WHERE nb_comptes_hub > 0)::int AS with_accounts,
      (SELECT COUNT(*) FROM f WHERE nb_comptes_hub > 0 AND first_account_created_at IS NOT NULL)::int AS accounts_dated`);
  const r = rows[0];
  const n = (k: string) => Number(r[k] ?? 0);
  return [
    { key: "source", label: "Source du lead", population: "leads investisseurs", total: n("leads"), filled: n("source"), help: "utm_source (lien tracé) ou source trackée L1 dans Attio. Sans l'une ou l'autre, le lead tombe dans « Autres »." },
    { key: "paid_campaign", label: "utm_campaign des leads payants", population: "leads Meta / Google / LinkedIn Ads", total: n("paid"), filled: n("paid_campaign"), help: "Sans utm_campaign, le lead ne peut pas être rattaché à sa campagne (coût par campagne faussé)." },
    { key: "linkedin_medium", label: "utm_medium des leads LinkedIn", population: "leads utm_source = linkedin", total: n("linkedin"), filled: n("linkedin_medium"), help: "paid ou organic : sans lui, impossible de séparer LinkedIn payant et organique." },
    { key: "advanced_r1", label: "Date de R1", population: "leads au cycle de vie ≥ Hub", total: n("advanced"), filled: n("advanced_r1"), help: "Un lead qui a ouvert un compte a normalement eu son R1 : une date vide = R1 oublié par le sales (ou lead arrivé sans R1)." },
    { key: "r0_assigned", label: "Assigné à", population: "leads ayant eu un R0", total: n("r0"), filled: n("r0_assigned"), help: "Le sales en charge : indispensable pour suivre la performance par sales." },
    { key: "hub_expert", label: "Conseiller", population: "leads ayant un compte Hub", total: n("hub"), filled: n("hub_expert"), help: "Sans conseiller, le lead et ses souscriptions sortent des filtres par expert (Vue globale, Levées)." },
    { key: "profiles_signup", label: "Hub Sign Up Date", population: "profils Hub des leads inscrits", total: n("profiles"), filled: n("profiles_signup"), help: signup ? "Date d'inscription Hub (cohortes Hub, étape Comptes Hub). Vide = repli sur la date de création du compte." : "Colonne hub_signup_date absente de obj_profile_hub." },
    { key: "accounts_dated", label: "Date de création de compte", population: "leads ayant au moins un compte", total: n("with_accounts"), filled: n("accounts_dated"), help: "account_creation_date des comptes Hub : repli quand la date d'inscription manque." },
  ];
}
