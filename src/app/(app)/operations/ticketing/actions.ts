"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { type CurrentUser } from "@/lib/auth/session";
import { requireView } from "@/lib/auth/views";
import { getTeam } from "@/lib/queries/tickets";
import { ANSWER_MAX, FILES, QUESTION_MAX, isPriority } from "@/lib/tickets";

export type TicketResult = { error?: string; id?: string };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const t = schema.tickets;

const refresh = () => {
  revalidatePath("/operations/ticketing");
  revalidatePath("/operations");
};

/** Je viens de voir le ticket dans son état actuel (création, modification, réponse, ouverture). */
async function touchRead(ticketId: string, userId: string) {
  await db
    .insert(schema.ticketReads)
    .values({ ticketId, userId, readAt: new Date() })
    .onConflictDoUpdate({ target: [schema.ticketReads.ticketId, schema.ticketReads.userId], set: { readAt: new Date() } });
}

/** Le ticket, s'il existe, et le droit de le modifier (celui qui l'a posé, ou un admin). */
async function load(id: string, user: CurrentUser) {
  if (!ID.test(id)) return null;
  const [row] = await db.select({ askedBy: t.askedBy }).from(t).where(eq(t.id, id)).limit(1);
  if (!row) return null;
  return { canEdit: row.askedBy === user.email.toLowerCase() || user.role === "admin" };
}

/** « Pour qui » : au moins une personne, toutes dans l'équipe (adresses connectées à l'intranet). */
async function cleanAssignees(raw: string[]): Promise<string[] | { error: string }> {
  const team = new Set((await getTeam()).map((p) => p.email));
  const list = [...new Set(raw.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (list.length === 0) return { error: "Choisissez qui doit répondre." };
  if (list.some((e) => !team.has(e))) return { error: "Une des personnes choisies n'a pas accès à l'intranet." };
  return list;
}

function cleanOperation(raw: string): string | null | { error: string } {
  const v = raw.trim();
  if (!v) return null;
  return ID.test(v) ? v : { error: "Opération inconnue." };
}

/** Fichiers joints d'un formulaire : nombre, taille unitaire et totale plafonnés. */
async function readFiles(fd: FormData, already = 0): Promise<{ filename: string; contentType: string; size: number; data: Buffer }[] | { error: string }> {
  const files = fd.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  if (files.length + already > FILES.maxCount) return { error: `${FILES.maxCount} pièces jointes au plus par ticket.` };
  if (files.some((f) => f.size > FILES.maxBytes)) return { error: `Un fichier dépasse ${FILES.maxBytes / 1024 / 1024} Mo.` };
  if (files.reduce((s, f) => s + f.size, 0) > FILES.maxTotal) return { error: `Pièces jointes trop lourdes (${FILES.maxTotal / 1024 / 1024} Mo au plus en tout).` };
  return Promise.all(
    files.map(async (f) => ({
      // Nom sans chemin ni caractère de contrôle ; type tel que déclaré par le navigateur.
      filename: (f.name.split(/[\\/]/).pop() ?? "fichier").replace(/[\u0000-\u001f\u007f"]/g, "").slice(0, 200) || "fichier",
      contentType: /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : "application/octet-stream",
      size: f.size,
      data: Buffer.from(await f.arrayBuffer()),
    })),
  );
}

/** Nouvelle question : question, pour qui, priorité, opération et pièces jointes facultatives. Posée par = moi. */
export async function createTicket(fd: FormData): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  const question = String(fd.get("question") ?? "").trim();
  if (!question) return { error: "Écrivez votre question." };
  if (question.length > QUESTION_MAX) return { error: `Question trop longue (${QUESTION_MAX} caractères au plus).` };
  const priority = Number(fd.get("priority"));
  if (!isPriority(priority)) return { error: "Choisissez une priorité." };
  const assignees = await cleanAssignees(fd.getAll("assignees").map(String));
  if ("error" in assignees) return assignees;
  const operationId = cleanOperation(String(fd.get("operation") ?? ""));
  if (operationId && typeof operationId === "object") return operationId;
  const files = await readFiles(fd);
  if ("error" in files) return files;

  const me = user.email.toLowerCase();
  const id = await db.transaction(async (tx) => {
    const [row] = await tx.insert(t).values({ question, priority, assignees, operationId, askedBy: me }).returning({ id: t.id });
    if (files.length) await tx.insert(schema.ticketAttachments).values(files.map((f) => ({ ...f, ticketId: row.id, uploadedBy: me })));
    await tx.insert(schema.ticketReads).values({ ticketId: row.id, userId: user.id });
    return row.id;
  });
  refresh();
  return { id };
}

export type TicketEdit = { question?: string; priority?: number; operation?: string; assignees?: string[] };

/** Modifier la question (celui qui l'a posée, ou un admin). */
export async function updateTicket(id: string, input: TicketEdit): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  const cur = await load(id, user);
  if (!cur) return { error: "Ce ticket n'existe plus : rechargez la page." };
  if (!cur.canEdit) return { error: "Seule la personne qui a posé la question peut la modifier." };
  const values: Partial<typeof t.$inferInsert> = {};
  if (input.question !== undefined) {
    const q = input.question.trim();
    if (!q) return { error: "La question ne peut pas être vide." };
    if (q.length > QUESTION_MAX) return { error: `Question trop longue (${QUESTION_MAX} caractères au plus).` };
    values.question = q;
  }
  if (input.priority !== undefined) {
    if (!isPriority(input.priority)) return { error: "Priorité inconnue." };
    values.priority = input.priority;
  }
  if (input.operation !== undefined) {
    const op = cleanOperation(input.operation);
    if (op && typeof op === "object") return op;
    values.operationId = op;
  }
  if (input.assignees !== undefined) {
    const a = await cleanAssignees(input.assignees);
    if ("error" in a) return a;
    values.assignees = a;
  }
  const now = new Date();
  await db.update(t).set({ ...values, updatedAt: now, activityAt: now }).where(eq(t.id, id));
  await touchRead(id, user.id);
  refresh();
  return { id };
}

/** Répondre (ou corriger la réponse). Une réponse vide remet le ticket en attente. Ouvert à toute l'équipe. */
export async function answerTicket(id: string, input: { answer: string; publicAnswer: boolean }): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  if (!ID.test(id)) return { error: "Ticket inconnu." };
  const answer = String(input.answer ?? "").trim();
  if (answer.length > ANSWER_MAX) return { error: `Réponse trop longue (${ANSWER_MAX} caractères au plus).` };
  const [cur] = await db.select({ answer: t.answer }).from(t).where(eq(t.id, id)).limit(1);
  if (!cur) return { error: "Ce ticket n'existe plus : rechargez la page." };
  const now = new Date();
  const changed = (cur.answer ?? "") !== answer;
  await db
    .update(t)
    .set({
      publicAnswer: answer ? Boolean(input.publicAnswer) : false,
      updatedAt: now,
      // Seul un changement de réponse fait remonter le ticket en « nouveau » ; cocher « publiable » n'est pas une nouvelle.
      ...(changed
        ? { answer: answer || null, answeredBy: answer ? user.email.toLowerCase() : null, answeredAt: answer ? now : null, activityAt: now }
        : {}),
    })
    .where(eq(t.id, id));
  await touchRead(id, user.id);
  refresh();
  return { id };
}

/** Supprimer un ticket (celui qui l'a posé, ou un admin) : ses pièces jointes et lectures partent avec. */
export async function deleteTicket(id: string): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  const cur = await load(id, user);
  if (!cur) return {};
  if (!cur.canEdit) return { error: "Seule la personne qui a posé la question peut la supprimer." };
  await db.delete(t).where(eq(t.id, id));
  refresh();
  return {};
}

/** Lu (ouverture du détail) ou de nouveau non lu. */
export async function markRead(id: string, read = true): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  if (!ID.test(id)) return { error: "Ticket inconnu." };
  if (read) {
    const [exists] = await db.select({ id: t.id }).from(t).where(eq(t.id, id)).limit(1);
    if (exists) await touchRead(id, user.id);
  } else {
    await db.delete(schema.ticketReads).where(and(eq(schema.ticketReads.ticketId, id), eq(schema.ticketReads.userId, user.id)));
  }
  revalidatePath("/operations");
  return {};
}

/** Tout marquer comme lu (les tickets affichés, ou tous). */
export async function markAllRead(ids: string[]): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  const list = ids.filter((x) => ID.test(x)).slice(0, 2000);
  if (list.length === 0) return {};
  await db.execute(sql`
    INSERT INTO ticket_reads (ticket_id, user_id, read_at)
    SELECT id, ${user.id}::uuid, now() FROM tickets WHERE id IN (${sql.join(list.map((x) => sql`${x}::uuid`), sql`, `)})
    ON CONFLICT (ticket_id, user_id) DO UPDATE SET read_at = now()`);
  refresh();
  return {};
}

/** Ajouter des pièces jointes à un ticket existant (question ou réponse). */
export async function addAttachments(id: string, fd: FormData): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  if (!ID.test(id)) return { error: "Ticket inconnu." };
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.ticketAttachments)
    .where(eq(schema.ticketAttachments.ticketId, id));
  const files = await readFiles(fd, Number(n));
  if ("error" in files) return files;
  if (files.length === 0) return {};
  const [exists] = await db.select({ id: t.id }).from(t).where(eq(t.id, id)).limit(1);
  if (!exists) return { error: "Ce ticket n'existe plus : rechargez la page." };
  const me = user.email.toLowerCase();
  await db.insert(schema.ticketAttachments).values(files.map((f) => ({ ...f, ticketId: id, uploadedBy: me })));
  await db.update(t).set({ updatedAt: new Date(), activityAt: new Date() }).where(eq(t.id, id));
  await touchRead(id, user.id);
  refresh();
  return { id };
}

/** Retirer une pièce jointe (celui qui l'a ajoutée, ou un admin). */
export async function deleteAttachment(attachmentId: string): Promise<TicketResult> {
  const { user } = await requireView("/operations/ticketing");
  if (!ID.test(attachmentId)) return {};
  const a = schema.ticketAttachments;
  const [row] = await db.select({ uploadedBy: a.uploadedBy }).from(a).where(eq(a.id, attachmentId)).limit(1);
  if (!row) return {};
  if (row.uploadedBy !== user.email.toLowerCase() && user.role !== "admin") return { error: "Seule la personne qui l'a ajoutée peut retirer cette pièce jointe." };
  await db.delete(a).where(eq(a.id, attachmentId));
  refresh();
  return {};
}
