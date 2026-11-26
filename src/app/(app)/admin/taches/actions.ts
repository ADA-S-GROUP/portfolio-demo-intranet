"use server";

import { revalidatePath } from "next/cache";
import { asc, eq, max } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { PHASES, isTaskAudience } from "@/lib/levees";

export type TaskInput = { phase: number; action: string; who: string[]; tool: string[]; audience: string };
export type TaskResult = { error?: string; info?: string };

const t = schema.operationTasks;
const o = schema.listOptions;

/** Valide une saisie ; `who` et `tool` doivent venir des listes d'options (Administration › Listes d'options). */
async function clean(input: TaskInput): Promise<{ error: string } | { value: Omit<typeof t.$inferInsert, "id"> }> {
  const phase = Number(input.phase);
  const action = String(input.action ?? "").trim();
  if (!Number.isInteger(phase) || phase < 0 || phase >= PHASES.length) return { error: "Phase inconnue." };
  if (!action) return { error: "Le nom de la tâche est obligatoire." };
  if (action.length > 300) return { error: "Nom de tâche trop long (300 caractères maximum)." };
  if (!isTaskAudience(input.audience)) return { error: "Type d'offre inconnu." };
  const rows = await db.select().from(o);
  const pick = (list: "task_who" | "task_tool", values: string[]) => {
    const ok = new Set(rows.filter((r) => r.list === list).map((r) => r.label));
    return [...new Set(values)].filter((v) => ok.has(v));
  };
  const who = pick("task_who", Array.isArray(input.who) ? input.who : []);
  const tool = pick("task_tool", Array.isArray(input.tool) ? input.tool : []);
  return { value: { phase, action, who, tool, audience: input.audience } };
}

const refresh = () => {
  revalidatePath("/admin/taches");
  revalidatePath("/operations");
};

/** Remet les positions d'une phase à 0, 1, 2… dans l'ordre donné. */
async function renumber(ids: string[]) {
  await Promise.all(ids.map((id, position) => db.update(t).set({ position }).where(eq(t.id, id))));
}

/** Ajoute une tâche à la fin d'une phase. */
export async function createTask(input: TaskInput): Promise<TaskResult> {
  const admin = await requireAdmin();
  const c = await clean(input);
  if ("error" in c) return c;
  const [last] = await db.select({ p: max(t.position) }).from(t).where(eq(t.phase, c.value.phase));
  await db.insert(t).values({ id: `t-${crypto.randomUUID().slice(0, 8)}`, ...c.value, position: (last?.p ?? -1) + 1, updatedBy: admin.id });
  refresh();
  return { info: "Tâche ajoutée." };
}

/** Modifie une tâche ; un changement de phase la place en fin de la nouvelle phase. */
export async function updateTask(id: string, input: TaskInput): Promise<TaskResult> {
  const admin = await requireAdmin();
  const c = await clean(input);
  if ("error" in c) return c;
  const [cur] = await db.select().from(t).where(eq(t.id, id)).limit(1);
  if (!cur) return { error: "Cette tâche n'existe plus : rechargez la page." };
  let position = cur.position;
  if (cur.phase !== c.value.phase) {
    const [last] = await db.select({ p: max(t.position) }).from(t).where(eq(t.phase, c.value.phase));
    position = (last?.p ?? -1) + 1;
  }
  await db.update(t).set({ ...c.value, position, updatedBy: admin.id, updatedAt: new Date() }).where(eq(t.id, id));
  refresh();
  return { info: "Enregistré." };
}

/** Monte ou descend une tâche dans sa phase. */
export async function moveTask(id: string, direction: "up" | "down"): Promise<TaskResult> {
  await requireAdmin();
  const [cur] = await db.select().from(t).where(eq(t.id, id)).limit(1);
  if (!cur) return { error: "Cette tâche n'existe plus : rechargez la page." };
  const siblings = await db.select({ id: t.id }).from(t).where(eq(t.phase, cur.phase)).orderBy(asc(t.position), asc(t.action));
  const ids = siblings.map((s) => s.id);
  const i = ids.indexOf(id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return {};
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await renumber(ids);
  refresh();
  return {};
}

/** Supprime une tâche et ses coches dans toutes les opérations. */
export async function deleteTask(id: string): Promise<TaskResult> {
  await requireAdmin();
  await db.transaction(async (tx) => {
    await tx.delete(schema.operationTaskChecks).where(eq(schema.operationTaskChecks.taskId, id));
    await tx.delete(t).where(eq(t.id, id));
  });
  refresh();
  return { info: "Tâche supprimée." };
}
