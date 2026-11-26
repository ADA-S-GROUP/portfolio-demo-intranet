import { canEditView, requireView } from "@/lib/auth/views";
import { DocArticle, DocHeader, DocShell, RecentList, SearchResults, homeDocOf, type EditCtx } from "@/components/docs/DocViews";
import { folderOptions } from "@/lib/docs/editData";
import { docsConfigured, getDocTree, type DocTree } from "@/lib/docs/drive";
import { searchDocs } from "@/lib/docs/search";

export const metadata = { title: "Documentation — Portail Démo" };

/**
 * Ressources › Documentation : les process en Markdown du dossier Drive « process documentation » (drive partagé
 * Général), en lecture seule. Accueil = le fichier `Accueil.md` (ou README / index) de la racine, puis les dernières
 * modifications ; `?q=` = recherche.
 */
export default async function DocumentationPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { user } = await requireView("/ressources/documentation");
  const q = ((await searchParams).q ?? "").trim().slice(0, 200);

  if (!docsConfigured()) {
    return (
      <section>
        <DocHeader intro />
        <div className="card-empty">
          L&apos;accès Google n&apos;est pas configuré : il manque GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET ou GOOGLE_REFRESH_TOKEN dans les
          variables du service.
        </div>
      </section>
    );
  }
  let tree: DocTree;
  try {
    tree = await getDocTree();
  } catch (e) {
    return (
      <section>
        <DocHeader intro />
        <div className="card-empty">Le dossier Drive ne répond pas : {e instanceof Error ? e.message : "erreur inconnue"}</div>
      </section>
    );
  }

  const edit: EditCtx = (await canEditView(user, "/ressources/documentation")) ? { folders: folderOptions(tree), rootId: tree.root.id } : null;
  if (q) {
    const hits = await searchDocs(tree, q);
    return (
      <DocShell tree={tree} current={null} q={q} edit={edit}>
        <SearchResults tree={tree} q={q} hits={hits} />
      </DocShell>
    );
  }
  const home = homeDocOf(tree.root);
  return (
    <DocShell tree={tree} current={null} intro edit={edit}>
      {home ? <DocArticle tree={tree} node={home} home edit={edit} /> : null}
      {tree.all.length === 0 ? <div className="card-empty">Le dossier est vide pour l&apos;instant.</div> : <RecentList tree={tree} />}
    </DocShell>
  );
}
