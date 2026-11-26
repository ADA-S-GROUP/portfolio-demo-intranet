import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { DATA_CHECKS, RECORDS_PAGE, dataCheck, type RecordKind, type HubKind } from "@/lib/dataChecks";

/**
 * Contrôles de Santé des données (registre dans `src/lib/dataChecks.ts`). Chaque contrôle a une requête de base qui
 * renvoie une ligne par cas : `item` (la valeur, deuxième niveau ; null = pas de découpage), la fiche Attio à ouvrir
 * (`rid` + `kind`), la fiche Hub (`vkind` + `vid` : contact ou compte), un nom, un email, un détail et une date
 * (`at`, le cas le plus récent en tête). Le résumé compte les cas par valeur ; les fiches sont chargées à la demande,
 * 10 par 10.
 *
 * Reprise des règles de la vue mart_data_quality (définie dans la fonction Railway init-database), plus les liaisons
 * entre objets et la correspondance conseiller Attio ↔ segment Hub. Le miroir Hub (hub_users, hub_segments,
 * hub_accounts, écrit toutes les heures à 45 par la ligne « Hub → SQL » de l'ETL n8n) sert aussi à écarter ce qui
 * a été supprimé de Hub : un id absent du miroir mais plus petit que le dernier id connu (un id plus récent peut
 * simplement être arrivé depuis la dernière synchro).
 */

export type HubMirror = {
  ready: boolean;
  accounts: boolean;
  syncedAt: string | null;
  ageMinutes: number | null;
  users: number;
};

const ACCENTS = sql`'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'`;
/** Prénom normalisé (minuscules, sans accents) pour rapprocher un utilisateur Attio de son segment Hub. */
const norm = (x: SQL) => sql`translate(lower(btrim(${x})), ${ACCENTS})`;

/** Segments « Conseiller - <prénom> » et conseiller attendu de chaque fiche People présente dans Hub. */
const EXPERT_LEADS = sql`
  seg AS (
    SELECT s.id, s.name, ${norm(sql`substring(s.name FROM '^Conseiller - (.+)$')`)} AS key
    FROM hub_segments s WHERE s.name ~ '^Conseiller - '
  ),
  lead AS (
    SELECT p.record_id, p.full_name, p.email_address, p.created_at, w.full_name AS expert, u.id AS hub_id,
           (SELECT s.id FROM seg s WHERE ${norm(sql`split_part(btrim(w.full_name), ' ', 1)`)} LIKE s.key || '%'
            ORDER BY length(s.key) DESC LIMIT 1) AS expected,
           ARRAY(SELECT s.id FROM seg s WHERE s.id = ANY (u.segment_ids)) AS actual
    FROM obj_people p
    JOIN obj_profile_hub pv ON pv.record_id = p.profile_hub::text AND NOT pv.is_deleted
    JOIN hub_users u ON u.id = pv.hub_id
    JOIN obj_workspace_users w ON w.member_id = p.advisor::text
    WHERE NOT p.is_deleted
  )`;

const segNames = (ids: SQL) =>
  sql`(SELECT string_agg(substring(s.name FROM '^Conseiller - (.+)$'), ' + ' ORDER BY s.name) FROM seg s WHERE s.id = ANY (${ids}))`;
const expectedName = sql`(SELECT substring(s.name FROM '^Conseiller - (.+)$') FROM seg s WHERE s.id = l.expected)`;

/** Fiche People d'une ligne du funnel (nom, email) et son profil Hub (lien vers le contact Hub). */
const PERSON = sql`JOIN obj_people p ON p.record_id = f.person_id LEFT JOIN obj_profile_hub pvx ON pvx.record_id = f.profile_hub_id`;
const PERSON_HUB = sql`'customer' AS vkind, pvx.hub_id::text AS vid`;
const NO_HUB = sql`NULL::text AS vkind, NULL::text AS vid`;

/** Id Hub d'un compte Attio (texte ou nombre selon la synchro). */
const accountVid = (a: string) => sql.raw(`nullif(btrim(${a}.hub_id::text), '')`);

/** Requêtes de base, selon ce que le miroir Hub contient déjà. */
function bases(m: HubMirror): Record<string, SQL> {
  // Utilisateur ou compte supprimé de Hub (absent du miroir, plus ancien que le dernier id connu).
  const userGone = (col: SQL) =>
    m.ready
      ? sql`(${col} IS NOT NULL AND ${col} < (SELECT max(id) FROM hub_users) AND NOT EXISTS (SELECT 1 FROM hub_users vu WHERE vu.id = ${col}))`
      : sql`FALSE`;
  // Accès désactivé dans Hub sans compte validé : traité comme une suppression (même règle que le workflow n8n 43,
  // qui coche is_deleted dans Attio).
  const userOff = (col: SQL) =>
    m.ready
      ? sql`EXISTS (SELECT 1 FROM hub_users vu WHERE vu.id = ${col} AND vu.active IS FALSE
               AND ${m.accounts ? sql`NOT EXISTS (SELECT 1 FROM hub_accounts va WHERE va.user_id = vu.id AND va.kyc_status = 'VALIDATED')` : sql`TRUE`})`
      : sql`FALSE`;
  const accountGone = (a: string) =>
    m.accounts
      ? sql`(${accountVid(a)} ~ '^[0-9]+$' AND ${accountVid(a)}::bigint < (SELECT max(id) FROM hub_accounts)
             AND NOT EXISTS (SELECT 1 FROM hub_accounts va WHERE va.id::text = ${accountVid(a)}))`
      : sql`FALSE`;

  return {
    comptes_sans_profil: sql`
      WITH linked AS (
        SELECT DISTINCT u.account_id::text AS account_id
        FROM obj_profile_hub pv CROSS JOIN LATERAL unnest(pv.hub_accounts_many) AS u(account_id)
        WHERE NOT pv.is_deleted
      )
      SELECT CASE WHEN a.kyc_first_completion_ts IS NOT NULL THEN 'KYC complété' ELSE 'KYC non complété' END AS item,
             a.record_id::text AS rid, 'account' AS kind, a.hub_name::text AS name, NULL::text AS email,
             'Statut ' || coalesce(a.type_7::text, 'inconnu') AS detail, a.account_creation_date::timestamp AS at,
             'account' AS vkind, ${accountVid("a")} AS vid
      FROM obj_accounts a
      WHERE NOT a.is_deleted AND NOT EXISTS (SELECT 1 FROM linked l WHERE l.account_id = a.record_id::text)
        AND NOT ${accountGone("a")}`,

    depense_double_niveau: sql`
      SELECT s.platform || ' / ' || s.campaign_id || ' / ' || to_char(s.date, 'DD/MM/YYYY') AS item,
             NULL::text AS rid, NULL::text AS kind, NULL::text AS name, NULL::text AS email, NULL::text AS detail,
             s.date::timestamp AS at, ${NO_HUB}
      FROM obj_ad_spend_daily s
      JOIN (
        SELECT platform, campaign_id, date FROM obj_ad_spend_daily GROUP BY 1, 2, 3
        HAVING bool_or(ad_id = '') AND bool_or(ad_id <> '')
      ) d ON d.platform = s.platform AND d.campaign_id = s.campaign_id AND d.date = s.date`,

    depense_non_synchronisee: sql`
      SELECT s.platform AS item, NULL::text AS rid, NULL::text AS kind, NULL::text AS name, NULL::text AS email,
             'Dernière synchro le ' || to_char(max(s.synced_at) AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI') AS detail,
             (max(s.synced_at) AT TIME ZONE 'Europe/Paris') AS at, ${NO_HUB}
      FROM obj_ad_spend_daily s GROUP BY s.platform HAVING max(s.synced_at) < now() - interval '2 days'`,

    advisor_segment: sql`
      WITH ${EXPERT_LEADS}
      SELECT CASE
               WHEN cardinality(l.actual) = 0 THEN 'Aucun segment expert (attendu : ' || ${expectedName} || ')'
               WHEN NOT l.expected = ANY (l.actual) THEN 'Segment ' || ${segNames(sql`l.actual`)} || ' au lieu de ' || ${expectedName}
               ELSE 'Segment ' || ${segNames(sql`array_remove(l.actual, l.expected)`)} || ' en plus de ' || ${expectedName}
             END AS item,
             l.record_id AS rid, 'person' AS kind, l.full_name AS name, l.email_address AS email,
             'Conseiller Attio : ' || l.expert || ' · utilisateur Hub n° ' || l.hub_id AS detail, l.created_at AS at,
             'customer' AS vkind, l.hub_id::text AS vid
      FROM lead l
      WHERE l.expected IS NOT NULL AND (NOT l.expected = ANY (l.actual) OR cardinality(l.actual) > 1)`,

    advisor_sans_segment: sql`
      WITH ${EXPERT_LEADS}
      SELECT l.expert AS item, l.record_id AS rid, 'person' AS kind, l.full_name AS name, l.email_address AS email,
             'Utilisateur Hub n° ' || l.hub_id AS detail, l.created_at AS at, 'customer' AS vkind, l.hub_id::text AS vid
      FROM lead l WHERE l.expected IS NULL`,

    segment_sans_advisor: sql`
      WITH ${EXPERT_LEADS}
      SELECT s.name AS item, p.record_id AS rid, CASE WHEN p.record_id IS NULL THEN NULL ELSE 'person' END AS kind,
             coalesce(p.full_name, nullif(concat_ws(' ', u.first_name, u.last_name), '')) AS name, u.email AS email,
             CASE WHEN p.record_id IS NULL THEN 'Aucune fiche People reliée (utilisateur Hub n° ' || u.id || ')'
                  ELSE 'Fiche sans conseiller · utilisateur Hub n° ' || u.id END AS detail,
             p.created_at AS at, 'customer' AS vkind, u.id::text AS vid
      FROM hub_users u
      JOIN seg s ON s.id = ANY (u.segment_ids)
      LEFT JOIN obj_profile_hub pv ON pv.hub_id = u.id AND NOT pv.is_deleted
      LEFT JOIN obj_people p ON p.profile_hub::text = pv.record_id AND NOT p.is_deleted
      WHERE p.advisor IS NULL`,

    profils_sans_people: sql`
      WITH ptr AS (
        SELECT profile_hub::text AS pid, bool_or(NOT is_deleted) AS active, bool_or(is_deleted) AS retired
        FROM obj_people WHERE profile_hub IS NOT NULL GROUP BY 1
      )
      SELECT CASE
               WHEN pv.hub_id IS NULL THEN 'Sans utilisateur Hub (hub_id vide : profil créé dans Attio)'
               WHEN pp.is_deleted OR coalesce(ptr.retired, false)
                 THEN 'Fiche People fusionnée ou retirée (doublon probable dans Hub)'
               WHEN pv.person IS NULL THEN 'Aucune fiche People reliée'
               WHEN pp.record_id IS NULL THEN 'Reliée à une fiche People qui n''est pas Investor'
               ELSE 'La fiche People pointe un autre profil Hub (doublon)'
             END AS item,
             pv.record_id::text AS rid, 'profile' AS kind, pv.hub_name_5 AS name, NULL::text AS email,
             concat_ws(' · ', 'Utilisateur Hub n° ' || pv.hub_id,
               nullif(cardinality(pv.hub_accounts_many), 0) || ' compte(s)') AS detail,
             pv.created_at AS at, 'customer' AS vkind, pv.hub_id::text AS vid
      FROM obj_profile_hub pv
      LEFT JOIN ptr ON ptr.pid = pv.record_id::text
      LEFT JOIN obj_people pp ON pp.record_id = pv.person::text
      WHERE NOT pv.is_deleted
        AND coalesce(pv.hub_persona, '') NOT IN ('ADMIN', 'SUPER_ADMIN')
        AND NOT coalesce(ptr.active, false)
        AND NOT ${userGone(sql`pv.hub_id`)} AND NOT ${userOff(sql`pv.hub_id`)}`,

    supprimes_de_hub: sql`
      SELECT 'Profil Hub (utilisateur supprimé)' AS item, pv.record_id::text AS rid, 'profile' AS kind,
             pv.hub_name_5 AS name, NULL::text AS email, 'Utilisateur Hub n° ' || pv.hub_id AS detail,
             pv.created_at AS at, ${NO_HUB}
      FROM obj_profile_hub pv WHERE NOT pv.is_deleted AND ${userGone(sql`pv.hub_id`)}
      UNION ALL
      SELECT 'Profil Hub (accès désactivé, aucun compte validé)', pv.record_id::text, 'profile', pv.hub_name_5,
             NULL::text, 'Utilisateur Hub n° ' || pv.hub_id, pv.created_at, 'customer', pv.hub_id::text
      FROM obj_profile_hub pv
      WHERE NOT pv.is_deleted AND ${userOff(sql`pv.hub_id`)}
      UNION ALL
      SELECT 'Compte Hub supprimé', a.record_id::text, 'account', a.hub_name::text, NULL::text,
             'Compte Hub n° ' || ${accountVid("a")} || ' · statut ' || coalesce(a.type_7::text, 'inconnu'),
             a.account_creation_date::timestamp, ${NO_HUB}
      FROM obj_accounts a WHERE NOT a.is_deleted AND ${accountGone("a")}`,

    hub_sans_profil: sql`
      SELECT NULL::text AS item, p.record_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             p.person_type AS detail, p.created_at AS at, ${NO_HUB}
      FROM obj_people p WHERE p.isin_hub_8 AND p.profile_hub IS NULL AND NOT p.is_deleted`,

    profil_partage: sql`
      SELECT coalesce(pv.hub_name_5, 'Profil sans nom') || ' (Hub n° ' || coalesce(pv.hub_id::text, '?') || ')' AS item,
             p.record_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             coalesce(p.person_type, 'Type non renseigné') AS detail, p.created_at AS at,
             'customer' AS vkind, pv.hub_id::text AS vid
      FROM (
        SELECT q.*, count(*) OVER (PARTITION BY q.profile_hub) AS pointers
        FROM obj_people q WHERE NOT q.is_deleted AND q.profile_hub IS NOT NULL
      ) p
      JOIN obj_profile_hub pv ON pv.record_id = p.profile_hub::text
      WHERE p.pointers > 1 AND NOT ${userGone(sql`pv.hub_id`)}`,

    utm_source_alias: sql`
      SELECT f.utm_source_raw AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             'À écrire « ' || f.utm_source || ' »' AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_investor_funnel f ${PERSON}
      WHERE f.utm_source_raw IS NOT NULL AND f.utm_source_known AND f.utm_source_raw <> f.utm_source`,

    utm_source_inconnue: sql`
      SELECT f.utm_source_raw AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             nullif(concat_ws(' · ', 'medium ' || nullif(p.utm_medium, ''), 'campagne ' || nullif(p.utm_campaign, '')), '') AS detail,
             f.created_at AS at, ${PERSON_HUB}
      FROM mart_investor_funnel f ${PERSON}
      WHERE f.utm_source_raw IS NOT NULL AND NOT f.utm_source_known`,

    linkedin_sans_medium: sql`
      SELECT NULL::text AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             nullif('campagne ' || nullif(p.utm_campaign, ''), '') AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_investor_funnel f ${PERSON}
      WHERE f.utm_source = 'linkedin' AND f.utm_medium = '(non renseigné)'`,

    campagne_sans_depense: sql`
      SELECT m.platform || ' / ' || m.utm_campaign AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name,
             p.email_address AS email, NULL::text AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_paid_lead_campaign m JOIN mart_investor_funnel f ON f.person_id = m.person_id ${PERSON}
      WHERE m.match_type <> 'id' AND m.match_type <> 'nom'`,

    campagne_par_nom: sql`
      SELECT m.platform || ' / ' || m.utm_campaign AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name,
             p.email_address AS email, NULL::text AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_paid_lead_campaign m JOIN mart_investor_funnel f ON f.person_id = m.person_id ${PERSON}
      WHERE m.match_type = 'nom'`,

    new_lead_avec_compte: sql`
      SELECT NULL::text AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             NULL::text AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_investor_funnel f ${PERSON}
      WHERE f.lifecycle_stage = 'New lead' AND f.fact_has_account`,

    r1_manquant: sql`
      SELECT f.lifecycle_stage AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             NULL::text AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_investor_funnel f ${PERSON}
      WHERE f.lifecycle_rank >= 3 AND NOT f.has_r1`,

    kyc_lifecycle_sans_kyc: sql`
      SELECT f.lifecycle_stage AS item, f.person_id AS rid, 'person' AS kind, p.full_name AS name, p.email_address AS email,
             NULL::text AS detail, f.created_at AS at, ${PERSON_HUB}
      FROM mart_investor_funnel f ${PERSON}
      WHERE f.lifecycle_rank >= 4 AND NOT f.has_kyc`,
  };
}

/** Contrôles qui lisent le miroir Hub : ignorés tant que le workflow n'a pas créé les tables. */
const NEEDS_HUB = new Set(["advisor_segment", "advisor_sans_segment", "segment_sans_advisor", "supprimes_de_hub"]);

/** État du miroir Hub (tables présentes, dernière synchro). */
export async function getHubMirror(): Promise<HubMirror> {
  const [t] = await db.execute<{ users: boolean; accounts: boolean }>(sql`
    SELECT to_regclass('public.hub_users') IS NOT NULL AND to_regclass('public.hub_segments') IS NOT NULL AS users,
           to_regclass('public.hub_accounts') IS NOT NULL AS accounts`);
  if (!t?.users) return { ready: false, accounts: false, syncedAt: null, ageMinutes: null, users: 0 };
  const [r] = await db.execute<{ syncedAt: string | null; ageMinutes: number | null; users: number }>(sql`
    SELECT to_char(max(synced_at) AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI') AS "syncedAt",
           (extract(epoch FROM now() - max(synced_at)) / 60)::int AS "ageMinutes", count(*)::int AS users
    FROM hub_users`);
  // Un miroir vide ne prouve aucune suppression.
  const users = r?.users ?? 0;
  return { ready: users > 0, accounts: Boolean(t.accounts) && users > 0, syncedAt: r?.syncedAt ?? null, ageMinutes: r?.ageMinutes ?? null, users };
}

export type CheckGroup = { item: string | null; nb: number; last: string | null };
export type CheckSummary = { key: string; total: number; last: string | null; groups: CheckGroup[] };

/** Chaque contrôle avec son nombre de cas, découpé par valeur (la plus fréquente d'abord). */
export async function getCheckSummaries(mirror: HubMirror): Promise<CheckSummary[]> {
  const all = bases(mirror);
  const keys = DATA_CHECKS.map((c) => c.key).filter((k) => mirror.ready || !NEEDS_HUB.has(k));
  const parts = keys.map(
    (k) => sql`SELECT ${k}::text AS "check", b.item, count(*)::int AS nb, to_char(max(b.at), 'YYYY-MM-DD') AS last
               FROM (${all[k]}) b GROUP BY b.item`,
  );
  const rows = await db.execute<{ check: string; item: string | null; nb: number; last: string | null }>(
    sql`${sql.join(parts, sql` UNION ALL `)}`,
  );
  return keys.map((key) => {
    const groups = rows
      .filter((r) => r.check === key)
      .map((r) => ({ item: r.item, nb: r.nb, last: r.last }))
      .sort((a, b) => b.nb - a.nb || (a.item ?? "").localeCompare(b.item ?? "", "fr"));
    const last = groups.reduce<string | null>((m, g) => (g.last && (!m || g.last > m) ? g.last : m), null);
    return { key, total: groups.reduce((s, g) => s + g.nb, 0), last, groups };
  });
}

export type CheckRecord = {
  id: string | null;
  kind: RecordKind | null;
  hubKind: HubKind | null;
  hubId: string | null;
  name: string | null;
  email: string | null;
  detail: string | null;
  at: string | null;
  total: number;
};

/** Fiches d'une valeur d'un contrôle, les plus récentes d'abord, 10 par 10. */
export async function getCheckRecords(key: string, item: string | null, offset: number): Promise<CheckRecord[]> {
  const check = dataCheck(key);
  if (!check?.records) return [];
  const mirror = await getHubMirror();
  if (NEEDS_HUB.has(key) && !mirror.ready) return [];
  const base = bases(mirror)[key];
  if (!base) return [];
  const rows = await db.execute<CheckRecord>(sql`
    SELECT b.rid AS id, b.kind, b.vkind AS "hubKind", b.vid AS "hubId", b.name, b.email, b.detail,
           to_char(b.at, 'YYYY-MM-DD') AS at, count(*) OVER ()::int AS total
    FROM (${base}) b
    WHERE b.item IS NOT DISTINCT FROM ${item}
    ORDER BY b.at DESC NULLS LAST, b.name NULLS LAST, b.rid
    LIMIT ${RECORDS_PAGE} OFFSET ${offset}`);
  return [...rows];
}
