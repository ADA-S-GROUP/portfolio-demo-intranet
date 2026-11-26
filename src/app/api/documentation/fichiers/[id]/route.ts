import { getCurrentUser } from "@/lib/auth/session";
import { canSeeView } from "@/lib/auth/views";
import { docsConfigured, fetchDocMedia, getDocTree } from "@/lib/docs/drive";

export const dynamic = "force-dynamic";

const INLINE = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "application/pdf"];

/**
 * Image ou PDF de la documentation, relayé depuis Drive pour une personne qui voit la vue Documentation. Seuls les
 * fichiers du dossier racine sont servis (le compte Google relié voit bien plus). Un SVG ne s'exécute jamais (CSP sandbox).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Connexion requise.", { status: 401 });
  if (!(await canSeeView(user, "/ressources/documentation"))) return new Response("Accès refusé.", { status: 403 });
  if (!docsConfigured()) return new Response("Introuvable.", { status: 404 });
  const { id } = await params;
  const node = (await getDocTree()).byId.get(id);
  if (!node || !INLINE.includes(node.mimeType)) return new Response("Introuvable.", { status: 404 });

  let res: Response;
  try {
    res = await fetchDocMedia(node);
  } catch {
    return new Response("Drive ne répond pas.", { status: 502 });
  }
  const ascii = node.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(res.body, {
    headers: {
      "Content-Type": node.mimeType,
      "Content-Disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(node.name)}`,
      ...(node.size ? { "Content-Length": String(node.size) } : {}),
      "Cache-Control": "private, max-age=300",
      // Le lecteur PDF du navigateur refuse de s'ouvrir dans un document « sandbox » : pas de CSP pour lui.
      ...(node.mimeType === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
