/**
 * Maturation des cohortes (Journal des actions, actions « toutes les cohortes à partir de la date ») : la part d'une cohorte qui a atteint une étape à un âge
 * fixe (J+7, J+14…), pour comparer des cohortes au même âge. Un taux brut monte tout seul quand la cohorte vieillit :
 * à âge fixe, seul ce qui a changé dans le parcours (une action, un canal…) le fait bouger.
 * Requête dans queries/maturity.ts ; ici les règles partagées avec le composant client.
 */

/** Âges calculés (jours depuis l'entrée dans la cohorte) : les points des courbes. */
export const MATURITY_AGES = [0, 3, 7, 14, 21, 30, 45, 60, 90] as const;

export type MaturityStage = "r0" | "r1" | "hub" | "kyc" | "client";
export type MaturityPoint = { age: number; eligible: number } & Record<MaturityStage, number>;
export type MaturityRow = { start: string; label: string; leads: number; points: MaturityPoint[] };

/** Nombre de cohortes moyennées de chaque côté d'une action. */
export const COMPARE_N = 4;

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/** Dernier jour d'une cohorte (semaine ou mois commençant à `start`). */
export function cohortEnd(start: string, granularity: "week" | "month"): string {
  if (granularity === "week") return addDays(start, 6);
  const x = new Date(`${start}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + 1);
  x.setUTCDate(0);
  return x.toISOString().slice(0, 10);
}

/** Point d'une cohorte à un âge ; complet = toute la cohorte a atteint cet âge (le taux ne bougera plus). */
export function pointAt(r: MaturityRow, age: number): MaturityPoint | undefined {
  return r.points.find((p) => p.age === age);
}
export const isComplete = (r: MaturityRow, age: number) => r.leads > 0 && pointAt(r, age)?.eligible === r.leads;
export const rateAt = (r: MaturityRow, stage: MaturityStage, age: number) => {
  const p = pointAt(r, age);
  return p && p.eligible > 0 ? p[stage] / p.eligible : null;
};

/**
 * Exposition d'une cohorte à une action démarrée le `action` (AAAA-MM-JJ), pour une lecture à J+`age` :
 *  - before  : la cohorte avait toute atteint J+age avant l'action, elle ne pouvait pas en profiter ;
 *  - after   : la cohorte est entrée à partir du jour de l'action, elle en a profité dès le début ;
 *  - partial : entre les deux, elle en a profité en partie : écartée de la comparaison.
 */
export type Exposure = "before" | "partial" | "after";
export function exposure(start: string, granularity: "week" | "month", age: number, action: string): Exposure {
  if (start >= action) return "after";
  return addDays(cohortEnd(start, granularity), age) < action ? "before" : "partial";
}

/** Jour où toute la cohorte aura atteint J+age (son taux à cet âge devient définitif). */
export const readableOn = (start: string, granularity: "week" | "month", age: number) => addDays(cohortEnd(start, granularity), age);

/** Début de la première cohorte entrée entièrement à partir du jour `d` (lundi ou 1er du mois, `d` compris). */
function firstStartFrom(d: string, granularity: "week" | "month"): string {
  const x = new Date(`${d}T00:00:00Z`);
  if (granularity === "week") return addDays(d, (8 - (x.getUTCDay() || 7)) % 7);
  if (x.getUTCDate() === 1) return d;
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** Taux moyen pondéré (somme des atteints / somme des personnes) de cohortes complètes à cet âge. */
export function pooledRate(rows: MaturityRow[], stage: MaturityStage, age: number): { rate: number; n: number; reached: number } | null {
  let reached = 0;
  let n = 0;
  for (const r of rows) {
    const p = pointAt(r, age);
    if (!p) continue;
    reached += p[stage];
    n += p.eligible;
  }
  return n > 0 ? { rate: reached / n, n, reached } : null;
}

/**
 * Avant / après une action : les COMPARE_N dernières cohortes complètes « before » et les COMPARE_N premières complètes
 * « after ». `nextReadable` = jour où la première cohorte « after » encore incomplète deviendra lisible.
 */
export function compareAround(rows: MaturityRow[], stage: MaturityStage, age: number, action: string, granularity: "week" | "month") {
  const complete = rows.filter((r) => isComplete(r, age));
  const before = complete.filter((r) => exposure(r.start, granularity, age, action) === "before").slice(-COMPARE_N);
  const after = complete.filter((r) => exposure(r.start, granularity, age, action) === "after").slice(0, COMPARE_N);
  const pending = rows.find((r) => r.start >= action && !isComplete(r, age))?.start ?? (after.length ? null : firstStartFrom(action, granularity));
  return {
    before,
    after,
    beforeRate: pooledRate(before, stage, age),
    afterRate: pooledRate(after, stage, age),
    nextReadable: after.length < COMPARE_N && pending ? readableOn(pending, granularity, age) : null,
  };
}
