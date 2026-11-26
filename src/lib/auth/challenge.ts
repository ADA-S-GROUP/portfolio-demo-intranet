import { DEMO } from "@/demo/config";
import "server-only";
import { cookies } from "next/headers";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { db, schema } from "../db";
import { AUTH, config } from "../config";
import { hashCode, randomCode, randomToken, sha256 } from "./crypto";
import { loginCodeEmail, sendMail } from "../mail";
import { audit } from "./audit";

export const CHALLENGE_COOKIE = "cp_login";

export type Challenge = typeof schema.loginChallenges.$inferSelect;
type Step = Challenge["step"];

export async function startChallenge(values: {
  email: string;
  allowed: boolean;
  step: Step;
  purpose?: "login" | "reset";
}): Promise<Challenge> {
  const token = randomToken();
  const [row] = await db
    .insert(schema.loginChallenges)
    .values({ idHash: sha256(token), purpose: "login", ...values, expiresAt: new Date(Date.now() + AUTH.CHALLENGE_TTL_MS) })
    .returning();
  await db.delete(schema.loginChallenges).where(lt(schema.loginChallenges.expiresAt, new Date()));
  (await cookies()).set(CHALLENGE_COOKIE, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: "lax",
    path: "/login",
    maxAge: AUTH.CHALLENGE_TTL_MS / 1000,
  });
  return row;
}

export async function getChallenge(expected?: Step): Promise<Challenge | null> {
  const token = (await cookies()).get(CHALLENGE_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select()
    .from(schema.loginChallenges)
    .where(and(eq(schema.loginChallenges.idHash, sha256(token)), gt(schema.loginChallenges.expiresAt, new Date())))
    .limit(1);
  if (!row || (expected && row.step !== expected)) return null;
  return row;
}

export async function updateChallenge(idHash: string, patch: Partial<Challenge>) {
  await db.update(schema.loginChallenges).set(patch).where(eq(schema.loginChallenges.idHash, idHash));
}

export async function endChallenge(idHash?: string) {
  if (idHash) await db.delete(schema.loginChallenges).where(eq(schema.loginChallenges.idHash, idHash));
  (await cookies()).delete({ name: CHALLENGE_COOKIE, path: "/login" });
}

/** Plafond d'envois de codes email par adresse. */
export async function tooManyCodes(email: string): Promise<boolean> {
  const since = new Date(Date.now() - AUTH.CODES_WINDOW_MS);
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.authEvents)
    .where(and(eq(schema.authEvents.email, email), eq(schema.authEvents.type, "code_sent"), gt(schema.authEvents.createdAt, since)));
  return n >= AUTH.MAX_CODES_PER_WINDOW;
}

/**
 * Génère un nouveau code (l'ancien devient invalide), remet les essais à zéro et l'envoie.
 * Pour une adresse non autorisée : rien n'est envoyé, mais le parcours se comporte à l'identique.
 */
export async function issueEmailCode(ch: Challenge) {
  const code = DEMO.code; // démo : aucun email envoyé, code affiché à l'écran
  const now = new Date();
  await updateChallenge(ch.idHash, {
    step: "email_code",
    codeHash: ch.allowed ? hashCode(ch.idHash, code) : null,
    codeExpiresAt: new Date(now.getTime() + AUTH.EMAIL_CODE_TTL_MS),
    codeSentAt: now,
    attempts: 0,
  });
  await audit("code_sent", ch.email, { purpose: ch.purpose, delivered: ch.allowed });
  if (ch.allowed) await sendMail({ to: ch.email, ...loginCodeEmail(code, ch.purpose) });
}
