"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { isDomainMember, isEnvAdmin, isEnvFounder } from "@/lib/auth/access";
import { audit } from "@/lib/auth/audit";

/**
 * Rôle d'une adresse du domaine : membre, admin ou founder (échelon au-dessus d'admin, un founder est aussi admin).
 * Seul un founder nomme ou retire un founder, et un admin ne touche pas au rôle d'un founder. Les rôles permanents
 * (ADMIN_EMAILS, FOUNDER_EMAILS) ne se modifient pas d'ici, et on ne change pas son propre rôle.
 */
export async function setRole(fd: FormData): Promise<void> {
  const me = await requireAdmin();
  const id = String(fd.get("id") ?? "");
  const value = String(fd.get("role") ?? "");
  if (value !== "member" && value !== "admin" && value !== "founder") return;
  const u = schema.users;
  const [row] = await db.select({ id: u.id, email: u.email, isAdmin: u.isAdmin, isFounder: u.isFounder }).from(u).where(eq(u.id, id)).limit(1);
  if (!row || row.id === me.id || !isDomainMember(row.email) || isEnvFounder(row.email)) return;
  const wasFounder = row.isFounder;
  if ((wasFounder || value === "founder") && !me.founder) return;
  if (isEnvAdmin(row.email) && value === "member") return;
  const isFounder = value === "founder";
  const isAdmin = value !== "member";
  if (isFounder === wasFounder && isAdmin === row.isAdmin) return;
  await db.update(u).set({ isAdmin, isFounder }).where(eq(u.id, id));
  if (isFounder !== wasFounder) await audit(isFounder ? "founder_granted" : "founder_revoked", row.email, { by: me.email });
  if (isAdmin !== row.isAdmin) await audit(isAdmin ? "admin_granted" : "admin_revoked", row.email, { by: me.email });
  revalidatePath("/", "layout");
}

/** Nom affiché d'une personne (ticketing : « Posée par », « Pour qui »). Vide = prénom tiré de l'adresse. */
export async function setDisplayName(fd: FormData): Promise<void> {
  await requireAdmin();
  const id = String(fd.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  await db.update(schema.users).set({ name: name || null }).where(eq(schema.users.id, id));
  revalidatePath("/admin/utilisateurs");
  revalidatePath("/operations/ticketing");
}
