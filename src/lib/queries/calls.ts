import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Requêtes du tableau de bord « Calls » : performance des listes d'appel (séquences Sonic).
 * Source : mart_calls (une ligne par appel, obj_calls + nom du sales via sales_phone_mapping).
 * Périmètre : appels sortants rattachés à une séquence, hors appels jamais passés (queued, initiated) et annulés
 * (canceled : numérotation parallèle coupée, le téléphone n'a peut-être même pas sonné).
 * Le contact = numéro appelé (`phone`) : contact_id ne distingue pas les leads d'une même liste.
 * Une connexion = issue « connected » (ou « meeting booked »), casse ignorée.
 */

export type CallFilters = {
  from: string | null; // AAAA-MM-JJ inclus (date de l'appel, heure de Paris)
  to: string | null;
  sales: string[]; // noms affichés des sales (ou « Non attribué … ») ; vide = tous
  lists: string[]; // listes d'appel (séquences) ; vide = toutes
  talkSeconds: number; // durée minimale d'un « vrai échange »
};

/** Sales affiché : nom mappé sur le numéro appelant, sinon le numéro lui-même. */
const SALES = sql`COALESCE(sales_full_name, 'Non attribué (' || caller_phone || ')')`;
const DAY = sql`((COALESCE(startedat, createdat) AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Paris')`;
const CONNECTED = sql`lower(COALESCE(outcome, '')) IN ('connected', 'meeting booked')`;

/** `col IN (a, b, …)` avec une valeur liée par choix. */
const inList = (col: SQL, values: string[]) => sql`${col} IN (${sql.join(values.map((v) => sql`${v}`), sql`, `)})`;

function conditions(f: CallFilters): SQL {
  const c: SQL[] = [
    sql`direction = 'outbound'`,
    sql`sequence_id IS NOT NULL AND sequence_id <> ''`,
    sql`COALESCE(status, '') NOT IN ('queued', 'initiated', 'canceled')`,
  ];
  if (f.from) c.push(sql`${DAY} >= ${f.from}::date`);
  if (f.to) c.push(sql`${DAY} < (${f.to}::date + 1)`);
  if (f.sales.length) c.push(inList(SALES, f.sales));
  if (f.lists.length) c.push(inList(sql`sequence_id`, f.lists));
  return sql.join(c, sql` AND `);
}

export type ListPerf = {
  list: string;
  sales: string;
  firstCall: string; // AAAA-MM-JJ
  lastCall: string;
  activeDays: number;
  calls: number;
  contacts: number;
  connected: number; // contacts joints au moins une fois
  talks: number; // contacts avec au moins une connexion ≥ seuil
  attemptsBefore: number | null; // rang moyen du premier appel connecté
  attemptsWithout: number | null; // appels moyens par contact jamais joint
};

type Totals = Omit<ListPerf, "list" | "sales" | "firstCall" | "lastCall" | "activeDays">;

/** Agrégats par contact puis par liste (ou sur tout le périmètre si `byList` = false). */
function perfQuery(f: CallFilters, byList: boolean): SQL {
  const key = byList ? sql`list` : sql`'total'`;
  return sql`
    WITH c AS (
      SELECT sequence_id AS list, phone AS contact, ${SALES} AS sales, ${DAY} AS ts,
             ${CONNECTED} AS conn, COALESCE(duration, 0) AS duration
      FROM mart_calls WHERE ${conditions(f)}
    ),
    ranked AS (
      SELECT *, row_number() OVER (PARTITION BY list, contact ORDER BY ts) AS rn FROM c
    ),
    per_contact AS (
      SELECT list, contact, COUNT(*) AS attempts,
             MIN(rn) FILTER (WHERE conn) AS first_conn,
             bool_or(conn AND duration >= ${f.talkSeconds}) AS talk
      FROM ranked GROUP BY list, contact
    )
    SELECT ${key} AS key,
           COUNT(*)::int                                                  AS contacts,
           SUM(attempts)::int                                             AS calls,
           COUNT(*) FILTER (WHERE first_conn IS NOT NULL)::int            AS connected,
           COUNT(*) FILTER (WHERE talk)::int                              AS talks,
           (AVG(first_conn) FILTER (WHERE first_conn IS NOT NULL))::float8 AS "attemptsBefore",
           (AVG(attempts) FILTER (WHERE first_conn IS NULL))::float8      AS "attemptsWithout"
    FROM per_contact GROUP BY 1`;
}

export async function getListPerformance(f: CallFilters): Promise<{ lists: ListPerf[]; total: Totals | null }> {
  const [perf, meta, total] = await Promise.all([
    db.execute<Totals & { key: string }>(perfQuery(f, true)),
    db.execute<{ list: string; sales: string; firstCall: string; lastCall: string; activeDays: number }>(sql`
      SELECT sequence_id AS list,
             string_agg(DISTINCT ${SALES}, ', ')           AS sales,
             to_char(MIN(${DAY}), 'YYYY-MM-DD')            AS "firstCall",
             to_char(MAX(${DAY}), 'YYYY-MM-DD')            AS "lastCall",
             COUNT(DISTINCT ${DAY}::date)::int             AS "activeDays"
      FROM mart_calls WHERE ${conditions(f)} GROUP BY 1`),
    db.execute<Totals & { key: string }>(perfQuery(f, false)),
  ]);
  const byList = new Map(meta.map((m) => [m.list, m]));
  const lists = perf
    .map(({ key, ...p }) => {
      const m = byList.get(key);
      return { list: key, sales: m?.sales ?? "", firstCall: m?.firstCall ?? "", lastCall: m?.lastCall ?? "", activeDays: m?.activeDays ?? 0, ...p };
    })
    .filter((l) => l.firstCall);
  const t = total[0];
  return { lists, total: t ? (({ key: _k, ...rest }) => rest)(t) : null };
}

export type ListDay = { list: string; day: string; calls: number };

/** Appels par jour et par liste : densité affichée dans le Gantt des listes. */
export async function getListDays(f: CallFilters): Promise<ListDay[]> {
  const rows = await db.execute<ListDay>(sql`
    SELECT sequence_id AS list, to_char(${DAY}, 'YYYY-MM-DD') AS day, COUNT(*)::int AS calls
    FROM mart_calls WHERE ${conditions(f)} GROUP BY 1, 2 ORDER BY 1, 2`);
  return [...rows];
}

/** Sales proposés dans le filtre (appels sortants sur une séquence). */
export async function getCallSales(): Promise<{ value: string; label: string }[]> {
  const rows = await db.execute<{ value: string; label: string }>(sql`
    SELECT ${SALES} AS value, ${SALES} || ' (' || COUNT(*) || ' appels)' AS label
    FROM mart_calls WHERE direction = 'outbound' AND sequence_id IS NOT NULL AND sequence_id <> ''
    GROUP BY 1 ORDER BY COUNT(*) DESC`);
  return [...rows];
}

/** Listes d'appel proposées dans le filtre (par nom, numéros dans l'ordre). */
export async function getCallLists(): Promise<{ value: string; label: string }[]> {
  const rows = await db.execute<{ value: string; calls: number }>(sql`
    SELECT sequence_id AS value, COUNT(*)::int AS calls
    FROM mart_calls
    WHERE direction = 'outbound' AND sequence_id IS NOT NULL AND sequence_id <> ''
      AND COALESCE(status, '') NOT IN ('queued', 'initiated', 'canceled')
    GROUP BY 1`);
  return [...rows]
    .sort((a, b) => a.value.localeCompare(b.value, "fr", { numeric: true, sensitivity: "base" }))
    .map((r) => ({ value: r.value, label: `${r.value} (${r.calls} appels)` }));
}
