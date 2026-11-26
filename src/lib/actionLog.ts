/**
 * Journal des actions (Opérations › Journal), règles partagées serveur / client.
 * Une action = une décision prise pour améliorer un ou plusieurs KPI, sur des cohortes précises (par date d'entrée du
 * lead) ou sur toutes les cohortes entrées à partir de sa date. Son impact est recalculé depuis la date de chaque étape.
 *
 * Impact sur une cohorte : sa part ayant atteint l'étape, jour après jour depuis le début de la cohorte. On la compare à
 * la « normale » : les BASELINE_N cohortes précédentes non visées par l'action, au même âge, car une cohorte progresse
 * toujours un peu toute seule. Effet estimé = (progression de la cohorte depuis l'action) − (progression normale sur la même période d'âge).
 */
import type { MaturityStage } from "./maturity";

export type Kpi = MaturityStage;
export const KPIS: { key: Kpi; label: string }[] = [
  { key: "r0", label: "% R0" },
  { key: "r1", label: "% R1" },
  { key: "hub", label: "% Compte Hub" },
  { key: "kyc", label: "% KYC" },
  { key: "client", label: "% Clients" },
];
export const KPI_LABEL = Object.fromEntries(KPIS.map((k) => [k.key, k.label])) as Record<Kpi, string>;
export const isKpi = (v: string): v is Kpi => KPIS.some((k) => k.key === v);

export type Scope = "cohorts" | "from_date";
export type Granularity = "week" | "month";

/**
 * Types d'action : chacun a ses champs de saisie et sa façon de mesurer l'effet. Le texte, la date et la note sont
 * communs. Ajouter un type = une entrée ici, ses champs dans `ActionDialog`, son contrôle dans `clean`
 * (operations/journal/actions.ts), sa mesure dans `src/lib/queries/actionLog.ts` et son affichage dans `ActionJournal`.
 * `pages` : onglets des tableaux de bord où le crayon le présélectionne.
 */
export type ActionKind = "cohort" | "errors";
export const ACTION_KINDS: { key: ActionKind; label: string; help: string; placeholder: string; pages: string[] }[] = [
  {
    key: "cohort",
    label: "Cohortes & KPI",
    help: "Une relance, un script, une séquence : l'effet se lit sur les taux d'étape des cohortes visées.",
    placeholder: "Ce que vous faites, concrètement : « Relance SMS + appel des KYC incomplets de W38 »",
    pages: ["/dashboards/cohortes"],
  },
  {
    key: "errors",
    label: "Stack & erreurs",
    help: "Un correctif sur un workflow ou un outil : l'effet se lit sur le volume d'erreurs, avant et après.",
    placeholder: "Ce que vous changez : « Retry Attio des workflows 11 et 21 : 5 essais à 5 s »",
    pages: ["/dashboards/erreurs"],
  },
];
export const KIND_LABEL = Object.fromEntries(ACTION_KINDS.map((k) => [k.key, k.label])) as Record<ActionKind, string>;
export const isActionKind = (v: string): v is ActionKind => ACTION_KINDS.some((k) => k.key === v);
/** Type présélectionné par le crayon selon l'onglet ouvert, sinon aucun (on choisit d'abord). */
export const kindForPage = (path: string): ActionKind | null => ACTION_KINDS.find((k) => k.pages.includes(path))?.key ?? null;

/** Cible d'une action « Stack & erreurs » : des systèmes de `error_logs`, et des codes (aucun = tous les codes). */
export type ErrorTarget = { systems: string[]; codes: string[] };

export type ActionItem = {
  id: string;
  kind: ActionKind;
  startedOn: string;
  title: string;
  note: string | null;
  /** Champs du type « cohort » (vides pour les autres). */
  kpis: Kpi[];
  scope: Scope;
  granularity: Granularity;
  cohorts: string[];
  /** Champs du type « errors » (null pour les autres). */
  errors: ErrorTarget | null;
  author: string | null;
};

/** Jours d'erreurs lus avant l'action, la référence de l'effet. */
export const ERRORS_BEFORE_DAYS = 14;

/** Nombre de cohortes précédentes qui font la « normale ». */
export const BASELINE_N = 4;
/** Nombre maximal de cohortes par action (deux ans de semaines). */
export const MAX_COHORTS = 104;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number) => {
  const d = utc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);

/** Début de la cohorte qui contient le jour `s` (lundi, ou 1er du mois). */
export function cohortStartOf(s: string, g: Granularity): string {
  const d = utc(s);
  if (g === "month") return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  return addDays(s, -((d.getUTCDay() + 6) % 7));
}
/** Cohorte précédente (ou suivante, n > 0) de `n` crans. */
export function shiftCohort(start: string, g: Granularity, n: number): string {
  if (g === "week") return addDays(start, 7 * n);
  const d = utc(start);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}

/** Libellé d'une cohorte, comme dans la Vue cohortes : 2026-W38 ou 2026-09. */
export function cohortLabel(start: string, g: Granularity): string {
  if (g === "month") return start.slice(0, 7);
  // Semaine ISO : celle qui contient le jeudi.
  const thu = utc(addDays(start, 3 - ((utc(start).getUTCDay() + 6) % 7)));
  const jan1 = Date.UTC(thu.getUTCFullYear(), 0, 1);
  const week = Math.floor((thu.getTime() - jan1) / 86_400_000 / 7) + 1;
  return `${thu.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Toutes les cohortes, de la cohorte en cours à celle du premier lead (`firstDay`), la plus récente d'abord. */
export function allCohorts(firstDay: string, today: string, g: Granularity): string[] {
  const first = cohortStartOf(firstDay < today ? firstDay : today, g);
  const out: string[] = [];
  for (let c = cohortStartOf(today, g); c >= first && out.length < 400; c = shiftCohort(c, g, -1)) out.push(c);
  return out;
}

/* ───────────────────────── Courbes d'une cohorte ───────────────────────── */

/** Part de la cohorte ayant atteint l'étape, jour par jour depuis son début (index = jours). */
export type Curve = { size: number; rates: number[] };

/** Courbe « normale » : moyenne pondérée des cohortes précédentes, jusqu'au dernier jour qu'elles ont toutes vécu. */
export function baselineCurve(curves: Curve[]): Curve | null {
  const ok = curves.filter((c) => c.size > 0);
  if (ok.length === 0) return null;
  const len = Math.min(...ok.map((c) => c.rates.length));
  const size = ok.reduce((t, c) => t + c.size, 0);
  const rates = Array.from({ length: len }, (_, d) => ok.reduce((t, c) => t + c.rates[d] * c.size, 0) / size);
  return { size, rates };
}

export type CohortImpact = {
  start: string;
  label: string;
  kpi: Kpi;
  size: number;
  /** Jour de l'action et jour d'aujourd'hui, en jours depuis le début de la cohorte. */
  actionDay: number;
  today: number;
  curve: number[];
  baseline: number[] | null;
  baselineCohorts: number;
  atAction: number;
  now: number;
  /** Progression de la normale entre les mêmes âges ; null si la normale ne couvre pas la période. */
  normalGain: number | null;
};

export function cohortImpact(start: string, g: Granularity, kpi: Kpi, actionOn: string, today: string, curve: Curve, previous: Curve[]): CohortImpact {
  const todayDay = Math.max(0, curve.rates.length - 1);
  const actionDay = Math.min(Math.max(0, daysBetween(start, actionOn)), todayDay);
  const base = baselineCurve(previous);
  const at = (r: number[], d: number) => r[Math.min(d, r.length - 1)] ?? 0;
  const normalGain = base && base.rates.length > todayDay ? at(base.rates, todayDay) - at(base.rates, actionDay) : null;
  return {
    start,
    label: cohortLabel(start, g),
    kpi,
    size: curve.size,
    actionDay,
    today: todayDay,
    curve: curve.rates,
    baseline: base?.rates.slice(0, Math.max(todayDay + 1, Math.min(base.rates.length, todayDay + 15))) ?? null,
    baselineCohorts: previous.filter((c) => c.size > 0).length,
    atAction: at(curve.rates, actionDay),
    now: at(curve.rates, todayDay),
    normalGain,
  };
}
