"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, max, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { OPTION_LISTS, OPTION_MAX_LENGTH, isOptionListKey, usesLabel, type OptionListKey } from "@/lib/optionLists";

export type OptionResult = { error?: string; info?: string; label?: string };

const o = schema.listOptions;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Pages qui affichent une liste : rafraîchies après chaque modification. */
const PATHS: Record<OptionListKey, string[]> = {
  link_type: ["/ressources/liens"],
  task_who: ["/admin/taches", "/operations"],
  task_tool: ["/admin/taches", "/operations"],
  media_speaker: ["/ressources/medias"],
  approved_country: ["/ressources/pays"],
  doc_type: ["/ressources/documentation"],
  doc_status: ["/ressources/documentation"],
  doc_priority: ["/ressources/documentation"],
  doc_video: ["/ressources/documentation"],
};
/** Listes dont les valeurs vivent ailleurs (pays : la page ; documentation : les fichiers du Drive). */
const unused = (list: OptionListKey) => OPTION_LISTS[list].unit === null;
const refresh = (list: OptionListKey) => {
  revalidatePath("/admin/listes");
  for (const p of PATHS[list]) revalidatePath(p, "layout");
};

const cleanLabel = (raw: string) => String(raw ?? "").trim().replace(/\s+/g, " ");

/** Renomme la valeur partout où elle est utilisée. */
async function renameUses(tx: Tx, list: OptionListKey, from: string, to: string) {
  if (unused(list)) return;
  if (list === "link_type") {
    await tx.update(schema.operationLinks).set({ type: to }).where(eq(schema.operationLinks.type, from));
  } else if (list === "media_speaker") {
    const m = schema.mediaAppearances;
    await tx.update(m).set({ speakers: sql`array_replace(${m.speakers}, ${from}, ${to})` }).where(sql`${from} = ANY(${m.speakers})`);
  } else {
    const t = schema.operationTasks;
    const col = list === "task_who" ? t.who : t.tool;
    const key = list === "task_who" ? "who" : "tool";
    await tx.update(t).set({ [key]: sql`array_replace(${col}, ${from}, ${to})` }).where(sql`${from} = ANY(${col})`);
  }
}

/** Nombre d'éléments qui utilisent la valeur. */
async function countUses(list: OptionListKey, label: string): Promise<number> {
  if (unused(list)) return 0;
  if (list === "media_speaker") {
    const m = schema.mediaAppearances;
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(m).where(sql`${label} = ANY(${m.speakers})`);
    return Number(r?.n ?? 0);
  }
  if (list === "link_type") {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.operationLinks).where(eq(schema.operationLinks.type, label));
    return Number(r?.n ?? 0);
  }
  const t = schema.operationTasks;
  const col = list === "task_who" ? t.who : t.tool;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(t).where(sql`${label} = ANY(${col})`);
  return Number(r?.n ?? 0);
}

async function check(list: string, label: string, except?: string): Promise<{ error: string } | { list: OptionListKey; name: string }> {
  if (!isOptionListKey(list)) return { error: "Liste inconnue." };
  const name = cleanLabel(label);
  if (!name) return { error: "Saisissez un nom." };
  if (name.length > OPTION_MAX_LENGTH) return { error: `Nom trop long (${OPTION_MAX_LENGTH} caractères maximum).` };
  const rows = await db.select({ label: o.label }).from(o).where(eq(o.list, list));
  const dup = rows.find((r) => r.label !== except && r.label.toLowerCase() === name.toLowerCase());
  if (dup) return { error: `« ${dup.label} » existe déjà dans la liste.` };
  return { list, name };
}

/** Ajoute une option en fin de liste. */
export async function addOption(list: string, label: string): Promise<OptionResult> {
  await requireAdmin();
  const c = await check(list, label);
  if ("error" in c) return c;
  const [last] = await db.select({ p: max(o.position) }).from(o).where(eq(o.list, c.list));
  await db.insert(o).values({ list: c.list, label: c.name, position: (last?.p ?? -1) + 1 });
  refresh(c.list);
  return { info: `« ${c.name} » ajouté.`, label: c.name };
}

/** Renomme une option, et la valeur dans tout ce qui l'utilise. */
export async function renameOption(list: string, from: string, to: string): Promise<OptionResult> {
  await requireAdmin();
  const c = await check(list, to, from);
  if ("error" in c) return c;
  if (c.name === from) return {};
  const done = await db.transaction(async (tx) => {
    const r = await tx.update(o).set({ label: c.name }).where(and(eq(o.list, c.list), eq(o.label, from))).returning({ label: o.label });
    if (!r.length) return false;
    await renameUses(tx, c.list, from, c.name);
    return true;
  });
  if (!done) return { error: "Cette option n'existe plus : rechargez la page." };
  refresh(c.list);
  return { info: `« ${from} » renommé en « ${c.name} ».`, label: c.name };
}

/** Monte ou descend une option. */
export async function moveOption(list: string, label: string, direction: "up" | "down"): Promise<OptionResult> {
  await requireAdmin();
  if (!isOptionListKey(list)) return { error: "Liste inconnue." };
  const rows = await db.select({ label: o.label }).from(o).where(eq(o.list, list)).orderBy(asc(o.position), asc(o.label));
  const labels = rows.map((r) => r.label);
  const i = labels.indexOf(label);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= labels.length) return {};
  [labels[i], labels[j]] = [labels[j], labels[i]];
  await Promise.all(labels.map((l, position) => db.update(o).set({ position }).where(and(eq(o.list, list), eq(o.label, l)))));
  refresh(list);
  return {};
}

/** Retire une option. Selon la liste, refusé si elle est utilisée (types de document) ou retirée aussi des tâches. */
export async function removeOption(list: string, label: string): Promise<OptionResult> {
  await requireAdmin();
  if (!isOptionListKey(list)) return { error: "Liste inconnue." };
  const n = await countUses(list, label);
  if (n > 0 && OPTION_LISTS[list].removeInUse === "block") {
    return { error: `« ${label} » est utilisé par ${usesLabel(list, n)} : changez d'abord leur type, ou renommez l'option.` };
  }
  await db.transaction(async (tx) => {
    if (n > 0 && list === "media_speaker") {
      const m = schema.mediaAppearances;
      await tx.update(m).set({ speakers: sql`array_remove(${m.speakers}, ${label})` }).where(sql`${label} = ANY(${m.speakers})`);
    } else if (n > 0 && (list === "task_who" || list === "task_tool")) {
      const t = schema.operationTasks;
      const col = list === "task_who" ? t.who : t.tool;
      const key = list === "task_who" ? "who" : "tool";
      await tx.update(t).set({ [key]: sql`array_remove(${col}, ${label})` }).where(sql`${label} = ANY(${col})`);
    }
    await tx.delete(o).where(and(eq(o.list, list), eq(o.label, label)));
  });
  refresh(list);
  return { info: n > 0 ? `« ${label} » retiré de la liste et de ${usesLabel(list, n)}.` : `« ${label} » retiré de la liste.` };
}
