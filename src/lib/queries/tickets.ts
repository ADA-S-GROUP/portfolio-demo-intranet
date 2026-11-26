import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { isDomainMember, isEnvAdmin } from "@/lib/auth/access";
import { displayName, type AttachmentItem, type Person, type Priority, type TicketItem, type TicketKind } from "@/lib/tickets";

const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString());

/** Tous les tickets (quelques centaines au plus, sans le contenu des pièces jointes), avec ma dernière lecture. */
export async function getTickets(userId: string): Promise<TicketItem[]> {
  const [rows, files] = await Promise.all([
    db.execute<{
      id: string;
      kind: TicketKind;
      question: string;
      priority: number;
      operation_id: string | null;
      operation_name: string | null;
      assignees: string[];
      asked_by: string;
      answer: string | null;
      answered_by: string | null;
      answered_at: Date | null;
      public_answer: boolean;
      created_at: Date;
      activity_at: Date;
      read_at: Date | null;
    }>(sql`
      SELECT t.id, t.kind, t.question, t.priority, t.operation_id, o.deal_name AS operation_name, t.assignees,
             t.asked_by, t.answer, t.answered_by, t.answered_at, t.public_answer, t.created_at, t.activity_at,
             r.read_at
      FROM tickets t
      LEFT JOIN obj_operations o ON o.record_id = t.operation_id
      LEFT JOIN ticket_reads r ON r.ticket_id = t.id AND r.user_id = ${userId}::uuid
      ORDER BY t.created_at DESC`),
    db.execute<{ id: string; ticket_id: string; filename: string; size: number; content_type: string; uploaded_by: string; created_at: Date }>(sql`
      SELECT id, ticket_id, filename, size, content_type, uploaded_by, created_at FROM ticket_attachments ORDER BY created_at`),
  ]);
  const byTicket = new Map<string, AttachmentItem[]>();
  for (const f of files) {
    const list = byTicket.get(f.ticket_id) ?? [];
    list.push({ id: f.id, filename: f.filename, size: Number(f.size), contentType: f.content_type, uploadedBy: f.uploaded_by, createdAt: iso(f.created_at)! });
    byTicket.set(f.ticket_id, list);
  }
  return [...rows].map((r) => ({
    id: r.id,
    kind: r.kind,
    question: r.question,
    priority: r.priority as Priority,
    operationId: r.operation_id,
    operationName: r.operation_name,
    assignees: r.assignees ?? [],
    askedBy: r.asked_by,
    answer: r.answer,
    answeredBy: r.answered_by,
    answeredAt: iso(r.answered_at),
    publicAnswer: r.public_answer,
    createdAt: iso(r.created_at)!,
    activityAt: iso(r.activity_at)!,
    readAt: iso(r.read_at),
    attachments: byTicket.get(r.id) ?? [],
  }));
}

/**
 * L'équipe : les personnes qui ont accès à l'intranet et s'y sont déjà connectées (compte actif ; adresse du domaine,
 * admin permanent ou invité en cours), avec leur nom affiché. Ce sont elles qu'on peut choisir dans « Pour qui » ;
 * quelqu'un apparaît après sa première connexion.
 */
export async function getTeam(): Promise<Person[]> {
  const rows = await db.execute<{ email: string; name: string | null; guest: boolean }>(sql`
    SELECT u.email, u.name,
           (g.email IS NOT NULL AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > now())) AS guest
    FROM users u LEFT JOIN guest_access g ON g.email = u.email
    WHERE NOT u.disabled AND u.totp_enabled`);
  return [...rows]
    .filter((u) => isDomainMember(u.email) || isEnvAdmin(u.email) || u.guest)
    .map((u) => ({ email: u.email.toLowerCase(), name: displayName(u.email, u.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** Noms affichés de toutes les adresses connues (y compris invités et comptes désactivés), pour les tickets passés. */
export async function getPeopleNames(): Promise<Record<string, string>> {
  const rows = await db.execute<{ email: string; name: string | null }>(sql`SELECT email, name FROM users`);
  return Object.fromEntries([...rows].map((u) => [u.email.toLowerCase(), displayName(u.email, u.name)]));
}

/**
 * Tickets qui me concernent (posés par moi, ou pour moi) et que je n'ai pas lus depuis leur dernier changement :
 * le badge de l'onglet Ticketing et de la rubrique Opérations.
 */
export async function countUnreadForMe(userId: string, email: string): Promise<number> {
  const me = email.toLowerCase();
  const rows = await db.execute<{ n: number }>(sql`
    SELECT COUNT(*)::int AS n
    FROM tickets t
    LEFT JOIN ticket_reads r ON r.ticket_id = t.id AND r.user_id = ${userId}::uuid
    WHERE (t.asked_by = ${me} OR ${me} = ANY(t.assignees))
      AND (r.read_at IS NULL OR r.read_at < t.activity_at)`);
  return Number(rows[0]?.n ?? 0);
}
