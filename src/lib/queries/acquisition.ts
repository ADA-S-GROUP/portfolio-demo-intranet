import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import type { DashboardFilters } from "@/lib/filters";
import {
  ACC_PROFILE,
  LEAD_INVESTED,
  PAID_ATTRIBUTION,
  funnelConditions,
  getCohorts,
  leadChannelColumn,
  sourceRaw,
  type CohortBase,
  type SourceDim,
  type CohortRow,
} from "./dashboards";

/**
 * Canal d'acquisition d'un lead, dans l'ordre de priorité :
 * 1. l'utm_source (normalisée dans mart_investor_funnel) pour les canaux tracés par lien ;
 * 2. la source déclarée dans Attio (source_trackee_l1 / l2 de la fiche People, alias p) pour le reste.
 * Les valeurs de la nomenclature UTM (`src/lib/utm.ts`, liens du générateur) sont lues brutes sur la fiche People
 * (UTM_SRC / UTM_CAMPAIGN) : meta, google, partenaire + nom du partenaire en tête de campagne, outbound, apporteur,
 * parrainage, newsletter.
 * Modifier la répartition = modifier ce CASE (et CHANNELS pour l'ordre d'affichage).
 */
const UTM_SRC = sql`lower(btrim(p.utm_source::text))`;
const UTM_CAMPAIGN = sql`lower(btrim(p.utm_campaign::text))`;
const CHANNEL = sql`CASE
  WHEN f.utm_source = 'meta_ads' OR p.source_trackee_l2 = 'Ads / Meta' OR ${UTM_SRC} = 'meta' THEN 'Meta'
  WHEN f.utm_source = 'google_ads' OR ${UTM_SRC} = 'google'                                   THEN 'Google Ads'
  WHEN f.utm_source = 'linkedin' OR p.source_trackee_l2 = 'Social / LinkedIn (organique)'   THEN 'LinkedIn'
  WHEN f.utm_source = 'partenaire-a'
    OR (${UTM_SRC} = 'partenaire' AND ${UTM_CAMPAIGN} LIKE 'partenaire-a%')            THEN 'Partenaire A'
  WHEN f.utm_source = 'partenaire-b' OR p.source_trackee_l2 = 'NL tierce / Partenaire B'
    OR (${UTM_SRC} = 'partenaire' AND ${UTM_CAMPAIGN} LIKE 'partenaire-b%')                      THEN 'Partenaire B'
  WHEN p.source_trackee_l1 = 'Outbound' OR ${UTM_SRC} = 'outbound'                     THEN 'Outbound'
  WHEN p.source_trackee_l1 IN ('Bouche-à-oreille', 'Apporteurs / Partenariats')
    OR ${UTM_SRC} IN ('apporteur', 'parrainage')                                              THEN 'Referral'
  WHEN p.source_trackee_l1 = 'Newsletter maison' OR ${UTM_SRC} = 'newsletter'                  THEN 'Newsletter maison'
  ELSE 'Autres'
END`;

/** Ordre d'affichage (= ordre des couleurs). « Autres » toujours en dernier, en gris. */
export const CHANNELS = [
  "Meta",
  "LinkedIn",
  "Google Ads",
  "Partenaire A",
  "Partenaire B",
  "Outbound",
  "Referral",
  "Newsletter maison",
  "Autres",
] as const;

export type ChannelRow = {
  channel: string;
  leads: number;
  hub: number;
  kyc: number;
  clients: number;
  invested: number;
};

/** Total par canal sur la période : leads, étapes atteintes et montant payé à ce jour par ces leads. */
export async function getChannelTotals(f: DashboardFilters): Promise<ChannelRow[]> {
  const rows = await db.execute<ChannelRow>(sql`
    WITH ${ACC_PROFILE}, ${LEAD_INVESTED}
    SELECT ${CHANNEL}                                         AS channel,
           COUNT(*)::int                                      AS leads,
           COUNT(*) FILTER (WHERE f.has_hub_account)::int   AS hub,
           COUNT(*) FILTER (WHERE f.has_kyc)::int             AS kyc,
           COUNT(*) FILTER (WHERE f.is_client)::int           AS clients,
           COALESCE(SUM(pi.amount), 0)::float8                AS invested
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    LEFT JOIN lead_invested pi ON pi.person_id = f.person_id
    WHERE ${funnelConditions(f)}
    GROUP BY 1`);
  const byChannel = new Map([...rows].map((r) => [r.channel, r]));
  return CHANNELS.map(
    (c) => byChannel.get(c) ?? { channel: c, leads: 0, hub: 0, kyc: 0, clients: 0, invested: 0 },
  );
}

export type InvestedReconciliation = {
  /** Toutes les souscriptions payées (= « Collecté » de la Vue globale, depuis le début). */
  collected: number;
  /** Compte absent de tout profil Hub (hub_accounts_many). */
  noProfile: number;
  /** Profil Hub qu'aucune fiche People ne pointe (people.profile_hub). */
  noPerson: number;
  /** Fiche People d'un autre type qu'Investor (hors funnel, donc hors canaux). */
  notInvestor: number;
  /** Rattaché à un lead investisseur, donc réparti entre les canaux. */
  attributed: number;
};

/**
 * D'où vient l'écart entre « Collecté » et la somme investie répartie par canal : chaque souscription payée est suivie
 * compte → profil Hub → fiche People (même attribution que la somme investie), et classée à la première marche où
 * le lien manque. attributed = total de la colonne Somme investie, depuis le début.
 */
export async function getInvestedReconciliation(): Promise<InvestedReconciliation> {
  const rows = await db.execute<InvestedReconciliation>(sql`
    WITH ${ACC_PROFILE}, ${PAID_ATTRIBUTION},
    linked AS (SELECT * FROM paid_attribution)
    SELECT COALESCE(SUM(amount), 0)::float8                                                      AS collected,
           COALESCE(SUM(amount) FILTER (WHERE profile_id IS NULL), 0)::float8                    AS "noProfile",
           COALESCE(SUM(amount) FILTER (WHERE profile_id IS NOT NULL AND person_id IS NULL), 0)::float8 AS "noPerson",
           COALESCE(SUM(amount) FILTER (WHERE person_id IS NOT NULL AND is_investor IS NOT TRUE), 0)::float8 AS "notInvestor",
           COALESCE(SUM(amount) FILTER (WHERE is_investor), 0)::float8                           AS attributed
    FROM linked`);
  return rows[0];
}

export type ChannelPeriodRow = { start: string; label: string; channel: string; leads: number; invested: number };

/** Nouveaux leads par période (semaine ou mois d'entrée) et par canal, et montant payé à ce jour par ces leads. */
export async function getChannelByPeriod(f: DashboardFilters): Promise<ChannelPeriodRow[]> {
  const start = f.granularity === "month" ? sql`f.cohort_month` : sql`f.cohort_week`;
  const label = f.granularity === "month" ? sql`to_char(${start}, 'YYYY-MM')` : sql`to_char(${start}, 'IYYY-"W"IW')`;
  const rows = await db.execute<ChannelPeriodRow>(sql`
    WITH ${ACC_PROFILE}, ${LEAD_INVESTED}
    SELECT to_char(${start}, 'YYYY-MM-DD') AS start, ${label} AS label, ${CHANNEL} AS channel, COUNT(*)::int AS leads,
           COALESCE(SUM(pi.amount), 0)::float8 AS invested
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    LEFT JOIN lead_invested pi ON pi.person_id = f.person_id
    WHERE ${funnelConditions(f)}
    GROUP BY 1, 2, 3
    ORDER BY 1`);
  return [...rows];
}

export type CohortChannelRow = CohortRow & { channel: string };

/** Cohortes (même calcul que la Vue cohortes) détaillées par canal d'acquisition : sert à expliquer les alertes. */
export async function getCohortChannels(f: DashboardFilters, base: CohortBase): Promise<CohortChannelRow[]> {
  return (await getCohorts(f, base, CHANNEL)) as CohortChannelRow[];
}

export type ChannelSourceRow = {
  utmSource: string | null;
  l1: string | null;
  l2: string | null;
  leads: number;
  hub: number;
  kyc: number;
  clients: number;
  invested: number;
};
export type ChannelLead = {
  id: string;
  name: string;
  created: string;
  utmSource: string | null;
  l1: string | null;
  l2: string | null;
  hub: boolean;
  kyc: boolean;
  client: boolean;
};
/** Plafond de la liste des leads d'un canal. */
export const CHANNEL_LEADS_MAX = 300;

/**
 * Zoom sur un canal : ses leads regroupés par valeurs brutes (utm_source, source trackée L1 / L2), du plus gros
 * groupe au plus petit, pour voir ce qu'il contient (et ce qu'il faudrait ajouter au CASE pour en faire un canal).
 */
export async function getChannelSources(f: DashboardFilters, channel: string): Promise<ChannelSourceRow[]> {
  const rows = await db.execute<ChannelSourceRow>(sql`
    WITH ${ACC_PROFILE}, ${LEAD_INVESTED}
    SELECT NULLIF(btrim(f.utm_source), '') AS "utmSource", ${sourceRaw("l1")} AS l1, ${sourceRaw("l2")} AS l2,
           COUNT(*)::int AS leads,
           COUNT(*) FILTER (WHERE f.has_hub_account)::int AS hub,
           COUNT(*) FILTER (WHERE f.has_kyc)::int AS kyc,
           COUNT(*) FILTER (WHERE f.is_client)::int AS clients,
           COALESCE(SUM(pi.amount), 0)::float8 AS invested
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    LEFT JOIN lead_invested pi ON pi.person_id = f.person_id
    WHERE ${funnelConditions(f)} AND ${CHANNEL} = ${channel}
    GROUP BY 1, 2, 3
    ORDER BY leads DESC, 1, 2, 3`);
  return [...rows];
}

/** Les leads d'un canal (les plus récents d'abord, CHANNEL_LEADS_MAX au plus), avec leurs sources brutes. */
export async function getChannelLeads(f: DashboardFilters, channel: string): Promise<ChannelLead[]> {
  const rows = await db.execute<ChannelLead>(sql`
    SELECT f.person_id::text AS id, COALESCE(NULLIF(btrim(p.full_name), ''), p.email_address, '(sans nom)') AS name,
           to_char(f.created_at, 'YYYY-MM-DD') AS created,
           NULLIF(btrim(f.utm_source), '') AS "utmSource", ${sourceRaw("l1")} AS l1, ${sourceRaw("l2")} AS l2,
           COALESCE(f.has_hub_account, false) AS hub, COALESCE(f.has_kyc, false) AS kyc,
           COALESCE(f.is_client, false) AS client
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    WHERE ${funnelConditions(f)} AND ${CHANNEL} = ${channel}
    ORDER BY f.created_at DESC NULLS LAST
    LIMIT ${CHANNEL_LEADS_MAX}`);
  return [...rows];
}

/* ───────────────────────── Sources déclarées dans Attio ───────────────────────── */

/** Une valeur d'une source et son nombre de leads ; null = non renseignée. */
export type SplitRow = { value: string | null; leads: number };
/** rows : la période ; order : les valeurs de la plus fréquente à la moins fréquente depuis le début (fixe les couleurs). */
export type Split = { rows: SplitRow[]; order: string[] };
export type SourceSplits = { l1: Split; l2: Split; channel: Split | null };

/**
 * Répartition des leads de la période selon trois champs d'Attio, sans passer par l'utm_source : source trackée
 * niveau 1, niveau 2, et lead channel (null tant que la colonne n'existe pas). Du plus gros au plus petit. L'ordre
 * « depuis le début » sert à donner à chaque valeur une couleur qui ne change pas avec la période.
 */
export async function getSourceSplits(f: DashboardFilters): Promise<SourceSplits> {
  const col = await leadChannelColumn();
  const query = (ff: DashboardFilters) => {
    const part = (dim: SourceDim) => sql`
      SELECT ${dim}::text AS dim, ${sourceRaw(dim)} AS value, COUNT(*)::int AS leads
      FROM mart_investor_funnel f
      LEFT JOIN obj_people p ON p.record_id = f.person_id
      WHERE ${funnelConditions(ff)} AND lower(p.person_type) = 'investor'
      GROUP BY 2`;
    const parts = [part("l1"), part("l2")];
    if (col) parts.push(part("channel"));
    return db.execute<SplitRow & { dim: string }>(sql`${sql.join(parts, sql` UNION ALL `)} ORDER BY 3 DESC, 2`);
  };
  const [period, all] = await Promise.all([query(f), f.from || f.to ? query({ ...f, from: null, to: null }) : null]);
  const of = (dim: string): Split => ({
    rows: [...period].filter((r) => r.dim === dim).map(({ value, leads }) => ({ value, leads: Number(leads) })),
    order: [...(all ?? period)].filter((r) => r.dim === dim && r.value != null).map((r) => r.value!),
  });
  return { l1: of("l1"), l2: of("l2"), channel: col ? of("channel") : null };
}

/**
 * Lead source d'Attio (obj_people.lead_source : Google, Linkedin, Chat IA, Referral…), si l'ETL n8n la synchronise.
 * Sa présence est vérifiée une fois (seule la présence est mise en cache) : sans la colonne, elle reste vide.
 */
const LEAD_SOURCE_COLUMN = "lead_source";
let hasLeadSource = false;
async function leadSourceExpr(): Promise<SQL> {
  if (!hasLeadSource) {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_people' AND column_name = ${LEAD_SOURCE_COLUMN}`);
    hasLeadSource = !!r[0]?.n;
  }
  return hasLeadSource ? sql`NULLIF(btrim(p.${sql.identifier(LEAD_SOURCE_COLUMN)}::text), '')` : sql`NULL::text`;
}

/** Investisseur d'après la fiche People (à jour), pas la photo du mart : seuls les investisseurs se qualifient. */
const INVESTOR_LIVE = sql`lower(p.person_type) = 'investor'`;

/** Valeur « à définir » d'une source (choix « À définir » d'Attio, avec ou sans accent). */
const toDefine = (v: SQL) => sql`(${v} ~* '^\\s*[aàÀ] d[ée]finir')`;
/** Source vide ou « à définir » : ce qu'il reste à qualifier. */
const toQualify = (dim: SourceDim) => sql`(${sourceRaw(dim)} IS NULL OR ${toDefine(sourceRaw(dim))})`;

/** Ce qu'il reste à qualifier : champ vide, valeur « À définir », ou les deux (null). */
export type QualifyCase = "vide" | "adefinir" | null;
const qualifyCondition = (dim: SourceDim, cas: QualifyCase) =>
  cas === "vide" ? sql`(${sourceRaw(dim)} IS NULL)` : cas === "adefinir" ? toDefine(sourceRaw(dim)) : toQualify(dim);

/** Leads dont le niveau 2 est qualifié mais pas le niveau 1, et l'inverse : saisies à reprendre dans Attio. */
export async function getSourceMismatch(f: DashboardFilters): Promise<{ l1Only: number; l2Only: number }> {
  const rows = await db.execute<{ l1Only: number; l2Only: number }>(sql`
    SELECT COUNT(*) FILTER (WHERE ${toQualify("l1")} AND NOT ${toQualify("l2")})::int AS "l2Only",
           COUNT(*) FILTER (WHERE ${toQualify("l2")} AND NOT ${toQualify("l1")})::int AS "l1Only"
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    WHERE ${funnelConditions(f)} AND ${INVESTOR_LIVE}`);
  return rows[0] ?? { l1Only: 0, l2Only: 0 };
}

/** Une colonne du tableau des combinaisons de sources. */
export type ComboColumn = { key: string; label: string };
/** Une valeur du détail d'une combinaison (lead support, source trackée…) et son effectif. */
export type ComboDetail = { values: (string | null)[]; leads: number };
export type SourceCombos = {
  columns: ComboColumn[]; // signaux d'entrée, dans l'ordre d'affichage : ce qui définit un groupe
  /** Colonnes du détail déroulable : valeurs actuellement assignées dans Attio pour les leads du groupe. */
  detailColumns: ComboColumn[];
  /** values dans l'ordre de `columns` ; null = vide. details : sous-groupes du plus gros au plus petit. */
  rows: { values: (string | null)[]; leads: number; details: ComboDetail[] }[];
  /** Leads à qualifier au total, et nombre de combinaisons distinctes (rows en montre COMBOS_MAX au plus). */
  total: number;
  groups: number;
};
/** Plafond du nombre de combinaisons affichées. */
export const COMBOS_MAX = 500;

/**
 * Leads à qualifier sur une source (vide, « à définir » ou les deux selon `cas`) regroupés par combinaison des 8 signaux d'entrée : les 5 utm,
 * les 2 sources déclarées et la lead source. Du groupe le plus gros au plus petit : une valeur trouvée pour un groupe se reporte
 * d'un coup sur tous ses leads dans Attio. Chaque groupe se déplie sur ce qui est assigné aujourd'hui (lead support,
 * source trackée niv. 1 et 2, lead channel). Tout est lu sur la fiche People (à jour dès la synchro n8n), comme les anneaux.
 */
export async function getSourceCombos(f: DashboardFilters, dim: SourceDim, cas: QualifyCase = null): Promise<SourceCombos> {
  const channelCol = await leadChannelColumn();
  if (dim === "channel" && !channelCol) return { columns: [], detailColumns: [], rows: [], total: 0, groups: 0 };
  const people = (c: string) => sql`NULLIF(btrim(p.${sql.identifier(c)}::text), '')`;
  const leadSource = await leadSourceExpr();
  const defs: { key: string; label: string; expr: SQL }[] = [
    { key: "utm_source", label: "utm_source", expr: people("utm_source") },
    { key: "utm_medium", label: "utm_medium", expr: people("utm_medium") },
    { key: "utm_campaign", label: "utm_campaign", expr: people("utm_campaign") },
    { key: "utm_content", label: "utm_content", expr: people("utm_content") },
    { key: "utm_term", label: "utm_term", expr: people("utm_term") },
    { key: "declaredL1", label: "Source déclarée (niv. 1)", expr: people("source_declaree_l1") },
    { key: "declaredL2", label: "Source déclarée (niv. 2)", expr: people("source_declaree_l2") },
    { key: "lead_source", label: "Lead source", expr: leadSource },
  ];
  const detailDefs: { key: string; label: string; expr: SQL }[] = [
    { key: "lead_support", label: "Lead support", expr: people("lead_support") },
    { key: "trackedL1", label: "Source trackée (niv. 1)", expr: sourceRaw("l1") },
    { key: "trackedL2", label: "Source trackée (niv. 2)", expr: sourceRaw("l2") },
    { key: "lead_channel", label: "Lead channel", expr: channelCol ? sourceRaw("channel") : sql`NULL::text` },
  ];
  const all = [...defs, ...detailDefs];
  const select = sql.join(all.map((d, i) => sql`${d.expr} AS ${sql.identifier(`c${i}`)}`), sql`, `);
  const group = sql.join(all.map((_, i) => sql.raw(String(i + 1))), sql`, `);
  const rows = await db.execute<Record<string, string | null> & { leads: number }>(sql`
    SELECT ${select}, COUNT(*)::int AS leads
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    WHERE ${funnelConditions(f)} AND ${INVESTOR_LIVE} AND ${qualifyCondition(dim, cas)}
    GROUP BY ${group}`);
  // Regroupement sur les 8 signaux d'entrée ; le détail garde les valeurs actuelles d'Attio.
  const groups = new Map<string, { values: (string | null)[]; leads: number; details: ComboDetail[] }>();
  for (const r of rows) {
    const values = defs.map((_, i) => r[`c${i}`] ?? null);
    const key = JSON.stringify(values);
    const g = groups.get(key) ?? { values, leads: 0, details: [] };
    const n = Number(r.leads);
    g.leads += n;
    g.details.push({ values: detailDefs.map((_, i) => r[`c${defs.length + i}`] ?? null), leads: n });
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.leads - a.leads);
  for (const g of sorted) g.details.sort((a, b) => b.leads - a.leads);
  return {
    columns: defs.map(({ key, label }) => ({ key, label })),
    detailColumns: detailDefs.map(({ key, label }) => ({ key, label })),
    rows: sorted.slice(0, COMBOS_MAX),
    total: sorted.reduce((t, g) => t + g.leads, 0),
    groups: sorted.length,
  };
}

/** Un lead à qualifier, avec tous ses signaux : une ligne de l'export pour analyse. */
export type QualifyLead = {
  record_id: string;
  nom: string;
  entre_le: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  source_declaree_l1: string | null;
  source_declaree_l2: string | null;
  lead_source: string | null;
  lead_support: string | null;
  source_trackee_l1: string | null;
  source_trackee_l2: string | null;
  lead_channel: string | null;
  etape: string;
};
/** Plafond de l'export (lignes). */
export const QUALIFY_EXPORT_MAX = 5000;

/**
 * Leads à qualifier (mêmes règles que getSourceCombos), un par ligne, du plus récent au plus ancien : de quoi faire
 * reconstituer leur source par Claude à partir de tous les signaux. Pas d'email ni de téléphone : le nom et l'identifiant
 * Attio suffisent à reporter le résultat.
 */
export async function getQualifyExport(f: DashboardFilters, dim: SourceDim, cas: QualifyCase = null): Promise<QualifyLead[]> {
  const channelCol = await leadChannelColumn();
  const people = (c: string) => sql`NULLIF(btrim(p.${sql.identifier(c)}::text), '')`;
  const rows = await db.execute<QualifyLead>(sql`
    SELECT f.person_id::text AS record_id,
           COALESCE(NULLIF(btrim(p.full_name), ''), '(sans nom)') AS nom,
           to_char(f.created_at, 'YYYY-MM-DD') AS entre_le,
           ${people("utm_source")} AS utm_source, ${people("utm_medium")} AS utm_medium,
           ${people("utm_campaign")} AS utm_campaign, ${people("utm_content")} AS utm_content, ${people("utm_term")} AS utm_term,
           ${people("source_declaree_l1")} AS source_declaree_l1, ${people("source_declaree_l2")} AS source_declaree_l2,
           ${await leadSourceExpr()} AS lead_source, ${people("lead_support")} AS lead_support,
           ${sourceRaw("l1")} AS source_trackee_l1, ${sourceRaw("l2")} AS source_trackee_l2,
           ${channelCol ? sourceRaw("channel") : sql`NULL::text`} AS lead_channel,
           CASE WHEN f.is_client THEN 'Client' WHEN f.has_kyc THEN 'KYC' WHEN f.has_hub_account THEN 'Compte Hub'
                WHEN f.has_r1 THEN 'R1' WHEN f.has_r0 THEN 'R0' ELSE 'Lead' END AS etape
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    WHERE ${funnelConditions(f)} AND ${INVESTOR_LIVE} AND ${qualifyCondition(dim, cas)}
    ORDER BY f.created_at DESC NULLS LAST
    LIMIT ${QUALIFY_EXPORT_MAX}`);
  return [...rows];
}

/**
 * Valeurs de source trackée déjà utilisées (niv. 1 › niv. 2, hors vide et « à définir »), de la plus fréquente à la moins
 * fréquente, sur tous les investisseurs : le vocabulaire que Claude doit utiliser pour proposer une source.
 */
export async function getTrackedVocabulary(): Promise<{ l1: string; l2: string | null; leads: number }[]> {
  const rows = await db.execute<{ l1: string; l2: string | null; leads: number }>(sql`
    SELECT ${sourceRaw("l1")} AS l1, CASE WHEN ${toDefine(sourceRaw("l2"))} THEN NULL ELSE ${sourceRaw("l2")} END AS l2,
           COUNT(*)::int AS leads
    FROM mart_investor_funnel f
    LEFT JOIN obj_people p ON p.record_id = f.person_id
    WHERE ${INVESTOR_LIVE} AND NOT ${toQualify("l1")}
    GROUP BY 1, 2
    ORDER BY 3 DESC`);
  return [...rows];
}

/* ───────────────────────── Acquisition payante ───────────────────────── */

// Rendez-vous = R1 (input_date_r1 : rendez-vous complet, présentation de la maison, onboarding Hub).
// R0 (input_date_r0) n'est qu'un premier contact : il n'est pas compté comme rendez-vous.

/** Plateformes payantes : clé obj_ad_spend_daily.platform → canal affiché (mêmes libellés que CHANNEL). */
export const PAID_PLATFORMS = [
  { platform: "meta_ads", channel: "Meta" },
  { platform: "google_ads", channel: "Google Ads" },
  { platform: "linkedin", channel: "LinkedIn" },
] as const;

/**
 * Plateforme payante d'un lead : lien tracé (utm_source) ou source Attio « Ads / Meta ».
 * Volontairement plus strict que CHANNEL : le LinkedIn organique (utm_source partagé) n'est pas compté comme payant.
 */
export const PAID_PLATFORM_OF_LEAD = sql`CASE
  WHEN f.utm_source = 'meta_ads' OR p.source_trackee_l2 = 'Ads / Meta' OR ${UTM_SRC} = 'meta' THEN 'meta_ads'
  WHEN f.utm_source = 'google_ads' OR ${UTM_SRC} = 'google' THEN 'google_ads'
  WHEN f.utm_source = 'linkedin' AND p.source_trackee_l2 IS DISTINCT FROM 'Social / LinkedIn (organique)' THEN 'linkedin'
END`;

/** Filtre de dates appliqué aux dépenses (jour de diffusion). */
function spendDates(f: DashboardFilters): SQL {
  const c: SQL[] = [sql`TRUE`];
  if (f.from) c.push(sql`date >= ${f.from}::date`);
  if (f.to) c.push(sql`date <= ${f.to}::date`);
  return sql.join(c, sql` AND `);
}

/**
 * Colonne UTM d'un lead (obj_people, brut Attio), si l'ETL la synchronise : utm_campaign rattache le lead à sa
 * campagne, utm_content à sa publicité. Sans la colonne, le rattachement est simplement vide ; seule la présence est
 * mise en cache, pour la prendre en compte dès que l'ETL l'ajoute.
 */
const UTM_COLUMNS = { utm_campaign: sql`p.utm_campaign`, utm_content: sql`p.utm_content` } as const;
const presentUtm = new Set<keyof typeof UTM_COLUMNS>();
async function leadUtm(column: keyof typeof UTM_COLUMNS): Promise<SQL> {
  if (!presentUtm.has(column)) {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'obj_people' AND column_name = ${column}`);
    if (r[0]?.n) presentUtm.add(column);
  }
  return presentUtm.has(column) ? UTM_COLUMNS[column] : sql`NULL::text`;
}

/**
 * Leads des canaux payants, comptés à partir du premier jour de dépense de leur plateforme sur la période :
 * sans cela, les leads antérieurs au début de l'export feraient baisser les coûts.
 */
async function paidLeads(f: DashboardFilters): Promise<SQL> {
  const [utmCampaign, utmContent] = await Promise.all([leadUtm("utm_campaign"), leadUtm("utm_content")]);
  return sql`
    ${ACC_PROFILE},
    ${LEAD_INVESTED},
    first_spend AS (
      SELECT platform, MIN(date) AS first_day FROM obj_ad_spend_daily WHERE ${spendDates(f)} GROUP BY 1
    ),
    paid_leads AS (
      SELECT fs.platform, f.created_at, f.cohort_week, f.cohort_month, f.has_r1, f.has_hub_account, f.has_kyc, f.is_client,
             COALESCE(pi.amount, 0) AS invested,
             lower(btrim(${utmCampaign})) AS utm_campaign, lower(btrim(${utmContent})) AS utm_content
      FROM mart_investor_funnel f
      LEFT JOIN obj_people p ON p.record_id = f.person_id
      LEFT JOIN lead_invested pi ON pi.person_id = f.person_id
      JOIN first_spend fs ON fs.platform = ${PAID_PLATFORM_OF_LEAD} AND f.created_at >= fs.first_day
      WHERE ${funnelConditions(f)}
    )`;
}

export type PaidTotals = {
  platform: string;
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
  rdv: number;
  /** Comptes Hub ouverts (étape ≥ Hub du cycle de vie Attio). */
  hub: number;
  kyc: number;
  clients: number;
  invested: number;
};

/** Totaux par plateforme sur la période : dépense et résultats CRM (leads, rendez-vous R1, KYC, clients, collecte). */
export async function getPaidTotals(f: DashboardFilters): Promise<PaidTotals[]> {
  const rows = await db.execute<PaidTotals>(sql`
    WITH ${await paidLeads(f)},
    s AS (
      SELECT platform, SUM(spend_eur) AS spend, COALESCE(SUM(impressions), 0) AS impressions, COALESCE(SUM(clicks), 0) AS clicks
      FROM obj_ad_spend_daily WHERE ${spendDates(f)} GROUP BY 1
    ),
    l AS (
      SELECT platform, COUNT(*) AS leads, COUNT(*) FILTER (WHERE has_r1) AS rdv,
             COUNT(*) FILTER (WHERE has_hub_account) AS hub, COUNT(*) FILTER (WHERE has_kyc) AS kyc,
             COUNT(*) FILTER (WHERE is_client) AS clients, SUM(invested) AS invested
      FROM paid_leads GROUP BY 1
    )
    SELECT s.platform, s.spend::float8 AS spend, s.impressions::float8 AS impressions, s.clicks::float8 AS clicks,
           COALESCE(l.leads, 0)::int AS leads, COALESCE(l.rdv, 0)::int AS rdv, COALESCE(l.hub, 0)::int AS hub,
           COALESCE(l.kyc, 0)::int AS kyc, COALESCE(l.clients, 0)::int AS clients, COALESCE(l.invested, 0)::float8 AS invested
    FROM s LEFT JOIN l USING (platform)`);
  return [...rows];
}

export type CampaignPerf = PaidTotals & {
  campaignId: string | null;
  campaign: string;
  platformLeads: number;
  lastDay: string | null;
  /** Leads rattachés par approximation (valeur fixe d'un ancien lien, pas l'identifiant ni le nom exact). */
  approx: number;
};

/**
 * Performance par campagne. Un lead est rattaché à une campagne quand son utm_campaign vaut (sans casse)
 * l'identifiant ou le nom de la campagne ou de l'un de ses ensembles (LinkedIn : campaign sous le campaign group).
 * Correspondance exacte par ordre de priorité (identifiant, nom de campagne, identifiant puis nom d'ensemble) ;
 * une valeur qui désigne plusieurs campagnes n'est pas tranchée arbitrairement mais passe au rattachement approchant.
 * Rattachement approchant, pour les anciens liens à valeur fixe (ex. « brand », « private-equity ») : la valeur est un
 * segment du nom d'une campagne qui diffusait à la date du lead (à 7 jours près) ; la plus proche dans le temps l'emporte.
 * Les leads payants sans correspondance forment une ligne « non rattachés » par plateforme (campaignId null).
 */
export async function getCampaignPerformance(f: DashboardFilters): Promise<CampaignPerf[]> {
  const rows = await db.execute<CampaignPerf>(sql`
    WITH ${await paidLeads(f)},
    s AS (
      SELECT platform, campaign_id, MAX(campaign_name) AS name, SUM(spend_eur) AS spend,
             COALESCE(SUM(impressions), 0) AS impressions, COALESCE(SUM(clicks), 0) AS clicks,
             COALESCE(SUM(platform_leads), 0) AS platform_leads, MAX(date) AS last_day
      FROM obj_ad_spend_daily WHERE ${spendDates(f)} GROUP BY 1, 2
    ),
    candidates AS (
      SELECT DISTINCT platform, campaign_id, lower(btrim(x)) AS key, prio
      FROM obj_ad_spend_daily
      CROSS JOIN LATERAL (VALUES (campaign_id, 1), (campaign_name, 2), (NULLIF(adset_id, ''), 3), (adset_name, 4)) v(x, prio)
      WHERE x IS NOT NULL AND btrim(x) <> ''
    ),
    best AS (SELECT platform, key, MIN(prio) AS prio FROM candidates GROUP BY 1, 2),
    k AS (
      SELECT c.platform, c.key, MIN(c.campaign_id) AS campaign_id
      FROM candidates c JOIN best b USING (platform, key, prio)
      GROUP BY 1, 2
      HAVING COUNT(DISTINCT c.campaign_id) = 1
    ),
    names AS (
      SELECT platform, campaign_id, MAX(campaign_name) AS name, MIN(date) AS d0, MAX(date) AS d1,
             '-' || regexp_replace(lower(MAX(campaign_name)), '[^a-z0-9]+', '-', 'g') || '-' AS slug
      FROM obj_ad_spend_daily GROUP BY 1, 2
    ),
    l AS (
      SELECT l.platform, COALESCE(k.campaign_id, near.campaign_id) AS campaign_id, COUNT(*) AS leads,
             COUNT(*) FILTER (WHERE l.has_r1) AS rdv, COUNT(*) FILTER (WHERE l.has_hub_account) AS hub,
             COUNT(*) FILTER (WHERE l.has_kyc) AS kyc,
             COUNT(*) FILTER (WHERE l.is_client) AS clients, SUM(l.invested) AS invested,
             COUNT(*) FILTER (WHERE k.campaign_id IS NULL AND near.campaign_id IS NOT NULL) AS approx
      FROM paid_leads l
      LEFT JOIN k ON k.platform = l.platform AND k.key = l.utm_campaign
      LEFT JOIN LATERAL (
        SELECT n.campaign_id FROM names n
        WHERE k.campaign_id IS NULL AND n.platform = l.platform AND length(l.utm_campaign) >= 4
          AND l.utm_campaign !~ '^[0-9]+$'
          AND n.slug LIKE '%-' || regexp_replace(l.utm_campaign, '[^a-z0-9]+', '-', 'g') || '-%'
          AND l.created_at::date BETWEEN n.d0 - 1 AND n.d1 + 7
        ORDER BY abs(l.created_at::date - n.d0)
        LIMIT 1
      ) near ON TRUE
      GROUP BY 1, 2
    )
    SELECT COALESCE(s.platform, l.platform) AS platform,
           COALESCE(s.campaign_id, l.campaign_id) AS "campaignId",
           COALESCE(s.name, n.name, COALESCE(s.campaign_id, l.campaign_id), '') AS campaign,
           COALESCE(s.spend, 0)::float8 AS spend, COALESCE(s.impressions, 0)::float8 AS impressions,
           COALESCE(s.clicks, 0)::float8 AS clicks, COALESCE(s.platform_leads, 0)::float8 AS "platformLeads",
           to_char(s.last_day, 'YYYY-MM-DD') AS "lastDay",
           COALESCE(l.leads, 0)::int AS leads, COALESCE(l.rdv, 0)::int AS rdv, COALESCE(l.hub, 0)::int AS hub,
           COALESCE(l.kyc, 0)::int AS kyc, COALESCE(l.clients, 0)::int AS clients, COALESCE(l.invested, 0)::float8 AS invested,
           COALESCE(l.approx, 0)::int AS approx
    FROM s
    FULL JOIN l ON l.platform = s.platform AND l.campaign_id = s.campaign_id
    LEFT JOIN names n ON n.platform = COALESCE(s.platform, l.platform) AND n.campaign_id = l.campaign_id`);
  return [...rows];
}

export type AdPerf = Omit<PaidTotals, "platform" | "hub"> & {
  platform: string;
  adId: string;
  campaign: string;
  adset: string;
  ad: string;
  platformLeads: number;
};

/**
 * Publicités de la période : chiffres déclarés par les plateformes (dépense, impressions, clics, leads plateforme)
 * et résultats CRM des leads rattachés par utm_content = identifiant ou nom exact de la publicité (sans casse).
 * Une valeur qui désigne plusieurs publicités n'est pas rattachée. Les lignes « niveau campagne » (ad_id vide,
 * ex. Performance Max) n'ont pas de rattachement possible.
 */
export async function getAdPerformance(f: DashboardFilters): Promise<AdPerf[]> {
  const rows = await db.execute<AdPerf>(sql`
    WITH ${await paidLeads(f)},
    ads AS (
      SELECT platform, campaign_id, adset_id, ad_id,
             COALESCE(MAX(campaign_name), campaign_id) AS campaign,
             COALESCE(MAX(adset_name), NULLIF(adset_id, ''), '–') AS adset,
             COALESCE(NULLIF(MAX(ad_name), ''), CASE WHEN ad_id = '' THEN 'Toute la campagne' ELSE 'Annonce ' || ad_id END) AS ad,
             SUM(spend_eur) AS spend, COALESCE(SUM(impressions), 0) AS impressions,
             COALESCE(SUM(clicks), 0) AS clicks, COALESCE(SUM(platform_leads), 0) AS platform_leads
      FROM obj_ad_spend_daily WHERE ${spendDates(f)}
      GROUP BY platform, campaign_id, adset_id, ad_id
    ),
    keys AS (
      SELECT DISTINCT platform, ad_id, lower(btrim(x)) AS key
      FROM obj_ad_spend_daily CROSS JOIN LATERAL (VALUES (NULLIF(ad_id, '')), (ad_name)) v(x)
      WHERE ad_id <> '' AND x IS NOT NULL AND btrim(x) <> ''
    ),
    k AS (SELECT platform, key, MIN(ad_id) AS ad_id FROM keys GROUP BY 1, 2 HAVING COUNT(DISTINCT ad_id) = 1),
    l AS (
      SELECT l.platform, k.ad_id, COUNT(*) AS leads, COUNT(*) FILTER (WHERE l.has_r1) AS rdv,
             COUNT(*) FILTER (WHERE l.has_kyc) AS kyc, COUNT(*) FILTER (WHERE l.is_client) AS clients, SUM(l.invested) AS invested
      FROM paid_leads l JOIN k ON k.platform = l.platform AND k.key = l.utm_content
      GROUP BY 1, 2
    )
    SELECT a.platform, a.ad_id AS "adId", a.campaign, a.adset, a.ad,
           a.spend::float8 AS spend, a.impressions::float8 AS impressions, a.clicks::float8 AS clicks,
           a.platform_leads::float8 AS "platformLeads",
           COALESCE(l.leads, 0)::int AS leads, COALESCE(l.rdv, 0)::int AS rdv, COALESCE(l.kyc, 0)::int AS kyc,
           COALESCE(l.clients, 0)::int AS clients, COALESCE(l.invested, 0)::float8 AS invested
    FROM ads a LEFT JOIN l ON l.platform = a.platform AND l.ad_id = a.ad_id AND a.ad_id <> ''
    WHERE a.spend > 0 OR l.leads > 0`);
  return [...rows];
}

export type SyncRow = { platform: string; lastSync: string; lastDay: string };

/** Dernier envoi de l'agence et dernier jour de diffusion reçu, par plateforme. */
export async function getAdSpendSync(): Promise<SyncRow[]> {
  const rows = await db.execute<SyncRow>(sql`
    SELECT platform,
           to_char(MAX(synced_at) AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI') AS "lastSync",
           to_char(MAX(date), 'DD/MM/YYYY') AS "lastDay"
    FROM obj_ad_spend_daily GROUP BY 1 ORDER BY 1`);
  return [...rows];
}

export type SpendMonthRow = { month: string; platform: string; spend: number; days: number };

/** Dépense par mois et par plateforme sur la période, avec le nombre de jours de diffusion. */
export async function getPaidSpendByMonth(f: DashboardFilters): Promise<SpendMonthRow[]> {
  const rows = await db.execute<SpendMonthRow>(sql`
    SELECT to_char(date, 'YYYY-MM') AS month, platform, SUM(spend_eur)::float8 AS spend,
           COUNT(DISTINCT date) FILTER (WHERE spend_eur > 0)::int AS days
    FROM obj_ad_spend_daily WHERE ${spendDates(f)}
    GROUP BY 1, 2 ORDER BY 1 DESC, 2`);
  return [...rows];
}
