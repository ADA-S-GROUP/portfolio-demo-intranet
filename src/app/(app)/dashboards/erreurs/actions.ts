"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireView } from "@/lib/auth/views";
import { db, schema } from "@/lib/db";
import {
  describeResolutionTarget, getErrorFilterOptions, getOpenIssues, getResolutions, hasErrorLogs,
  type ErrorFilters, type OpenIssue, type Resolution,
} from "@/lib/queries/errors";
import { isLevel, isResolutionReason, STACK } from "@/lib/stack";

const VIEW = "/dashboards/erreurs";
const text = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);
const offsetOf = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : 0);

/** Filtre « outil » des cartes de la stack, relu et contrôlé côté serveur. */
async function filtersFor(tools: unknown): Promise<{ f: ErrorFilters; all: string[] }> {
  const all = (await getErrorFilterOptions()).systems;
  const keys = Array.isArray(tools) ? tools.filter((t): t is string => typeof t === "string" && STACK.some((s) => s.key === t)) : [];
  return { f: { from: "", to: "", tools: keys, systems: [], levels: [], codes: [], workflows: [], q: null }, all };
}

/** Problèmes à traiter d'un flux × code × niveau, chargés à l'ouverture puis 10 par 10. */
export async function loadOpenIssues(
  key: { system: string; code: string; level: string }, tools: string[], offset: number,
): Promise<OpenIssue[]> {
  await requireView(VIEW);
  const system = text(key?.system, 200);
  const code = text(key?.code, 200);
  if (system === null || code === null || !isLevel(key?.level) || !(await hasErrorLogs())) return [];
  const { f, all } = await filtersFor(tools);
  return getOpenIssues(f, all, { system, code, level: key.level }, offsetOf(offset));
}

/** Historique des résolutions, 10 par 10. */
export async function loadResolutions(offset: number): Promise<Resolution[]> {
  await requireView(VIEW);
  return getResolutions(offsetOf(offset));
}

export type ResolveInput = {
  scope: "issue" | "code";
  system: string;
  code: string;
  entityType: string;
  entityId: string;
  reason: string;
  note: string;
};

/**
 * Marque résolu un problème, ou tout un flux × code. Le niveau, le dernier message et le nombre de problèmes couverts
 * sont relus dans `error_logs` (jamais pris du navigateur) ; rien à traiter = refusé.
 */
export async function resolveErrors(input: ResolveInput): Promise<{ ok: true; issues: number } | { ok: false; error: string }> {
  const { user } = await requireView(VIEW);
  const scope = input?.scope === "code" ? "code" : input?.scope === "issue" ? "issue" : null;
  const system = text(input?.system, 200);
  const code = text(input?.code, 200);
  const entityType = scope === "code" ? "" : text(input?.entityType, 100);
  const entityId = scope === "code" ? "" : text(input?.entityId, 500);
  const note = typeof input?.note === "string" ? input.note.trim().slice(0, 2000) : "";
  if (!scope || system === null || code === null || entityType === null || entityId === null) return { ok: false, error: "Problème introuvable." };
  if (!isResolutionReason(input?.reason)) return { ok: false, error: "Choisissez un motif." };
  if (input.reason === "other" && !note) return { ok: false, error: "Précisez le motif dans la note." };
  if (!(await hasErrorLogs())) return { ok: false, error: "La table error_logs n'existe pas." };

  const all = (await getErrorFilterOptions()).systems;
  const target = await describeResolutionTarget(all, { scope, system, code, entityType, entityId });
  if (!target) return { ok: false, error: "Plus rien à traiter ici : rechargez la page." };

  await db.insert(schema.errorResolutions).values({
    scope, system, code, entityType, entityId, level: target.level, message: target.message?.slice(0, 2000) ?? null,
    issues: target.issues, reason: input.reason, note: note || null, resolvedBy: user.id,
  });
  revalidatePath(VIEW);
  return { ok: true, issues: target.issues };
}

/** Annule une résolution (le problème repasse à traiter s'il a été vu ces 7 derniers jours) : son auteur ou un admin. */
export async function reopenResolution(id: string): Promise<{ ok: boolean; error?: string }> {
  const { user } = await requireView(VIEW);
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Résolution introuvable." };
  const [row] = await db.select({ by: schema.errorResolutions.resolvedBy }).from(schema.errorResolutions).where(eq(schema.errorResolutions.id, id));
  if (!row) return { ok: false, error: "Résolution introuvable." };
  if (row.by !== user.id && user.role !== "admin") return { ok: false, error: "Seul son auteur ou un admin peut rouvrir." };
  await db.delete(schema.errorResolutions).where(eq(schema.errorResolutions.id, id));
  revalidatePath(VIEW);
  return { ok: true };
}
