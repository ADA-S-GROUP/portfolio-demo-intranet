import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { displayName } from "@/lib/tickets";
import type { UtmParam } from "@/lib/utm";

/**
 * Valeur d'un paramètre UTM déjà utilisée : sur les fiches People d'Attio (`obj_people`, lu tel quel, sans casse)
 * et dans les liens générés par l'intranet (`utm_links`). `sources` = utm_source avec lesquelles elle a servi (pour
 * proposer d'abord les campagnes de la source choisie). `last` = dernier usage (création du lead ou du lien).
 */
export type UsedValue = { value: string; leads: number; links: number; last: string | null; sources: string[] };
export type UtmUsage = Record<UtmParam, UsedValue[]>;

/** Valeurs proposées par paramètre, les plus récentes d'abord. */
const PER_PARAM = 300;

export async function getUtmUsage(): Promise<UtmUsage> {
  const rows = await db.execute<{ param: UtmParam; value: string; leads: number; links: number; last: string | null; sources: string[] }>(sql`
    WITH t AS (
      SELECT 'lead' AS kind, p.created_at::date AS day,
             p.utm_source::text AS s, p.utm_medium::text AS m, p.utm_campaign::text AS c, p.utm_content::text AS ct, p.utm_term::text AS tm
      FROM obj_people p
      WHERE NOT p.is_deleted
      UNION ALL
      SELECT 'link', (l.created_at AT TIME ZONE 'Europe/Paris')::date, l.utm_source, l.utm_medium, l.utm_campaign, l.utm_content, l.utm_term
      FROM utm_links l
    ), x AS (
      SELECT t.kind, t.day, lower(btrim(t.s)) AS source, v.param, lower(btrim(v.raw)) AS value
      FROM t
      CROSS JOIN LATERAL (VALUES ('utm_source', t.s), ('utm_medium', t.m), ('utm_campaign', t.c), ('utm_content', t.ct), ('utm_term', t.tm)) AS v(param, raw)
    )
    SELECT param, value,
           COUNT(*) FILTER (WHERE kind = 'lead')::int AS leads,
           COUNT(*) FILTER (WHERE kind = 'link')::int AS links,
           to_char(MAX(day), 'YYYY-MM-DD') AS last,
           COALESCE(array_agg(DISTINCT source) FILTER (WHERE source IS NOT NULL AND source NOT IN ('', 'undefined', 'null')), '{}') AS sources
    FROM x
    WHERE value IS NOT NULL AND value NOT IN ('', 'undefined', 'null', '(not set)')
    GROUP BY param, value`);
  const out: UtmUsage = { utm_source: [], utm_medium: [], utm_campaign: [], utm_content: [], utm_term: [] };
  for (const r of rows) out[r.param]?.push({ value: r.value, leads: Number(r.leads), links: Number(r.links), last: r.last, sources: r.sources ?? [] });
  for (const k of Object.keys(out) as UtmParam[]) {
    out[k].sort((a, b) => (b.last ?? "").localeCompare(a.last ?? "") || b.leads - a.leads);
    out[k] = out[k].slice(0, PER_PARAM);
  }
  return out;
}

export type UtmLinkRow = {
  id: string;
  template: string | null;
  destination: string;
  url: string;
  campaign: string;
  source: string;
  medium: string;
  note: string | null;
  createdAt: string;
  author: string | null;
};

/** Derniers liens générés depuis l'intranet. */
export async function getUtmLinks(limit = 60): Promise<UtmLinkRow[]> {
  const l = schema.utmLinks;
  const u = schema.users;
  const rows = await db
    .select({
      id: l.id, template: l.template, destination: l.destination, url: l.url, campaign: l.utmCampaign, source: l.utmSource,
      medium: l.utmMedium, note: l.note, createdAt: l.createdAt, email: u.email, name: u.name,
    })
    .from(l)
    .leftJoin(u, eq(u.id, l.createdBy))
    .orderBy(desc(l.createdAt))
    .limit(limit);
  return rows.map(({ email, name, createdAt, ...r }) => ({
    ...r,
    createdAt: createdAt.toISOString(),
    author: email ? displayName(email, name) : null,
  }));
}

/** Destinations déjà utilisées dans les liens générés, de la plus fréquente à la moins fréquente. */
export async function getUtmDestinations(): Promise<string[]> {
  const rows = await db.execute<{ destination: string }>(sql`
    SELECT destination FROM utm_links GROUP BY destination ORDER BY COUNT(*) DESC, destination LIMIT 30`);
  return [...rows].map((r) => r.destination);
}
