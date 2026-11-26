"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";
import { MAX_COHORTS, cohortStartOf, isActionKind, isKpi, type ActionKind, type Granularity, type Scope } from "@/lib/actionLog";
import { getErrorTargets, hasErrorLogs, type ErrorTargetOption } from "@/lib/queries/errors";

export type ActionInput = {
  kind?: string;
  startedOn?: string;
  title?: string;
  note?: string;
  kpis?: string[];
  scope?: string;
  granularity?: string;
  cohorts?: string[];
  systems?: string[];
  codes?: string[];
};
export type ActionResult = { error?: string };

const PATH = "/operations/journal";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (v: string) => DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const a = schema.actionLog;

type Values = Omit<typeof a.$inferInsert, "id" | "createdBy">;
/** Valeurs d'un identifiant de `error_logs` (system, code) : snake_case, points, tirets. */
const TOKEN = /^[\w.:-]{1,80}$/;

/**
 * Contrôle une saisie complète : un type connu, une date réelle, un texte, puis les champs du type (`cleanCohort`,
 * `cleanErrors`).
 */
function clean(input: ActionInput): { values: Values } | { error: string } {
  const kind: ActionKind | null = input.kind && isActionKind(input.kind) ? input.kind : null;
  if (!kind) return { error: "Choisissez le type d'action." };
  const startedOn = input.startedOn ?? "";
  if (!realDate(startedOn)) return { error: "Date de démarrage invalide." };
  const title = (input.title ?? "").trim().replace(/\s+/g, " ");
  if (!title) return { error: "Décrivez l'action en quelques mots." };
  const common = { kind, startedOn, title: title.slice(0, 200), note: (input.note ?? "").trim().slice(0, 1000) || null };
  const specific = kind === "errors" ? cleanErrors(input) : cleanCohort(input);
  if ("error" in specific) return specific;
  return { values: { ...common, ...specific } };
}

/** Stack & erreurs : au moins un système ; codes facultatifs (aucun = tous les codes de ces systèmes). */
function cleanErrors(input: ActionInput): Omit<Values, "kind" | "startedOn" | "title" | "note"> | { error: string } {
  const systems = [...new Set(input.systems ?? [])].sort();
  if (systems.length === 0) return { error: "Choisissez au moins un système." };
  const codes = [...new Set(input.codes ?? [])].sort();
  if (systems.length > 20 || codes.length > 50 || ![...systems, ...codes].every((v) => TOKEN.test(v))) return { error: "Système ou code invalide." };
  return { params: { systems, codes }, kpis: [], scope: "from_date", granularity: "week", cohorts: [] };
}

/**
 * Cohortes & KPI : au moins un KPI connu ; cible = des cohortes (au moins une, débuts de semaine ou de mois valides)
 * ou toutes les cohortes à partir de la date.
 */
function cleanCohort(input: ActionInput): Omit<Values, "kind" | "startedOn" | "title" | "note"> | { error: string } {
  const kpis = [...new Set(input.kpis ?? [])];
  if (kpis.length === 0) return { error: "Choisissez au moins un KPI visé." };
  if (!kpis.every(isKpi)) return { error: "KPI inconnu." };
  const scope: Scope = input.scope === "from_date" ? "from_date" : "cohorts";
  const granularity: Granularity = input.granularity === "month" ? "month" : "week";
  let cohorts: string[] = [];
  if (scope === "cohorts") {
    cohorts = [...new Set(input.cohorts ?? [])].sort();
    if (cohorts.length === 0) return { error: "Choisissez au moins une cohorte." };
    if (cohorts.length > MAX_COHORTS || !cohorts.every((c) => realDate(c) && cohortStartOf(c, granularity) === c)) return { error: "Cohorte invalide." };
  }
  return { params: {}, kpis, scope, granularity, cohorts };
}

/** Systèmes et codes proposés à la saisie d'une action « Stack & erreurs » (chargés à l'ouverture de ses champs). */
export async function loadErrorTargets(): Promise<ErrorTargetOption[]> {
  await requireView("/operations/journal");
  return (await hasErrorLogs()) ? getErrorTargets() : [];
}

export async function addAction(input: ActionInput): Promise<ActionResult> {
  const { user } = await requireView("/operations/journal");
  const c = clean(input);
  if ("error" in c) return c;
  await db.insert(a).values({ ...c.values, createdBy: user.id });
  revalidatePath(PATH);
  return {};
}

export async function updateAction(id: string, input: ActionInput): Promise<ActionResult> {
  await requireView("/operations/journal");
  if (!ID.test(id)) return { error: "Action inconnue." };
  const c = clean(input);
  if ("error" in c) return c;
  await db.update(a).set({ ...c.values, updatedAt: new Date() }).where(eq(a.id, id));
  revalidatePath(PATH);
  return {};
}

export async function deleteAction(id: string): Promise<ActionResult> {
  await requireView("/operations/journal");
  if (!ID.test(id)) return { error: "Action inconnue." };
  await db.delete(a).where(eq(a.id, id));
  revalidatePath(PATH);
  return {};
}
