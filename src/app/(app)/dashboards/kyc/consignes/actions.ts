"use server";

import { revalidatePath } from "next/cache";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";

export type KycProcessResult = { error?: string };

const PATH = "/dashboards/kyc/consignes";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const g = schema.kycGuidelines;
const c = schema.kycComments;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

/* ───────────────────────── Consignes ───────────────────────── */

export type GuidelineInput = { title?: string; body?: string };

function cleanGuideline(input: GuidelineInput): { title: string; body: string } | { error: string } {
  const title = text(input.title, 160).replace(/\s+/g, " ");
  if (!title) return { error: "Donnez un titre à l'étape." };
  return { title, body: text(input.body, 8000) };
}

export async function addGuideline(input: GuidelineInput): Promise<KycProcessResult> {
  const { user } = await requireView("/dashboards/kyc");
  const v = cleanGuideline(input);
  if ("error" in v) return v;
  const [{ next }] = await db.select({ next: sql<number>`COALESCE(MAX(${g.position}), 0) + 1` }).from(g);
  await db.insert(g).values({ ...v, position: Number(next), updatedBy: user.id });
  revalidatePath(PATH);
  return {};
}

export async function updateGuideline(id: string, input: GuidelineInput): Promise<KycProcessResult> {
  const { user } = await requireView("/dashboards/kyc");
  if (!ID.test(id)) return { error: "Étape inconnue." };
  const v = cleanGuideline(input);
  if ("error" in v) return v;
  await db.update(g).set({ ...v, updatedBy: user.id, updatedAt: new Date() }).where(eq(g.id, id));
  revalidatePath(PATH);
  return {};
}

export async function deleteGuideline(id: string): Promise<KycProcessResult> {
  await requireView("/dashboards/kyc");
  if (!ID.test(id)) return { error: "Étape inconnue." };
  await db.delete(g).where(eq(g.id, id));
  revalidatePath(PATH);
  return {};
}

/* ───────────────────────── Commentaires types ───────────────────────── */

export type CommentInput = { useCase?: string; body?: string };

/** Le commentaire (saisi tel quel dans Hub) est obligatoire ; la note « quand l'utiliser » est facultative. */
function cleanComment(input: CommentInput): { useCase: string | null; body: string } | { error: string } {
  const body = text(input.body, 2000);
  if (!body) return { error: "Écrivez le commentaire tel qu'il sera saisi dans Hub." };
  return { useCase: text(input.useCase, 500) || null, body };
}

export async function addComment(input: CommentInput): Promise<KycProcessResult> {
  const { user } = await requireView("/dashboards/kyc");
  const v = cleanComment(input);
  if ("error" in v) return v;
  const [{ next }] = await db.select({ next: sql<number>`COALESCE(MAX(${c.position}), 0) + 1` }).from(c);
  await db.insert(c).values({ ...v, position: Number(next), updatedBy: user.id });
  revalidatePath(PATH);
  return {};
}

export async function updateComment(id: string, input: CommentInput): Promise<KycProcessResult> {
  const { user } = await requireView("/dashboards/kyc");
  if (!ID.test(id)) return { error: "Commentaire inconnu." };
  const v = cleanComment(input);
  if ("error" in v) return v;
  await db.update(c).set({ ...v, updatedBy: user.id, updatedAt: new Date() }).where(eq(c.id, id));
  revalidatePath(PATH);
  return {};
}

export async function deleteComment(id: string): Promise<KycProcessResult> {
  await requireView("/dashboards/kyc");
  if (!ID.test(id)) return { error: "Commentaire inconnu." };
  await db.delete(c).where(eq(c.id, id));
  revalidatePath(PATH);
  return {};
}

/** Une copie depuis l'intranet : compte l'usage du commentaire (pour voir lesquels servent vraiment). */
export async function countCommentUse(id: string): Promise<KycProcessResult> {
  await requireView("/dashboards/kyc");
  if (!ID.test(id)) return { error: "Commentaire inconnu." };
  await db.update(c).set({ uses: sql`${c.uses} + 1` }).where(eq(c.id, id));
  return {};
}

/* ───────────────────────── Ordre ───────────────────────── */

/** Monte (-1) ou descend (+1) une consigne ou un commentaire d'un cran ; les positions sont renumérotées 1, 2, 3… */
export async function moveKycItem(kind: "guideline" | "comment", id: string, dir: -1 | 1): Promise<KycProcessResult> {
  await requireView("/dashboards/kyc");
  if (!ID.test(id) || (dir !== -1 && dir !== 1)) return { error: "Élément inconnu." };
  const t = kind === "guideline" ? g : c;
  await db.transaction(async (tx) => {
    const rows = await tx.select({ id: t.id }).from(t).orderBy(asc(t.position), asc(t.createdAt));
    const i = rows.findIndex((r) => r.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    for (const [k, r] of rows.entries()) await tx.update(t).set({ position: k + 1 }).where(eq(t.id, r.id));
  });
  revalidatePath(PATH);
  return {};
}
