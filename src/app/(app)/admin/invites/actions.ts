"use server";

import { revalidatePath } from "next/cache";
import { eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { isDomainMember, isValidEmail, normalizeEmail } from "@/lib/auth/access";
import { audit } from "@/lib/auth/audit";

export type GuestFormState = { error?: string; info?: string };

/** Autorise (ou réactive) une adresse hors domaine. */
export async function addGuest(_: GuestFormState, fd: FormData): Promise<GuestFormState> {
  const admin = await requireAdmin();
  const email = normalizeEmail(String(fd.get("email") ?? ""));
  const note = String(fd.get("note") ?? "").trim().slice(0, 200) || null;
  const rawExpires = String(fd.get("expires") ?? "").trim();

  if (!isValidEmail(email)) return { error: "Adresse email invalide." };
  if (isDomainMember(email)) return { error: "Cette adresse fait partie du domaine autorisé : elle a déjà accès." };
  let expiresAt: Date | null = null;
  if (rawExpires) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawExpires)) return { error: "Date d'expiration invalide." };
    expiresAt = new Date(`${rawExpires}T23:59:59+02:00`);
    if (expiresAt < new Date()) return { error: "La date d'expiration est déjà passée." };
  }

  await db
    .insert(schema.guestAccess)
    .values({ email, note, expiresAt, invitedBy: admin.id })
    .onConflictDoUpdate({
      target: schema.guestAccess.email,
      set: { note, expiresAt, revokedAt: null, invitedBy: admin.id },
    });
  await audit("guest_added", email, { by: admin.email, expiresAt: rawExpires || null });
  revalidatePath("/admin/invites");
  return { info: `${email} peut maintenant se connecter à l'intranet.` };
}

/** Révoque un invité et coupe immédiatement ses sessions. */
export async function revokeGuest(fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const email = normalizeEmail(String(fd.get("email") ?? ""));
  if (!isValidEmail(email)) return;
  await db.update(schema.guestAccess).set({ revokedAt: sql`now()` }).where(eq(schema.guestAccess.email, email));
  const users = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (users.length) await db.delete(schema.sessions).where(inArray(schema.sessions.userId, users.map((u) => u.id)));
  await audit("guest_revoked", email, { by: admin.email });
  revalidatePath("/admin/invites");
}
