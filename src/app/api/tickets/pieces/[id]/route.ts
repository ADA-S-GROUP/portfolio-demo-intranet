import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { canSeeView } from "@/lib/auth/views";
import { INLINE_TYPES } from "@/lib/tickets";

export const dynamic = "force-dynamic";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Pièce jointe d'un ticket, pour une personne connectée. Images et PDF s'ouvrent dans le navigateur ; tout le reste
 * est téléchargé (un HTML ou un SVG joint ne s'exécute jamais sur le domaine de l'intranet).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Connexion requise.", { status: 401 });
  if (!(await canSeeView(user, "/operations/ticketing"))) return new Response("Accès refusé.", { status: 403 });
  const { id } = await params;
  if (!ID.test(id)) return new Response("Introuvable.", { status: 404 });
  const a = schema.ticketAttachments;
  const [row] = await db.select({ filename: a.filename, contentType: a.contentType, data: a.data }).from(a).where(eq(a.id, id)).limit(1);
  if (!row) return new Response("Introuvable.", { status: 404 });

  const inline = INLINE_TYPES.includes(row.contentType);
  const ascii = row.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(row.data), {
    headers: {
      "Content-Type": inline ? row.contentType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
      "Content-Length": String(row.data.length),
      "Cache-Control": "private, no-store",
      // Le lecteur PDF du navigateur refuse de s'ouvrir dans un document « sandbox » : pas de CSP pour lui.
      ...(row.contentType === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
