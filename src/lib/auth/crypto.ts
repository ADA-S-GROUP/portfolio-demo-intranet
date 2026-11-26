import { DEMO } from "@/demo/config";
import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

function masterSecret(): Buffer {
  const s = process.env.AUTH_SECRET || DEMO.authSecret;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET manquant ou trop court (32 caractères min.)");
  return Buffer.from(s, "utf8");
}

function deriveKey(label: string): Buffer {
  return Buffer.from(hkdfSync("sha256", masterSecret(), Buffer.alloc(0), label, 32));
}

/** Jeton opaque pour cookies (256 bits). */
export const randomToken = () => randomBytes(32).toString("base64url");

/** Ce qu'on stocke en base à la place du jeton. */
export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** Code à 6 chiffres, tirage uniforme. */
export const randomCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");

/** Empreinte d'un code email, liée au parcours pour empêcher toute réutilisation ailleurs. */
export const hashCode = (challengeIdHash: string, code: string) =>
  createHmac("sha256", deriveKey("email-code")).update(`${challengeIdHash}:${code}`).digest("hex");

export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Chiffrement AES-256-GCM (secrets TOTP). Format : iv.tag.data en base64url. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", deriveKey("totp-secret"), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(payload: string): string {
  const [iv, tag, data] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", deriveKey("totp-secret"), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}
