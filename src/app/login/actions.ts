"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { AUTH } from "@/lib/config";
import { isAllowed, isValidEmail, normalizeEmail, roleFor } from "@/lib/auth/access";
import { audit } from "@/lib/auth/audit";
import { decrypt, encrypt, hashCode, safeEqualHex } from "@/lib/auth/crypto";
import { generateTotpSecret, verifyTotp } from "@/lib/auth/totp";
import {
  endChallenge,
  getChallenge,
  issueEmailCode,
  startChallenge,
  tooManyCodes,
  updateChallenge,
  type Challenge,
} from "@/lib/auth/challenge";
import { createSession, destroySession } from "@/lib/auth/session";
import { sendMail, totpResetNoticeEmail } from "@/lib/mail";

export type FormState = { error?: string; info?: string };

const EXPIRED = "Ce parcours de connexion a expiré. Recommencez.";
const TOO_MANY = "Trop de demandes pour cette adresse. Réessayez dans quelques minutes.";
const BAD_CODE = "Code incorrect.";

const readCode = (fd: FormData) => String(fd.get("code") ?? "").replace(/\s/g, "");

async function findUser(email: string) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  return u ?? null;
}

/** Consomme un essai. Plafond atteint : le parcours est détruit et on repart de l'email. */
async function spendAttempt(ch: Challenge): Promise<void> {
  if (ch.attempts >= AUTH.MAX_ATTEMPTS) {
    await endChallenge(ch.idHash);
    await audit("locked", ch.email, { step: ch.step });
    redirect("/login?raison=bloque");
  }
  await updateChallenge(ch.idHash, { attempts: ch.attempts + 1 });
}

/* 1 ─ Saisie de l'email */
export async function submitEmail(_: FormState, fd: FormData): Promise<FormState> {
  const email = normalizeEmail(String(fd.get("email") ?? ""));
  if (!isValidEmail(email)) return { error: "Adresse email invalide." };

  const allowed = await isAllowed(email);
  const user = allowed ? await findUser(email) : null;
  if (user?.disabled) return { error: "Ce compte est désactivé. Contactez l'administrateur." };

  if (user?.totpEnabled) {
    await startChallenge({ email, allowed, step: "totp" });
    redirect("/login/totp");
  }

  if (await tooManyCodes(email)) return { error: TOO_MANY };
  const ch = await startChallenge({ email, allowed, step: "email_code" });
  if (!allowed) await audit("denied", email);
  try {
    await issueEmailCode(ch);
  } catch (e) {
    console.error("[mail]", e);
    return { error: "L'envoi du code a échoué. Réessayez dans un instant." };
  }
  redirect("/login/code");
}

/* 2 ─ Code reçu par email */
export async function verifyEmailCode(_: FormState, fd: FormData): Promise<FormState> {
  const ch = await getChallenge("email_code");
  if (!ch) return { error: EXPIRED };
  await spendAttempt(ch);

  const code = readCode(fd);
  const valid =
    ch.allowed &&
    ch.codeHash !== null &&
    ch.codeExpiresAt !== null &&
    ch.codeExpiresAt > new Date() &&
    /^\d{6}$/.test(code) &&
    safeEqualHex(ch.codeHash, hashCode(ch.idHash, code));

  if (!valid) {
    if (ch.codeExpiresAt && ch.codeExpiresAt <= new Date()) return { error: "Ce code a expiré. Demandez-en un nouveau." };
    return { error: BAD_CODE };
  }

  // L'adresse est prouvée : on crée le compte au besoin, puis on enrôle (ou ré-enrôle) Google Authenticator.
  const existing = await findUser(ch.email);
  if (!existing) {
    await db.insert(schema.users).values({ email: ch.email, role: roleFor(ch.email) });
    await audit("user_created", ch.email);
  } else if (existing.totpEnabled && ch.purpose === "login") {
    // Cas limite : l'utilisateur a activé le TOTP entre-temps → on repasse par l'écran TOTP.
    await updateChallenge(ch.idHash, { step: "totp", attempts: 0, codeHash: null });
    redirect("/login/totp");
  }

  await updateChallenge(ch.idHash, {
    step: "totp_setup",
    attempts: 0,
    codeHash: null,
    pendingTotpSecretEnc: encrypt(generateTotpSecret()),
  });
  await audit("email_verified", ch.email, { purpose: ch.purpose });
  redirect("/login/setup");
}

export async function resendCode(): Promise<FormState> {
  const ch = await getChallenge("email_code");
  if (!ch) return { error: EXPIRED };
  if (ch.codeSentAt && Date.now() - ch.codeSentAt.getTime() < AUTH.RESEND_COOLDOWN_MS)
    return { error: "Patientez quelques secondes avant de redemander un code." };
  if (await tooManyCodes(ch.email)) return { error: TOO_MANY };
  try {
    await issueEmailCode(ch);
  } catch (e) {
    console.error("[mail]", e);
    return { error: "L'envoi du code a échoué. Réessayez dans un instant." };
  }
  return { info: "Un nouveau code vient d'être envoyé. L'ancien n'est plus valable." };
}

/* 3a ─ Enrôlement Google Authenticator (1re connexion ou réinitialisation) */
export async function confirmTotpSetup(_: FormState, fd: FormData): Promise<FormState> {
  const ch = await getChallenge("totp_setup");
  if (!ch?.pendingTotpSecretEnc) return { error: EXPIRED };
  await spendAttempt(ch);

  const secret = decrypt(ch.pendingTotpSecretEnc);
  const step = verifyTotp(secret, readCode(fd), null);
  if (step === null) return { error: "Code incorrect. Vérifiez que vous avez bien scanné le dernier QR code affiché." };

  const [user] = await db
    .update(schema.users)
    .set({ totpSecretEnc: encrypt(secret), totpEnabled: true, totpLastStep: step })
    .where(eq(schema.users.email, ch.email))
    .returning();

  if (ch.purpose === "reset") {
    // Toutes les anciennes sessions tombent, et l'utilisateur est prévenu.
    await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
    await sendMail({ to: ch.email, ...totpResetNoticeEmail() }).catch((e) => console.error("[mail]", e));
  }
  await audit(ch.purpose === "reset" ? "totp_reset" : "totp_enrolled", ch.email);
  await endChallenge(ch.idHash);
  await createSession(user.id);
  await audit("login", ch.email, { method: "totp_setup" });
  redirect("/");
}

/* 3b ─ Connexion courante : code Google Authenticator */
export async function verifyTotpCode(_: FormState, fd: FormData): Promise<FormState> {
  const ch = await getChallenge("totp");
  if (!ch) return { error: EXPIRED };
  await spendAttempt(ch);

  const user = ch.allowed ? await findUser(ch.email) : null;
  if (!user?.totpEnabled || user.disabled) return { error: BAD_CODE };

  // Démo : les comptes fictifs n'ont pas de secret enregistré ; le code de démonstration suffit.
  const step = verifyTotp(user.totpSecretEnc ? decrypt(user.totpSecretEnc) : "", readCode(fd), null);
  if (step === null) {
    await audit("totp_failed", ch.email);
    return { error: BAD_CODE };
  }
  await db.update(schema.users).set({ totpLastStep: step }).where(eq(schema.users.id, user.id));
  await endChallenge(ch.idHash);
  await createSession(user.id);
  await audit("login", ch.email, { method: "totp" });
  redirect("/");
}

/* Téléphone perdu : preuve par email, puis ré-enrôlement */
export async function startRecovery(): Promise<FormState> {
  const ch = await getChallenge("totp");
  if (!ch) return { error: EXPIRED };
  if (await tooManyCodes(ch.email)) return { error: TOO_MANY };
  await endChallenge(ch.idHash);
  const fresh = await startChallenge({ email: ch.email, allowed: ch.allowed, step: "email_code", purpose: "reset" });
  await audit("recovery_started", ch.email);
  try {
    await issueEmailCode(fresh);
  } catch (e) {
    console.error("[mail]", e);
    return { error: "L'envoi du code a échoué. Réessayez dans un instant." };
  }
  redirect("/login/code");
}

export async function restartLogin() {
  const ch = await getChallenge();
  await endChallenge(ch?.idHash);
  redirect("/login");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
