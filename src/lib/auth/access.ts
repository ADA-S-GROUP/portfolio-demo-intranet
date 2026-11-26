import "server-only";
import { and, eq, isNull, gt, or } from "drizzle-orm";
import { db, schema } from "../db";
import { config } from "../config";

export const normalizeEmail = (raw: string) => raw.trim().toLowerCase();
export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;

export const domainOf = (email: string) => email.split("@")[1] ?? "";
export const isDomainMember = (email: string) => config.allowedDomains.includes(domainOf(email));

/** Invité présent dans la liste blanche, non révoqué, non expiré. */
export async function isActiveGuest(email: string): Promise<boolean> {
  const rows = await db
    .select({ email: schema.guestAccess.email })
    .from(schema.guestAccess)
    .where(
      and(
        eq(schema.guestAccess.email, email),
        isNull(schema.guestAccess.revokedAt),
        or(isNull(schema.guestAccess.expiresAt), gt(schema.guestAccess.expiresAt, new Date())),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Règle d'accès unique, rejouée à chaque requête authentifiée. */
export async function isAllowed(email: string): Promise<boolean> {
  // Démo : toute adresse valide entre ; hors domaine de l'équipe, elle entre comme invitée.
  return isValidEmail(email) || isDomainMember(email) || (await isActiveGuest(email));
}

/** Admin permanent : adresse listée dans la variable ADMIN_EMAILS (non modifiable depuis l'intranet). */
export const isEnvAdmin = (email: string) => config.adminEmails.includes(email);

/** Founder permanent : adresse listée dans la variable FOUNDER_EMAILS (non modifiable depuis l'intranet). */
export const isEnvFounder = (email: string) => config.founderEmails.includes(email);

/**
 * Founder = échelon au-dessus d'admin (contenus réservés aux associés) : FOUNDER_EMAILS, ou adresse du domaine nommée
 * founder dans Administration › Utilisateurs (`users.is_founder`). Un invité n'est jamais founder.
 */
export const isFounderFor = (email: string, isFounder = false) => isEnvFounder(email) || (isDomainMember(email) && isFounder);

/**
 * Admin = ADMIN_EMAILS, founder, ou adresse du domaine nommée admin dans Administration › Utilisateurs
 * (`users.is_admin`). Un invité n'est jamais admin.
 */
export function roleFor(email: string, isAdmin = false, isFounder = false): "admin" | "member" | "guest" {
  if (isEnvAdmin(email) || isFounderFor(email, isFounder)) return "admin";
  if (!isDomainMember(email)) return "guest";
  return isAdmin ? "admin" : "member";
}
