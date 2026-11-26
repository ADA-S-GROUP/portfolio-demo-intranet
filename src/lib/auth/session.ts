import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { asc, eq, lt } from "drizzle-orm";
import { db, schema } from "../db";
import { AUTH, config } from "../config";
import { randomToken, sha256 } from "./crypto";
import { clientInfo } from "./audit";
import { isAllowed, isFounderFor, roleFor } from "./access";

export const SESSION_COOKIE = "demo_session";

/** `founder` = échelon au-dessus d'admin (un founder est toujours admin). */
export type CurrentUser = { id: string; email: string; name: string | null; role: "admin" | "member" | "guest"; founder: boolean };

export async function createSession(userId: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + AUTH.SESSION_TTL_MS);
  const { ip, userAgent } = await clientInfo();
  await db.insert(schema.sessions).values({ idHash: sha256(token), userId, expiresAt, ip, userAgent });
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, userId));
  // ménage opportuniste
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/**
 * Utilisateur courant, ou null. Revalide à chaque requête :
 * session non expirée, compte actif, et adresse toujours autorisée (invité révoqué = coupé immédiatement).
 */
export const DEMO_AS_COOKIE = "demo_as";

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  let u: typeof schema.users.$inferSelect | null = null;
  if (token) {
    const rows = await db
      .select({ s: schema.sessions, u: schema.users })
      .from(schema.sessions)
      .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
      .where(eq(schema.sessions.idHash, sha256(token)))
      .limit(1);
    const row = rows[0];
    if (row && row.s.expiresAt >= new Date() && !row.u.disabled && row.u.totpEnabled) u = row.u;
  }
  // Démo : sans session, on visite le portail sous le profil choisi dans le bandeau (par défaut, le premier founder).
  if (!u) u = await demoVisitor(jar.get(DEMO_AS_COOKIE)?.value);
  if (!u || !(await isAllowed(u.email))) return null;
  // Rôle recalculé à chaque requête (ADMIN_EMAILS, is_admin, domaine / invité) : un changement s'applique sans reconnexion.
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: roleFor(u.email, u.isAdmin, u.isFounder),
    founder: isFounderFor(u.email, u.isFounder),
  };
});

/** Démo : le profil sous lequel on visite le portail sans être connecté. */
async function demoVisitor(id: string | undefined) {
  if (id && /^[0-9a-f-]{36}$/.test(id)) {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
    if (u && !u.disabled) return u;
  }
  const [u] = await db.select().from(schema.users).where(eq(schema.users.isFounder, true)).orderBy(asc(schema.users.createdAt)).limit(1);
  return u ?? null;
}

/** Démo : profils proposés dans le bandeau « Voir en tant que ». */
export async function demoProfiles() {
  return db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, isAdmin: schema.users.isAdmin, isFounder: schema.users.isFounder })
    .from(schema.users)
    .where(eq(schema.users.disabled, false))
    .orderBy(asc(schema.users.createdAt));
}

/** À appeler en tête de chaque page, route ou action protégée. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

/** Contenus et réglages réservés aux founders. */
export async function requireFounder(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.founder) redirect("/");
  return user;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.idHash, sha256(token)));
  jar.delete(SESSION_COOKIE);
}
