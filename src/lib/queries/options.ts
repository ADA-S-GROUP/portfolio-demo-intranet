import "server-only";
import { asc, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { OPTION_LIST_KEYS, type OptionLists } from "@/lib/optionLists";

/** Toutes les listes d'options, dans leur ordre, avec le nombre d'éléments qui utilisent chaque option. */
export async function getOptionLists(): Promise<OptionLists> {
  const o = schema.listOptions;
  const [rows, linkUses, whoUses, toolUses, speakerUses] = await Promise.all([
    db.select().from(o).orderBy(asc(o.position), asc(o.label)),
    db.execute<{ v: string; n: number }>(sql`SELECT type AS v, count(*)::int AS n FROM operation_links GROUP BY type`),
    db.execute<{ v: string; n: number }>(sql`SELECT v, count(*)::int AS n FROM operation_tasks, unnest(who) v GROUP BY v`),
    db.execute<{ v: string; n: number }>(sql`SELECT v, count(*)::int AS n FROM operation_tasks, unnest(tool) v GROUP BY v`),
    db.execute<{ v: string; n: number }>(sql`SELECT v, count(*)::int AS n FROM media_appearances, unnest(speakers) v GROUP BY v`),
  ]);
  const toMap = (rs: Iterable<{ v: string; n: number }>) => new Map([...rs].map((r) => [r.v, Number(r.n)]));
  const uses: Partial<Record<keyof OptionLists, Map<string, number>>> = {
    link_type: toMap(linkUses),
    task_who: toMap(whoUses),
    task_tool: toMap(toolUses),
    media_speaker: toMap(speakerUses),
  };
  const out = Object.fromEntries(OPTION_LIST_KEYS.map((k) => [k, []])) as unknown as OptionLists;
  for (const r of rows) {
    if (r.list in out) {
      const key = r.list as keyof OptionLists;
      out[key].push({ label: r.label, uses: uses[key]?.get(r.label) ?? 0 });
    }
  }
  return out;
}
