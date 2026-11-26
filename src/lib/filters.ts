/** Lecture sûre des filtres passés dans l'URL (formulaires GET des tableaux de bord). */
export type SearchParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Granularity = "week" | "month";

export type DashboardFilters = {
  from: string | null; // AAAA-MM-JJ inclus
  to: string | null; // AAAA-MM-JJ inclus
  granularity: Granularity;
  expert: string | null; // uuid conseiller
  assigned: string | null; // uuid assigned_to
  /** Sources renseignées dans Attio : source trackée niveaux 1 et 2, lead channel (« (non renseigné) » = champ vide). */
  l1: string | null;
  l2: string | null;
  channel: string | null;
  /** Opération (obj_operations.record_id) : leads ayant au moins une souscription dessus. */
  operation: string | null;
};

/** Date AAAA-MM-JJ réelle (refuse 2026-02-31 que Postgres rejetterait). */
const realDate = (v: string) => DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

export function parseFilters(sp: SearchParams): DashboardFilters {
  const date = (k: string) => (realDate(one(sp[k])) ? one(sp[k]) : null);
  const uuid = (k: string) => (UUID.test(one(sp[k])) ? one(sp[k]).toLowerCase() : null);
  const text = (k: string) => {
    const v = one(sp[k]).trim();
    return v && v.length <= 120 ? v : null;
  };
  let from = date("du");
  let to = date("au");
  if (from && to && from > to) [from, to] = [to, from];
  return {
    from,
    to,
    granularity: one(sp.g) === "mois" ? "month" : "week",
    expert: uuid("expert"),
    assigned: uuid("assigne"),
    l1: text("l1"),
    l2: text("l2"),
    channel: text("lc"),
    operation: uuid("operation"),
  };
}

const shift = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};

/** Plage des `days` derniers jours complets (jusqu'à hier, heure de Paris), au format des paramètres d'URL. */
export function lastDays(days: number): { du: string; au: string } {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  return { du: shift(today, -days), au: shift(today, -1) };
}

/** Aujourd'hui, heure de Paris (AAAA-MM-JJ). */
export const todayParisDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

/* ───────────────────────── Vue globale : période et comparaison ───────────────────────── */

export type Range = { from: string | null; to: string | null };

/** Filtres de la Vue globale : une période (bornes incluses), un conseiller et les sources Attio du lead. */
export type GlobalFilters = Range & Pick<DashboardFilters, "expert" | "l1" | "l2" | "channel" | "operation">;

export function parseGlobalFilters(sp: SearchParams): GlobalFilters {
  const f = parseFilters(sp);
  return { from: f.from, to: f.to, expert: f.expert, l1: f.l1, l2: f.l2, channel: f.channel, operation: f.operation };
}

/** Paramètres d'URL du segment de leads (Conseiller, assigné, sources Attio, opération), à conserver d'un lien à l'autre. */
export function segmentParams(f: Partial<Pick<DashboardFilters, "expert" | "assigned" | "l1" | "l2" | "channel" | "operation">>): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.expert) out.expert = f.expert;
  if (f.assigned) out.assigne = f.assigned;
  if (f.l1) out.l1 = f.l1;
  if (f.l2) out.l2 = f.l2;
  if (f.channel) out.lc = f.channel;
  if (f.operation) out.operation = f.operation;
  return out;
}

export type CompareUnit = "mois" | "semaine" | "dates";
export type CompareRef = "precedente" | "an";

export type Comparison = {
  unit: CompareUnit;
  ref: CompareRef;
  /** Valeur choisie : mois AAAA-MM, lundi de la semaine AAAA-MM-JJ, ou null pour des dates libres. */
  pick: string | null;
  current: { from: string; to: string };
  previous: { from: string; to: string };
  currentLabel: string;
  previousLabel: string;
  /** Période en cours : les deux périodes sont coupées au même nombre de jours écoulés (comparaison « à date »). */
  toDate: boolean;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthEnd = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};
const addMonths = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  const i = y * 12 + mo - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};
/** Même jour l'année précédente ; le 29 février devient le 28. */
const minusYear = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** Lundi de la semaine d'une date. */
export const mondayOf = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  return shift(d, -((x.getUTCDay() + 6) % 7));
};

const frDay = (d: string) => d.split("-").reverse().join("/");
const monthName = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, mo - 1, 1)));
};
const rangeLabel = (unit: CompareUnit, from: string, to: string) =>
  unit === "mois" ? monthName(from.slice(0, 7)) : unit === "semaine" ? `semaine du ${frDay(from)}` : `du ${frDay(from)} au ${frDay(to)}`;

/**
 * Mode comparaison de la Vue globale (paramètre `cmp`). Les périodes sont contraintes pour rester comparables :
 * un mois entier face au mois précédent ou au même mois l'an dernier, une semaine (lundi → dimanche) face à la
 * précédente ou à la même semaine l'an dernier (52 semaines plus tôt, mêmes jours), des dates libres face aux mêmes
 * dates l'an dernier seulement. Une période en cours est comparée « à date » : même nombre de jours écoulés.
 */
export function parseComparison(sp: SearchParams): Comparison | null {
  const cmp = one(sp.cmp);
  if (cmp !== "precedente" && cmp !== "an") return null;
  const unitRaw = one(sp.unite);
  const unit: CompareUnit = unitRaw === "semaine" || unitRaw === "dates" ? unitRaw : "mois";
  const today = todayParisDate();
  let ref: CompareRef = cmp;
  let pick: string | null = null;
  let cur: { from: string; to: string };
  let prev: { from: string; to: string };

  if (unit === "mois") {
    pick = MONTH.test(one(sp.mois)) && one(sp.mois) <= today.slice(0, 7) ? one(sp.mois) : today.slice(0, 7);
    cur = { from: `${pick}-01`, to: monthEnd(pick) };
    const pm = addMonths(pick, ref === "an" ? -12 : -1);
    prev = { from: `${pm}-01`, to: monthEnd(pm) };
  } else if (unit === "semaine") {
    const raw = one(sp.semaine);
    pick = realDate(raw) && raw <= today ? mondayOf(raw) : mondayOf(today);
    cur = { from: pick, to: shift(pick, 6) };
    const back = ref === "an" ? 364 : 7;
    prev = { from: shift(pick, -back), to: shift(pick, 6 - back) };
  } else {
    ref = "an";
    const f = parseFilters(sp);
    const to = f.to ?? shift(today, -1);
    const from = f.from ?? shift(to, -29);
    cur = { from, to };
    prev = { from: minusYear(from), to: minusYear(to) };
  }

  // Période en cours : on coupe les deux périodes au même nombre de jours écoulés, jusqu'à hier (dernier jour
  // complet), ou aujourd'hui si la période commence aujourd'hui
  let toDate = false;
  if (cur.to >= today && cur.from <= today) {
    const end = cur.from < today ? shift(today, -1) : today;
    const elapsed = daysBetween(cur.from, end);
    cur = { ...cur, to: end };
    prev = { ...prev, to: shift(prev.from, elapsed) };
    toDate = true;
  }
  const suffix = (r: { from: string; to: string }) => (toDate && unit !== "dates" ? ` (${frDay(r.from).slice(0, 5)} → ${frDay(r.to).slice(0, 5)})` : "");
  return {
    unit,
    ref,
    pick,
    current: cur,
    previous: prev,
    currentLabel: rangeLabel(unit, cur.from, cur.to) + suffix(cur),
    previousLabel: rangeLabel(unit, prev.from, prev.to) + suffix(prev),
    toDate,
  };
}

/** Les `n` derniers mois (le plus récent d'abord), pour le mode comparaison. */
export function monthOptions(today: string, n = 24): { value: string; label: string }[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const k = y * 12 + (m - 1) - i;
    const value = `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`;
    return { value, label: i === 0 ? `${monthName(value)} (en cours)` : monthName(value) };
  });
}

/** Numéro de semaine ISO d'un lundi. */
function isoWeek(monday: string): number {
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3); // jeudi de la semaine : il fixe l'année ISO
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1);
  return 1 + Math.floor((d.getTime() - jan1) / 86_400_000 / 7);
}

/** Les `n` dernières semaines (lundi), la plus récente d'abord. */
export function weekOptions(today: string, n = 52): { value: string; label: string }[] {
  const monday = mondayOf(today);
  return Array.from({ length: n }, (_, i) => {
    const value = shift(monday, -7 * i);
    return { value, label: `S${isoWeek(value)} · du ${frDay(value)}${i === 0 ? " (en cours)" : ""}` };
  });
}
