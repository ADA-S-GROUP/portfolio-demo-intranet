import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { ERRORS_BEFORE_DAYS, addDays, type ActionItem } from "@/lib/actionLog";
import { systemsOf, type Level } from "@/lib/stack";

/**
 * Requêtes de « Stack & erreurs » : table `error_logs`, écrite par les workflows (n8n, scripts) et jamais par l'app.
 * Un jour = `log_day` (posé par la base). Volume = somme de `occurrences` (un même warning ne crée qu'une ligne par
 * jour, les répétitions incrémentent `occurrences`). Les `info` ne comptent jamais comme des erreurs.
 */

export type ErrorFilters = {
  from: string; // AAAA-MM-JJ inclus
  to: string; // AAAA-MM-JJ inclus
  tools: string[]; // clés de STACK : élargies aux systèmes qui les concernent
  systems: string[];
  levels: Level[]; // vide = critical + error + warning
  codes: string[];
  workflows: string[];
  q: string | null; // recherche dans message, code, entité, workflow, exécution
};

let tableChecked: boolean | null = null;
/** La table est créée hors de l'app : tant qu'elle n'existe pas, la page l'explique au lieu de planter. */
export async function hasErrorLogs(): Promise<boolean> {
  if (!tableChecked) {
    const r = await db.execute<{ ok: boolean }>(sql`SELECT to_regclass('public.error_logs') IS NOT NULL AS ok`);
    tableChecked = Boolean(r[0]?.ok) || null;
  }
  return Boolean(tableChecked);
}

const SEVERITY = sql`CASE level WHEN 'critical' THEN 4 WHEN 'error' THEN 3 WHEN 'warning' THEN 2 ELSE 1 END`;
const inList = (col: SQL, values: string[]) => sql`${col} IN (${sql.join(values.map((v) => sql`${v}`), sql`, `)})`;
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function conditions(f: ErrorFilters, allSystems: string[], opts: { period?: boolean } = {}): SQL {
  const c: SQL[] = [];
  if (opts.period !== false) c.push(sql`log_day BETWEEN ${f.from}::date AND ${f.to}::date`);
  c.push(f.levels.length ? inList(sql`level`, f.levels) : sql`level <> 'info'`);
  if (f.tools.length) {
    const s = [...new Set(f.tools.flatMap((t) => systemsOf(t, allSystems)))];
    c.push(s.length ? inList(sql`system`, s) : sql`FALSE`);
  }
  if (f.systems.length) c.push(inList(sql`system`, f.systems));
  if (f.codes.length) c.push(inList(sql`COALESCE(code, '')`, f.codes));
  if (f.workflows.length) c.push(inList(sql`COALESCE(source_workflow, '')`, f.workflows));
  if (f.q) {
    const p = like(f.q);
    c.push(sql`(message ILIKE ${p} OR code ILIKE ${p} OR entity_id ILIKE ${p} OR source_workflow ILIKE ${p} OR execution_id ILIKE ${p})`);
  }
  return sql.join(c, sql` AND `);
}

export type FilterOptions = { systems: string[]; codes: string[]; workflows: string[] };

/** Valeurs proposées dans les filtres : tout ce qui a été logué sur un an. */
export async function getErrorFilterOptions(): Promise<FilterOptions> {
  const rows = await db.execute<{ kind: string; value: string }>(sql`
    SELECT 'system' AS kind, system AS value FROM error_logs WHERE log_day >= CURRENT_DATE - 365 GROUP BY system
    UNION ALL
    SELECT 'code', code FROM error_logs WHERE log_day >= CURRENT_DATE - 365 AND code IS NOT NULL AND code <> '' GROUP BY code
    UNION ALL
    SELECT 'workflow', source_workflow FROM error_logs
    WHERE log_day >= CURRENT_DATE - 365 AND source_workflow IS NOT NULL AND source_workflow <> '' GROUP BY source_workflow`);
  const pick = (k: string) => rows.filter((r) => r.kind === k).map((r) => r.value).sort((a, b) => a.localeCompare(b, "fr"));
  return { systems: pick("system"), codes: pick("code"), workflows: pick("workflow") };
}

export type SystemHealth = {
  system: string;
  critical: number; // 7 derniers jours (aujourd'hui compris)
  error: number;
  warning: number;
  prev: number; // critical + error + warning des 7 jours d'avant
  last24h: number; // critical + error vus depuis 24 h
  lastSeen: string | null;
};

/** État de chaque système sur 7 jours glissants, face aux 7 jours d'avant (cartes de la stack). */
export async function getSystemHealth(): Promise<SystemHealth[]> {
  return db.execute<SystemHealth>(sql`
    SELECT system,
      COALESCE(SUM(occurrences) FILTER (WHERE level = 'critical' AND log_day > CURRENT_DATE - 7), 0)::int AS critical,
      COALESCE(SUM(occurrences) FILTER (WHERE level = 'error' AND log_day > CURRENT_DATE - 7), 0)::int AS error,
      COALESCE(SUM(occurrences) FILTER (WHERE level = 'warning' AND log_day > CURRENT_DATE - 7), 0)::int AS warning,
      COALESCE(SUM(occurrences) FILTER (WHERE level <> 'info' AND log_day <= CURRENT_DATE - 7), 0)::int AS prev,
      COALESCE(SUM(occurrences) FILTER (WHERE level IN ('critical', 'error') AND last_seen_at > now() - interval '24 hours'), 0)::int AS "last24h",
      to_char(MAX(last_seen_at) FILTER (WHERE level <> 'info') AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI') AS "lastSeen"
    FROM error_logs
    WHERE log_day > CURRENT_DATE - 14
    GROUP BY system`);
}

export type TrendPoint = { bucket: string; critical: number; error: number; warning: number; info: number };

/** Premier jour logué (bouton « depuis le début » du graphique). */
export async function getFirstErrorDay(): Promise<string | null> {
  const r = await db.execute<{ d: string | null }>(sql`SELECT to_char(MIN(log_day), 'YYYY-MM-DD') AS d FROM error_logs`);
  return r[0]?.d ?? null;
}

/**
 * Nouvelles erreurs : chaque problème (flux × code × objet) compté une seule fois, le jour de sa toute première
 * apparition. Depuis que la synchro Hub → Attio n'envoie plus que les changements (11/11/2026), une erreur non
 * corrigée n'est plus rejouée chaque heure : le volume baisse sans que rien ne soit réglé ; ce compte, lui, ne bouge pas.
 */
export async function getNewErrorTrend(f: ErrorFilters, allSystems: string[], weekly: boolean): Promise<TrendPoint[]> {
  const bucket = weekly ? sql`date_trunc('week', first_day)::date` : sql`first_day`;
  return db.execute<TrendPoint>(sql`
    WITH firsts AS (
      SELECT MIN(log_day) AS first_day, MAX(${SEVERITY}) AS sev
      FROM error_logs WHERE ${conditions(f, allSystems, { period: false })}
      GROUP BY system, COALESCE(code, ''), COALESCE(entity_type, ''), COALESCE(entity_id, '')
    )
    SELECT to_char(${bucket}, 'YYYY-MM-DD') AS bucket,
      COUNT(*) FILTER (WHERE sev = 4)::int AS critical,
      COUNT(*) FILTER (WHERE sev = 3)::int AS error,
      COUNT(*) FILTER (WHERE sev = 2)::int AS warning,
      COUNT(*) FILTER (WHERE sev = 1)::int AS info
    FROM firsts WHERE first_day BETWEEN ${f.from}::date AND ${f.to}::date
    GROUP BY 1 ORDER BY 1`);
}

/** Jours pendant lesquels une erreur non corrigée reste « à traiter » sans réapparaître (couvre l'envoi complet du dimanche). */
export const OPEN_DAYS = 7;
/** Objets (ou résolutions) chargés à la fois dans la liste « À traiter ». */
export const ISSUES_PAGE = 10;

const PARIS_STAMP = (col: SQL) => sql`to_char(${col} AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI')`;

/**
 * CTE des problèmes à traiter : un problème = flux × code × objet, vu au moins une fois sur les OPEN_DAYS derniers
 * jours, et jamais résolu, ou revu depuis sa dernière résolution (la sienne, ou celle de tout son code). Colonnes de
 * `o` : system, code, et, eid, sev (niveau le plus grave), first_at, last_at, days, resolved_at.
 */
function openCte(f: ErrorFilters, allSystems: string[]): SQL {
  return sql`
    p AS (
      SELECT system, COALESCE(code, '') AS code, COALESCE(entity_type, '') AS et, COALESCE(entity_id, '') AS eid,
        MAX(${SEVERITY}) AS sev, MIN(created_at) AS first_at, MAX(last_seen_at) AS last_at,
        COUNT(DISTINCT log_day)::int AS days
      FROM error_logs WHERE ${conditions(f, allSystems, { period: false })}
      GROUP BY 1, 2, 3, 4
      HAVING MAX(last_seen_at) > now() - ${sql.raw(`interval '${OPEN_DAYS} days'`)}
    ),
    o AS (
      SELECT p.*, r.resolved_at
      FROM p LEFT JOIN LATERAL (
        SELECT MAX(x.resolved_at) AS resolved_at FROM error_resolutions x
        WHERE x.system = p.system AND x.code = p.code
          AND (x.scope = 'code' OR (x.entity_type = p.et AND x.entity_id = p.eid))
      ) r ON TRUE
      WHERE r.resolved_at IS NULL OR p.last_at > r.resolved_at
    )`;
}

/** Dernière ligne de log d'un problème (message, workflow, exécution). */
const LAST_ROW = (o: string, cols: SQL) => sql`
  LEFT JOIN LATERAL (
    SELECT ${cols} FROM error_logs e
    WHERE e.system = ${sql.raw(o)}.system AND COALESCE(e.code, '') = ${sql.raw(o)}.code AND e.level <> 'info'
      AND COALESCE(e.entity_type, '') = ${sql.raw(o)}.et AND COALESCE(e.entity_id, '') = ${sql.raw(o)}.eid
    ORDER BY e.last_seen_at DESC LIMIT 1
  ) s ON TRUE`;

export type OpenGroup = {
  level: Level; // niveau le plus grave de chaque problème du groupe
  system: string;
  code: string;
  issues: number; // problèmes (objets) à traiter
  back: number; // dont revenus après une résolution
  firstSeen: string;
  lastSeen: string;
  workflow: string | null; // du message le plus récent
  sample: string | null;
};

/** « À traiter », regroupé par niveau × flux × code : le plus grave d'abord, puis le plus de problèmes. */
export async function getOpenGroups(f: ErrorFilters, allSystems: string[]): Promise<OpenGroup[]> {
  return db.execute<OpenGroup>(sql`
    WITH ${openCte(f, allSystems)},
    g AS (
      SELECT sev, system, code, COUNT(*)::int AS issues,
        COUNT(*) FILTER (WHERE resolved_at IS NOT NULL AND first_at <= resolved_at)::int AS back,
        MIN(first_at) AS first_at, MAX(last_at) AS last_at
      FROM o GROUP BY 1, 2, 3
    )
    SELECT (ARRAY['info', 'warning', 'error', 'critical'])[g.sev] AS level, g.system, g.code, g.issues, g.back,
      ${PARIS_STAMP(sql`g.first_at`)} AS "firstSeen", ${PARIS_STAMP(sql`g.last_at`)} AS "lastSeen",
      s.source_workflow AS workflow, s.message AS sample
    FROM g LEFT JOIN LATERAL (
      SELECT source_workflow, message FROM error_logs e
      WHERE e.system = g.system AND COALESCE(e.code, '') = g.code AND e.level <> 'info'
      ORDER BY e.last_seen_at DESC LIMIT 1
    ) s ON TRUE
    ORDER BY g.sev DESC, g.issues DESC, g.last_at DESC`);
}

export type OpenIssue = {
  entityType: string; // '' = erreur sans objet
  entityId: string;
  firstSeen: string;
  lastSeen: string;
  days: number;
  back: boolean; // revenu après une résolution
  resolvedAt: string | null;
  workflow: string | null;
  message: string | null;
  executionId: string | null;
  details: Record<string, unknown> | null;
  total: number;
};

/** Les problèmes à traiter d'un flux × code × niveau, le plus récent d'abord, ISSUES_PAGE à la fois. */
export async function getOpenIssues(
  f: ErrorFilters, allSystems: string[], key: { system: string; code: string; level: Level }, offset: number,
): Promise<OpenIssue[]> {
  const sev = { info: 1, warning: 2, error: 3, critical: 4 }[key.level];
  return db.execute<OpenIssue>(sql`
    WITH ${openCte(f, allSystems)}
    SELECT o.et AS "entityType", o.eid AS "entityId",
      ${PARIS_STAMP(sql`o.first_at`)} AS "firstSeen", ${PARIS_STAMP(sql`o.last_at`)} AS "lastSeen", o.days,
      (o.resolved_at IS NOT NULL AND o.first_at <= o.resolved_at) AS back,
      ${PARIS_STAMP(sql`o.resolved_at`)} AS "resolvedAt",
      s.source_workflow AS workflow, s.message, s.execution_id AS "executionId", s.details,
      COUNT(*) OVER ()::int AS total
    FROM o ${LAST_ROW("o", sql`source_workflow, message, execution_id, details`)}
    WHERE o.system = ${key.system} AND o.code = ${key.code} AND o.sev = ${sev}
    ORDER BY o.last_at DESC, o.eid
    LIMIT ${ISSUES_PAGE} OFFSET ${offset}`);
}

/**
 * Ce qu'une résolution couvre, relu au moment de la résolution : problèmes encore à traiter (un seul, ou tout le code),
 * niveau le plus grave et dernier message. `null` = plus rien à traiter.
 */
export async function describeResolutionTarget(
  allSystems: string[], t: { scope: "issue" | "code"; system: string; code: string; entityType: string; entityId: string },
): Promise<{ issues: number; level: Level; message: string | null } | null> {
  const f: ErrorFilters = { from: "", to: "", tools: [], systems: [t.system], levels: [], codes: [t.code], workflows: [], q: null };
  const r = await db.execute<{ issues: number; level: Level | null; message: string | null }>(sql`
    WITH ${openCte(f, allSystems)},
    t AS (
      SELECT * FROM o WHERE o.system = ${t.system} AND o.code = ${t.code}
        ${t.scope === "issue" ? sql`AND o.et = ${t.entityType} AND o.eid = ${t.entityId}` : sql``}
    )
    SELECT COUNT(*)::int AS issues, (ARRAY['info', 'warning', 'error', 'critical'])[MAX(sev)] AS level,
      (SELECT s.message FROM t ${LAST_ROW("t", sql`message`)} ORDER BY t.last_at DESC LIMIT 1) AS message
    FROM t`);
  const x = r[0];
  return x && x.issues > 0 && x.level ? { issues: x.issues, level: x.level, message: x.message } : null;
}

export type Resolution = {
  id: string;
  scope: "issue" | "code";
  system: string;
  code: string;
  entityType: string;
  entityId: string;
  level: Level;
  message: string | null;
  issues: number;
  reason: string;
  note: string | null;
  resolvedAt: string;
  byName: string | null;
  byEmail: string | null;
  byId: string | null;
  backAt: string | null; // revu dans les logs après la résolution
  total: number;
};

/** Historique des résolutions, la plus récente d'abord, ISSUES_PAGE à la fois. */
export async function getResolutions(offset: number): Promise<Resolution[]> {
  return db.execute<Resolution>(sql`
    SELECT r.id::text, r.scope, r.system, r.code, r.entity_type AS "entityType", r.entity_id AS "entityId", r.level,
      r.message, r.issues, r.reason, r.note, ${PARIS_STAMP(sql`r.resolved_at`)} AS "resolvedAt",
      u.name AS "byName", u.email AS "byEmail", r.resolved_by::text AS "byId",
      (SELECT ${PARIS_STAMP(sql`MAX(e.last_seen_at)`)} FROM error_logs e
        WHERE e.system = r.system AND COALESCE(e.code, '') = r.code AND e.level <> 'info' AND e.last_seen_at > r.resolved_at
          AND (r.scope = 'code' OR (COALESCE(e.entity_type, '') = r.entity_type AND COALESCE(e.entity_id, '') = r.entity_id))
      ) AS "backAt",
      COUNT(*) OVER ()::int AS total
    FROM error_resolutions r LEFT JOIN users u ON u.id = r.resolved_by
    ORDER BY r.resolved_at DESC, r.id
    LIMIT ${ISSUES_PAGE} OFFSET ${offset}`);
}

/** Problèmes résolus par jour de résolution (heure de Paris), du `from` au `to` inclus. */
export async function countResolved(from: string, to: string): Promise<{ resolutions: number; issues: number }> {
  const r = await db.execute<{ resolutions: number; issues: number }>(sql`
    SELECT COUNT(*)::int AS resolutions, COALESCE(SUM(issues), 0)::int AS issues FROM error_resolutions
    WHERE (resolved_at AT TIME ZONE 'Europe/Paris')::date BETWEEN ${from}::date AND ${to}::date`);
  return r[0] ?? { resolutions: 0, issues: 0 };
}

export async function countAllResolutions(): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM error_resolutions`);
  return r[0]?.n ?? 0;
}

export type ErrorRow = {
  id: string;
  createdAt: string;
  lastSeen: string;
  occurrences: number;
  system: string;
  level: Level;
  workflow: string | null;
  entityType: string | null;
  entityId: string | null;
  code: string | null;
  message: string | null;
  details: Record<string, unknown> | null;
  executionId: string | null;
};

/** Le journal brut, plus récent d'abord. */
export async function getRecentErrors(f: ErrorFilters, allSystems: string[], limit = 200): Promise<ErrorRow[]> {
  return db.execute<ErrorRow>(sql`
    SELECT id::text, to_char(created_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI') AS "createdAt",
      to_char(last_seen_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI') AS "lastSeen",
      occurrences, system, level, source_workflow AS workflow, entity_type AS "entityType", entity_id AS "entityId",
      code, message, details, execution_id AS "executionId"
    FROM error_logs WHERE ${conditions(f, allSystems)}
    ORDER BY last_seen_at DESC, id DESC
    LIMIT ${limit}`);
}

/** Nombre de lignes du journal sur les filtres (le journal n'en affiche qu'une partie). */
export async function countErrors(f: ErrorFilters, allSystems: string[]): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM error_logs WHERE ${conditions(f, allSystems)}`);
  return r[0]?.n ?? 0;
}

export type ErrorTargetOption = { system: string; occurrences: number; codes: { code: string; occurrences: number }[] };

/** Cibles possibles d'une action « Stack & erreurs » : systèmes et leurs codes vus sur un an, les plus fréquents d'abord. */
export async function getErrorTargets(): Promise<ErrorTargetOption[]> {
  const rows = await db.execute<{ system: string; code: string; n: number }>(sql`
    SELECT system, COALESCE(code, '') AS code, SUM(occurrences)::int AS n
    FROM error_logs WHERE log_day >= CURRENT_DATE - 365 AND level <> 'info'
    GROUP BY 1, 2`);
  const bySystem = new Map<string, ErrorTargetOption>();
  for (const r of rows) {
    const s = bySystem.get(r.system) ?? { system: r.system, occurrences: 0, codes: [] };
    s.occurrences += Number(r.n);
    if (r.code) s.codes.push({ code: r.code, occurrences: Number(r.n) });
    bySystem.set(r.system, s);
  }
  const out = [...bySystem.values()].sort((a, b) => b.occurrences - a.occurrences);
  for (const s of out) s.codes.sort((a, b) => b.occurrences - a.occurrences);
  return out;
}

export type ErrorImpact = {
  /** Volume par jour (critical + error + warning), de ERRORS_BEFORE_DAYS jours avant l'action à aujourd'hui. */
  days: { day: string; n: number }[];
  /** Fenêtre de référence avant l'action, et depuis l'action jusqu'à hier (le jour en cours n'est pas fini). */
  before: { days: number; total: number };
  after: { days: number; total: number };
  /** Dernière occurrence de la cible, toutes dates confondues (heure de Paris). */
  lastSeen: string | null;
};

/**
 * Effet des actions « Stack & erreurs » : volume d'erreurs de leur cible, par jour, avant et après la date de
 * l'action. Rien n'est historisé : tout se relit dans `error_logs`.
 */
export async function getErrorActionImpacts(actions: ActionItem[], today: string): Promise<Record<string, ErrorImpact>> {
  const out: Record<string, ErrorImpact> = {};
  const mine = actions.filter((a) => a.kind === "errors" && a.errors && a.errors.systems.length > 0);
  if (mine.length === 0 || !(await hasErrorLogs())) return out;
  await Promise.all(
    mine.map(async (a) => {
      const t = a.errors!;
      const from = addDays(a.startedOn, -ERRORS_BEFORE_DAYS);
      const target = sql`level <> 'info' AND ${inList(sql`system`, t.systems)}${t.codes.length ? sql` AND ${inList(sql`COALESCE(code, '')`, t.codes)}` : sql``}`;
      const [rows, last] = await Promise.all([
        db.execute<{ day: string; n: number }>(sql`
          SELECT to_char(log_day, 'YYYY-MM-DD') AS day, SUM(occurrences)::int AS n
          FROM error_logs WHERE ${target} AND log_day BETWEEN ${from}::date AND ${today}::date
          GROUP BY 1`),
        db.execute<{ last: string | null }>(sql`
          SELECT to_char(MAX(last_seen_at) AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD"T"HH24:MI') AS last FROM error_logs WHERE ${target}`),
      ]);
      const byDay = new Map(rows.map((r) => [r.day, Number(r.n)]));
      const days: ErrorImpact["days"] = [];
      for (let d = from; d <= today; d = addDays(d, 1)) days.push({ day: d, n: byDay.get(d) ?? 0 });
      const sum = (list: typeof days) => list.reduce((s, x) => s + x.n, 0);
      const before = days.filter((x) => x.day < a.startedOn);
      const after = days.filter((x) => x.day >= a.startedOn && x.day < today);
      out[a.id] = { days, before: { days: before.length, total: sum(before) }, after: { days: after.length, total: sum(after) }, lastSeen: last[0]?.last ?? null };
    }),
  );
  return out;
}
