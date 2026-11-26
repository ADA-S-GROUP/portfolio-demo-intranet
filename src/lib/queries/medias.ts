import "server-only";
import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export type MediaRow = {
  id: string;
  appearedOn: string;
  media: string;
  title: string | null;
  url: string;
  speakers: string[];
  note: string | null;
};

/** Toutes les interventions (quelques dizaines par an), les plus récentes d'abord. */
export async function getMediaAppearances(): Promise<MediaRow[]> {
  const m = schema.mediaAppearances;
  return db
    .select({ id: m.id, appearedOn: m.appearedOn, media: m.media, title: m.title, url: m.url, speakers: m.speakers, note: m.note })
    .from(m)
    .orderBy(desc(m.appearedOn), desc(m.createdAt));
}

/** Médias déjà saisis, du plus fréquent au moins fréquent : proposés à la saisie (le champ reste libre). */
export async function getMediaNames(): Promise<string[]> {
  const rows = await db.execute<{ media: string }>(sql`
    SELECT media FROM media_appearances GROUP BY media ORDER BY COUNT(*) DESC, media`);
  return [...rows].map((r) => r.media);
}
