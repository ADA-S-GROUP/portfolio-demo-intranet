"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";
import { DEFAULT_INVESTOR_LIMIT, MILESTONES, type MilestoneDoneKey, type MilestoneKey } from "@/lib/levees";

export type PlanFormState = { error?: string; info?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (v: string) => DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** Enregistre le planning d'une opération : type, limite d'investisseurs, dates prévues et réalisées des jalons. */
export async function savePlan(_: PlanFormState, fd: FormData): Promise<PlanFormState> {
  const { user } = await requireView("/operations");
  const operationId = String(fd.get("operation") ?? "");
  if (!UUID.test(operationId)) return { error: "Opération inconnue." };

  const kind = fd.get("kind") === "publique" ? "publique" : "privee";
  const rawLimit = String(fd.get("limit") ?? "").trim();
  let investorLimit: number | null = null;
  if (kind === "privee") {
    investorLimit = rawLimit === "" ? DEFAULT_INVESTOR_LIMIT : Number(rawLimit);
    if (!Number.isInteger(investorLimit) || investorLimit < 1 || investorLimit > 100000) return { error: "Limite d'investisseurs invalide." };
  }

  const dates = {} as Record<MilestoneKey | MilestoneDoneKey, string | null>;
  for (const m of MILESTONES) {
    for (const [field, what] of [[m.key, "prévue"], [m.done, "réalisée"]] as const) {
      const v = String(fd.get(field) ?? "").trim();
      if (v && !realDate(v)) return { error: `Date ${what} invalide pour « ${m.label} ».` };
      dates[field] = v || null;
    }
  }

  const values = { kind, investorLimit, ...dates, updatedBy: user.id, updatedAt: new Date() };
  await db
    .insert(schema.operationPlans)
    .values({ operationId, ...values })
    .onConflictDoUpdate({ target: schema.operationPlans.operationId, set: values });
  revalidatePath("/operations");
  revalidatePath("/dashboards/levees");
  return { info: "Planning enregistré." };
}

/** Coche ou décoche une tâche standard pour une opération. */
export async function toggleTask(operationId: string, taskId: string, done: boolean): Promise<{ error?: string }> {
  const { user } = await requireView("/operations");
  if (!UUID.test(operationId)) return { error: "Opération inconnue." };
  const [task] = await db.select({ id: schema.operationTasks.id }).from(schema.operationTasks).where(eq(schema.operationTasks.id, taskId)).limit(1);
  if (!task) return { error: "Cette tâche n'existe plus : rechargez la page." };
  const key = and(eq(schema.operationTaskChecks.operationId, operationId), eq(schema.operationTaskChecks.taskId, taskId));
  if (done) {
    await db.insert(schema.operationTaskChecks).values({ operationId, taskId, doneBy: user.id }).onConflictDoNothing();
  } else {
    await db.delete(schema.operationTaskChecks).where(key);
  }
  revalidatePath("/operations");
  return {};
}
