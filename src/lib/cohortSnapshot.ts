/**
 * Vue cohortes, mode « Comparer à une photo passée » : le tableau des cohortes tel qu'il était à la fin d'un jour passé,
 * face à celui d'aujourd'hui. Rien n'est historisé : la photo est reconstituée à partir des dates des étapes (un lead
 * compte s'il était entré ce jour-là, une étape si elle avait eu lieu ce jour-là). Paramètre d'URL `photo`.
 * Requête dans queries/maturity.ts (getCohortSnapshots) ; ici les règles partagées avec la page.
 */

import type { SearchParams } from "@/lib/filters";

/** Raccourcis proposés, du plus proche au plus lointain. */
export const PHOTO_PRESETS = [
  { key: "1s", label: "Il y a 1 semaine", days: 7, months: 0 },
  { key: "2s", label: "Il y a 2 semaines", days: 14, months: 0 },
  { key: "1m", label: "Il y a 1 mois", days: 0, months: 1 },
  { key: "3m", label: "Il y a 3 mois", days: 0, months: 3 },
] as const;

export type Photo = { key: string; date: string; label: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Jour décalé de `days` jours et `months` mois (fin de mois ramenée au dernier jour : 31 oct. − 1 mois = 30 sept.). */
export function shiftDate(d: string, days: number, months = 0): string {
  const x = new Date(`${d}T00:00:00Z`);
  if (months) {
    const day = x.getUTCDate();
    x.setUTCDate(1);
    x.setUTCMonth(x.getUTCMonth() - months);
    const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
    x.setUTCDate(Math.min(day, last));
  }
  x.setUTCDate(x.getUTCDate() - days);
  return x.toISOString().slice(0, 10);
}

const fmtDay = (d: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** Photo demandée dans l'URL (raccourci ou date AAAA-MM-JJ antérieure à aujourd'hui), null sinon. */
export function parsePhoto(sp: SearchParams, today: string): Photo | null {
  const raw = (Array.isArray(sp.photo) ? sp.photo[0] : sp.photo) ?? "";
  const preset = PHOTO_PRESETS.find((p) => p.key === raw);
  if (preset) {
    const date = shiftDate(today, preset.days, preset.months);
    return { key: preset.key, date, label: `${preset.label.toLowerCase()} (${fmtDay(date)})` };
  }
  if (DATE.test(raw) && new Date(`${raw}T00:00:00Z`).toISOString().slice(0, 10) === raw && raw < today) {
    return { key: raw, date: raw, label: `le ${fmtDay(raw)}` };
  }
  return null;
}

/** Étapes comparées, dans l'ordre du parcours. */
export type SnapStep = "r0" | "r1" | "hub" | "kyc" | "clients" | "repeaters";
export type SnapCounts = { leads: number } & Record<SnapStep, number>;
/** Une cohorte aux deux dates ; `then` = null si elle n'existait pas encore à la date de la photo. */
export type SnapRow = { start: string; label: string; then: SnapCounts | null; now: SnapCounts };
