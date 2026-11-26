"use server";

import { revalidatePath } from "next/cache";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { isEntity, isInvoiceKind, isInvoiceStatus } from "@/lib/commissions";
import { parseAmount } from "@/lib/levees";

/** Valeurs saisies dans le suivi (texte brut, comme tapé) ; seuls les champs présents sont mis à jour. */
export type InvoiceInput = Partial<
  Record<"prestataireId" | "invoiceNumber" | "issuedOn" | "kind" | "operationId" | "kycUntil" | "amountHt" | "vatRate" | "status" | "baseAmount" | "comment", string>
>;
export type PrestataireInput = Partial<Record<"name" | "memberId" | "entity" | "vatRate", string>> & { active?: boolean };
export type ActionResult = { error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BASE = "/dashboards/commissions";

const refresh = () => {
  revalidatePath(BASE);
  revalidatePath(`${BASE}/couts`);
  revalidatePath(`${BASE}/suivi`);
};

/** Taux de TVA saisi en pourcentage (« 20 », « 5,5 ») → 0,2. */
function parseVat(raw: string): number | "invalid" {
  const n = parseAmount(raw);
  if (n === null) return 0;
  if (n === "invalid" || n < 0 || n > 100) return "invalid";
  return Math.round(n * 100) / 10000;
}

function cleanInvoice(input: InvoiceInput): { values: Partial<typeof schema.commissionInvoices.$inferInsert> } | { error: string } {
  const v: Partial<typeof schema.commissionInvoices.$inferInsert> = {};
  if (input.prestataireId !== undefined) {
    if (!UUID.test(input.prestataireId)) return { error: "Choisissez un prestataire." };
    v.prestataireId = input.prestataireId;
  }
  if (input.invoiceNumber !== undefined) v.invoiceNumber = input.invoiceNumber.trim().slice(0, 60) || null;
  if (input.comment !== undefined) v.comment = input.comment.trim().slice(0, 1000) || null;
  if (input.issuedOn !== undefined) {
    if (!DAY.test(input.issuedOn)) return { error: "Date d'émission illisible." };
    v.issuedOn = input.issuedOn;
  }
  if (input.kycUntil !== undefined) {
    if (input.kycUntil && !DAY.test(input.kycUntil)) return { error: "Date d'arrêt des KYC illisible." };
    v.kycUntil = input.kycUntil || null;
  }
  if (input.kind !== undefined) {
    if (!isInvoiceKind(input.kind)) return { error: "Type inconnu." };
    v.kind = input.kind;
  }
  if (input.status !== undefined) {
    if (!isInvoiceStatus(input.status)) return { error: "Statut inconnu." };
    v.status = input.status;
  }
  if (input.operationId !== undefined) {
    if (input.operationId && !UUID.test(input.operationId)) return { error: "Opération inconnue." };
    v.operationId = input.operationId || null;
  }
  if (input.vatRate !== undefined) {
    const r = parseVat(input.vatRate);
    if (r === "invalid") return { error: `Taux de TVA illisible : « ${input.vatRate} ».` };
    v.vatRate = r;
  }
  for (const k of ["amountHt", "baseAmount"] as const) {
    if (input[k] === undefined) continue;
    const n = parseAmount(String(input[k]));
    if (n === "invalid") return { error: `Montant illisible : « ${input[k]} ».` };
    if (k === "amountHt") {
      if (n === null) return { error: "Renseignez le montant HT." };
      v.amountHt = n;
    } else v[k] = n;
  }
  return { values: v };
}

export async function addInvoice(input: InvoiceInput): Promise<ActionResult> {
  const user = await requireAdmin();
  const c = cleanInvoice(input);
  if ("error" in c) return c;
  const v = c.values;
  if (!v.prestataireId) return { error: "Choisissez un prestataire." };
  if (!v.issuedOn) return { error: "Renseignez la date d'émission." };
  if (v.amountHt == null) return { error: "Renseignez le montant HT." };
  if (v.kind === "op" && !v.operationId) return { error: "Choisissez l'opération de la commission." };
  if (v.kind === "kyc" && !v.kycUntil) return { error: "Renseignez la date d'arrêt des KYC." };
  await db.insert(schema.commissionInvoices).values({ ...v, prestataireId: v.prestataireId, issuedOn: v.issuedOn, amountHt: v.amountHt, createdBy: user.id });
  refresh();
  return {};
}

export async function updateInvoice(id: string, input: InvoiceInput): Promise<ActionResult> {
  await requireAdmin();
  if (!UUID.test(id)) return { error: "Facture inconnue." };
  const c = cleanInvoice(input);
  if ("error" in c) return c;
  await db.update(schema.commissionInvoices).set({ ...c.values, updatedAt: new Date() }).where(eq(schema.commissionInvoices.id, id));
  refresh();
  return {};
}

export async function deleteInvoice(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!UUID.test(id)) return { error: "Facture inconnue." };
  await db.delete(schema.commissionInvoices).where(eq(schema.commissionInvoices.id, id));
  refresh();
  return {};
}

function cleanPrestataire(input: PrestataireInput): { values: Partial<typeof schema.prestataires.$inferInsert> } | { error: string } {
  const v: Partial<typeof schema.prestataires.$inferInsert> = {};
  if (input.name !== undefined) {
    const name = input.name.trim().slice(0, 120);
    if (!name) return { error: "Renseignez le nom." };
    v.name = name;
  }
  if (input.memberId !== undefined) v.memberId = input.memberId.trim() || null;
  if (input.entity !== undefined) {
    if (!isEntity(input.entity)) return { error: "Statut juridique inconnu." };
    v.entity = input.entity;
  }
  if (input.vatRate !== undefined) {
    const r = parseVat(input.vatRate);
    if (r === "invalid") return { error: `Taux de TVA illisible : « ${input.vatRate} ».` };
    v.vatRate = r;
  }
  if (input.active !== undefined) v.active = Boolean(input.active);
  return { values: v };
}

const duplicate = (e: unknown) => (e as { code?: string })?.code === "23505";

export async function addPrestataire(input: PrestataireInput): Promise<ActionResult> {
  await requireAdmin();
  const c = cleanPrestataire(input);
  if ("error" in c) return c;
  if (!c.values.name) return { error: "Renseignez le nom." };
  try {
    await db.insert(schema.prestataires).values({ ...c.values, name: c.values.name });
  } catch (e) {
    if (duplicate(e)) return { error: "Ce prestataire existe déjà." };
    throw e;
  }
  refresh();
  return {};
}

export async function updatePrestataire(id: string, input: PrestataireInput): Promise<ActionResult> {
  await requireAdmin();
  if (!UUID.test(id)) return { error: "Prestataire inconnu." };
  const c = cleanPrestataire(input);
  if ("error" in c) return c;
  try {
    await db.update(schema.prestataires).set({ ...c.values, updatedAt: new Date() }).where(eq(schema.prestataires.id, id));
  } catch (e) {
    if (duplicate(e)) return { error: "Ce nom est déjà pris." };
    throw e;
  }
  refresh();
  return {};
}

/** Un prestataire qui a des factures ne se supprime pas : le passer inactif. */
export async function deletePrestataire(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!UUID.test(id)) return { error: "Prestataire inconnu." };
  const [{ n }] = await db.select({ n: count() }).from(schema.commissionInvoices).where(eq(schema.commissionInvoices.prestataireId, id));
  if (n > 0) return { error: `Ce prestataire a ${n} facture${n > 1 ? "s" : ""} : décochez « Actif » plutôt que de le supprimer.` };
  await db.delete(schema.prestataires).where(eq(schema.prestataires.id, id));
  refresh();
  return {};
}
