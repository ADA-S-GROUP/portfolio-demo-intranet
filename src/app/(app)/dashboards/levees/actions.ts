"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";
import { ENTRY_KINDS, isEntryKind, parseAmount, type EntryField } from "@/lib/levees";

/** Valeurs saisies dans une ligne de tableau de suivi (texte brut, comme tapé ou collé). */
export type EntryInput = Partial<Record<Exclude<EntryField, "flag">, string>> & { flag?: boolean };
export type EntryResult = { error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = "/dashboards/levees";
const AMOUNTS = ["expectedAmount", "receivedAmount", "refundAmount"] as const;

/** Contrôle et convertit une saisie ; seuls les champs présents sont renvoyés (mise à jour partielle). */
function clean(input: EntryInput): { values: Partial<typeof schema.leveeEntries.$inferInsert> } | { error: string } {
  const values: Partial<typeof schema.leveeEntries.$inferInsert> = {};
  if (input.account !== undefined) values.account = input.account.trim().slice(0, 200);
  if (input.note !== undefined) values.note = input.note.trim().slice(0, 1000) || null;
  if (input.flag !== undefined) values.flag = Boolean(input.flag);
  for (const k of AMOUNTS) {
    if (input[k] === undefined) continue;
    const n = parseAmount(String(input[k]));
    if (n === "invalid") return { error: `Montant illisible : « ${input[k]} ».` };
    values[k] = n;
  }
  return { values };
}

export async function addEntry(operationId: string, kind: string, input: EntryInput): Promise<EntryResult> {
  const { user } = await requireView("/dashboards/levees");
  if (!UUID.test(operationId) || !isEntryKind(kind)) return { error: "Opération ou tableau inconnu." };
  const c = clean(input);
  if ("error" in c) return c;
  if (!c.values.account) return { error: `Renseignez le ${ENTRY_KINDS[kind].columns[0].label.toLowerCase()}.` };
  await db.insert(schema.leveeEntries).values({ ...c.values, operationId, kind, createdBy: user.id });
  revalidatePath(PATH);
  return {};
}

export async function updateEntry(id: string, input: EntryInput): Promise<EntryResult> {
  await requireView("/dashboards/levees");
  if (!UUID.test(id)) return { error: "Ligne inconnue." };
  const c = clean(input);
  if ("error" in c) return c;
  if (c.values.account === "") return { error: "Le compte ne peut pas être vide." };
  await db.update(schema.leveeEntries).set({ ...c.values, updatedAt: new Date() }).where(eq(schema.leveeEntries.id, id));
  revalidatePath(PATH);
  return {};
}

export async function deleteEntry(id: string): Promise<EntryResult> {
  await requireView("/dashboards/levees");
  if (!UUID.test(id)) return { error: "Ligne inconnue." };
  await db.delete(schema.leveeEntries).where(eq(schema.leveeEntries.id, id));
  revalidatePath(PATH);
  return {};
}
