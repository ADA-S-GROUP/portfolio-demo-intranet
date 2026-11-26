import "server-only";

const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const config = {
  allowedDomains: list(process.env.ALLOWED_DOMAINS ?? "demo.example"),
  adminEmails: list(process.env.ADMIN_EMAILS),
  /** Founders permanents (échelon au-dessus d'admin), en plus de ceux nommés dans Administration › Utilisateurs. */
  founderEmails: list(process.env.FOUNDER_EMAILS),
  totpIssuer: process.env.TOTP_ISSUER ?? "Portail Démo",
  mail: {
    brevoApiKey: process.env.BREVO_API_KEY ?? "",
    fromEmail: process.env.MAIL_FROM_EMAIL ?? "notifications@demo.example",
    fromName: process.env.MAIL_FROM_NAME ?? "Portail Démo",
  },
  isProd: process.env.NODE_ENV === "production",
} as const;

/** Durées et plafonds de sécurité — les modifier ici uniquement. */
export const AUTH = {
  EMAIL_CODE_TTL_MS: 5 * 60_000, // code email valable 5 min
  CHALLENGE_TTL_MS: 15 * 60_000, // parcours de connexion complet
  SESSION_TTL_MS: 7 * 24 * 3600_000, // session 7 jours
  MAX_ATTEMPTS: 5, // essais par code
  MAX_CODES_PER_WINDOW: 3, // envois de code email…
  CODES_WINDOW_MS: 15 * 60_000, // …par tranche de 15 min et par adresse
  RESEND_COOLDOWN_MS: 45_000, // délai mini entre deux renvois
} as const;
