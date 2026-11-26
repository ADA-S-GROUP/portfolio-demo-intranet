/** Formats d'affichage (fr-FR). */
const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtInt = (n: number) => nf0.format(Math.round(n));
export const fmtEur = (n: number) => `${nf0.format(Math.round(n))}\u00a0€`;
export const fmtEurCents = (n: number) => `${nf2.format(n)}\u00a0€`;
export const fmtPct = (part: number, total: number) => (total > 0 ? `${nf1.format((100 * part) / total)} %` : "–");

/** Montant compact : 10,68 M€ · 845 k€ · 950 €. */
export function fmtEurCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${nf2.format(n / 1_000_000)}\u00a0M€`;
  if (a >= 10_000) return `${nf0.format(n / 1_000)}\u00a0k€`;
  return fmtEur(n);
}

const nfAxis = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** Graduation d'axe en euros : 12,5 M€ · 500 k€ · 0 €. */
export function fmtEurAxis(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${nfAxis.format(n / 1_000_000)}\u00a0M€`;
  if (a >= 1_000) return `${nfAxis.format(n / 1_000)}\u00a0k€`;
  return `${nf0.format(n)}\u00a0€`;
}

/** Libellé court d'un mois : « nov. », avec l'année en janvier ou si demandé (« janv. 26 »). */
export function fmtMonth(month: string, withYear = false): string {
  const [y, m] = month.split("-").map(Number);
  const opts: Intl.DateTimeFormatOptions =
    withYear || m === 1 ? { month: "short", year: "2-digit", timeZone: "UTC" } : { month: "short", timeZone: "UTC" };
  return new Intl.DateTimeFormat("fr-FR", opts).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Libellé long « 2025-11 » → « novembre 2025 ». */
export function fmtMonthLong(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

/** Texte comparable pour une recherche : minuscules, sans accents. */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
