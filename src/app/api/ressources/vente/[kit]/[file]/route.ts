import { getCurrentUser } from "@/lib/auth/session";
import { canSeeView } from "@/lib/auth/views";
import { getKitScenario, getSalesKit, readSalesFile, visibleDocs, withScenario, withViewer } from "@/lib/vente";

export const dynamic = "force-dynamic";

/**
 * Fichiers d'un kit de vente, pour une personne connectée qui voit Ressources › Ressources de vente et le document
 * (réglage des founders) : `simulateur` (page autonome, affichée dans un cadre de l'intranet, nom de la personne
 * dans le bandeau), `pdf-experts` et `pdf` (fiches d'origine, versions experts et founders).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ kit: string; file: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Connexion requise.", { status: 401 });
  if (!(await canSeeView(user, "/ressources/vente"))) return new Response("Accès refusé.", { status: 403 });
  const { kit: slug, file } = await params;
  const kit = getSalesKit(slug);
  if (!kit || (file !== "simulateur" && file !== "pdf" && file !== "pdf-experts")) return new Response("Introuvable.", { status: 404 });
  const docs = await visibleDocs(kit, user);
  // Un PDF s'ouvre seul, ou dans la fiche qu'il affiche (fiche experts → PDF experts, version founders → PDF founders).
  const allowed =
    file === "simulateur" ? docs.includes("simulateur")
    : file === "pdf" ? docs.includes("pdf") || (!!kit.ficheAsPdf && docs.includes("fiche-founders"))
    : docs.includes("pdf-experts") || (!!kit.ficheAsPdf && docs.includes("fiche"));
  if (!allowed) return new Response("Accès refusé.", { status: 403 });

  if (file !== "simulateur") {
    const data = await readSalesFile(kit, file === "pdf" ? "fiche.pdf" : "fiche-experts.pdf");
    const name = file === "pdf" ? kit.pdfNames.founders : kit.pdfNames.experts;
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${name}"`,
        "Content-Length": String(data.length),
        "Cache-Control": "private, no-store",
      },
    });
  }
  // Version founders du simulateur pour les founders (avec la colonne « sans intermédiaire »), version experts pour les autres.
  // (kit sans simulateur founders : les founders ont la version experts, avec la colonne « sans intermédiaire »).
  const source = user.founder && kit.foundersSimulator ? "simulateur-founders.html" : "simulateur.html";
  const raw = withScenario((await readSalesFile(kit, source)).toString("utf8"), kit, await getKitScenario(kit));
  const html = withViewer(raw, user).replaceAll("{{founders}}", user.founder ? "1" : "0");
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      // Page autonome : ses propres scripts et styles en ligne, rien d'autre ; affichable seulement dans l'intranet.
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'",
    },
  });
}
