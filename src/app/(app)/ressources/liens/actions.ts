"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";
import { GENERAL, cleanUrl } from "@/lib/links";

export type LinkInput = { operation?: string; type?: string; url?: string; downloadable?: boolean; note?: string };
export type LinkResult = { error?: string };

const PATH = "/ressources/liens";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Contrôle une saisie ; seuls les champs présents sont renvoyés (mise à jour partielle). */
function clean(input: LinkInput): { values: Partial<typeof schema.operationLinks.$inferInsert> } | { error: string } {
  const values: Partial<typeof schema.operationLinks.$inferInsert> = {};
  if (input.operation !== undefined) {
    if (input.operation === GENERAL) values.operationId = null;
    else if (ID.test(input.operation)) values.operationId = input.operation;
    else return { error: "Opération inconnue." };
  }
  if (input.type !== undefined) {
    const t = input.type.trim();
    if (!t) return { error: "Renseignez le type de document." };
    values.type = t;
  }
  if (input.url !== undefined) {
    const u = cleanUrl(input.url);
    if (!u) return { error: "Le lien doit commencer par https://." };
    values.url = u;
  }
  if (input.downloadable !== undefined) values.downloadable = Boolean(input.downloadable);
  if (input.note !== undefined) values.note = input.note.trim().slice(0, 500) || null;
  return { values };
}

/** Le type doit être une option de la liste « Types de document » (Administration › Listes d'options). */
async function knownType(type: string): Promise<boolean> {
  const o = schema.listOptions;
  const r = await db.select({ label: o.label }).from(o).where(and(eq(o.list, "link_type"), eq(o.label, type))).limit(1);
  return r.length > 0;
}
const UNKNOWN_TYPE = "Type de document inconnu : choisissez-le dans la liste.";

export async function addLink(input: LinkInput): Promise<LinkResult> {
  const { user } = await requireView("/ressources/liens");
  const c = clean(input);
  if ("error" in c) return c;
  if (c.values.operationId === undefined) return { error: "Choisissez une opération." };
  if (!c.values.type || !c.values.url) return { error: "Renseignez le type et le lien." };
  if (!(await knownType(c.values.type))) return { error: UNKNOWN_TYPE };
  await db.insert(schema.operationLinks).values({
    operationId: c.values.operationId,
    type: c.values.type,
    url: c.values.url,
    downloadable: c.values.downloadable ?? false,
    note: c.values.note ?? null,
    createdBy: user.id,
  });
  revalidatePath(PATH);
  return {};
}

export async function updateLink(id: string, input: LinkInput): Promise<LinkResult> {
  await requireView("/ressources/liens");
  if (!ID.test(id)) return { error: "Lien inconnu." };
  const c = clean(input);
  if ("error" in c) return c;
  if (c.values.type !== undefined) {
    const [cur] = await db.select({ type: schema.operationLinks.type }).from(schema.operationLinks).where(eq(schema.operationLinks.id, id)).limit(1);
    if (c.values.type !== cur?.type && !(await knownType(c.values.type))) return { error: UNKNOWN_TYPE };
  }
  await db.update(schema.operationLinks).set({ ...c.values, updatedAt: new Date() }).where(eq(schema.operationLinks.id, id));
  revalidatePath(PATH);
  return {};
}

export async function deleteLink(id: string): Promise<LinkResult> {
  await requireView("/ressources/liens");
  if (!ID.test(id)) return { error: "Lien inconnu." };
  await db.delete(schema.operationLinks).where(eq(schema.operationLinks.id, id));
  revalidatePath(PATH);
  return {};
}
