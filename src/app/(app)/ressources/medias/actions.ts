"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";
import { cleanUrl } from "@/lib/links";

export type MediaInput = { appearedOn?: string; media?: string; title?: string; url?: string; speakers?: string[]; note?: string };
export type MediaResult = { error?: string };

const PATH = "/ressources/medias";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const m = schema.mediaAppearances;

/** Contrôle une saisie ; seuls les champs présents sont renvoyés (mise à jour partielle). */
async function clean(input: MediaInput): Promise<{ values: Partial<typeof m.$inferInsert> } | { error: string }> {
  const values: Partial<typeof m.$inferInsert> = {};
  if (input.appearedOn !== undefined) {
    if (!DATE.test(input.appearedOn) || Number.isNaN(Date.parse(input.appearedOn))) return { error: "Date d'intervention invalide." };
    values.appearedOn = input.appearedOn;
  }
  if (input.media !== undefined) {
    const v = input.media.trim().replace(/\s+/g, " ");
    if (!v) return { error: "Renseignez le média." };
    values.media = v.slice(0, 80);
  }
  if (input.title !== undefined) values.title = input.title.trim().slice(0, 200) || null;
  if (input.url !== undefined) {
    const u = cleanUrl(input.url);
    if (!u) return { error: "Le lien doit commencer par https://." };
    values.url = u;
  }
  if (input.speakers !== undefined) {
    const list = [...new Set(input.speakers.map((s) => s.trim()).filter(Boolean))];
    if (list.length) {
      const o = schema.listOptions;
      const known = await db.select({ label: o.label }).from(o).where(and(eq(o.list, "media_speaker"), inArray(o.label, list)));
      if (known.length !== list.length) return { error: "Intervenant inconnu : choisissez-le dans la liste." };
    }
    values.speakers = list;
  }
  if (input.note !== undefined) values.note = input.note.trim().slice(0, 500) || null;
  return { values };
}

export async function addMedia(input: MediaInput): Promise<MediaResult> {
  const { user } = await requireView("/ressources/medias");
  const c = await clean(input);
  if ("error" in c) return c;
  const v = c.values;
  if (!v.appearedOn || !v.media || !v.url) return { error: "Renseignez la date, le média et le lien." };
  await db.insert(m).values({ appearedOn: v.appearedOn, media: v.media, url: v.url, title: v.title ?? null, speakers: v.speakers ?? [], note: v.note ?? null, createdBy: user.id });
  revalidatePath(PATH);
  return {};
}

export async function updateMedia(id: string, input: MediaInput): Promise<MediaResult> {
  await requireView("/ressources/medias");
  if (!ID.test(id)) return { error: "Intervention inconnue." };
  const c = await clean(input);
  if ("error" in c) return c;
  await db.update(m).set({ ...c.values, updatedAt: new Date() }).where(eq(m.id, id));
  revalidatePath(PATH);
  return {};
}

export async function deleteMedia(id: string): Promise<MediaResult> {
  await requireView("/ressources/medias");
  if (!ID.test(id)) return { error: "Intervention inconnue." };
  await db.delete(m).where(eq(m.id, id));
  revalidatePath(PATH);
  return {};
}
