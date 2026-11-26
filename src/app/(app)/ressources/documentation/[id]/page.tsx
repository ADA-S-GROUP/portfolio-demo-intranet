import Link from "next/link";
import { canEditView, requireView } from "@/lib/auth/views";
import { DocArticle, DocHeader, DocShell, FolderView, MediaView, homeDocOf, type EditCtx } from "@/components/docs/DocViews";
import { docsConfigured, getDocTree, type DocTree } from "@/lib/docs/drive";
import { folderOptions } from "@/lib/docs/editData";

export const metadata = { title: "Documentation — Portail Démo" };

/** Un fichier ou un dossier de la documentation (id Drive) ; seuls les éléments du dossier racine sont servis. */
export default async function DocPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireView("/ressources/documentation");
  const { id } = await params;

  let tree: DocTree | null = null;
  let error = "L'accès Google n'est pas configuré.";
  if (docsConfigured()) {
    try {
      tree = await getDocTree();
    } catch (e) {
      error = e instanceof Error ? e.message : "erreur inconnue";
    }
  }
  if (!tree) {
    return (
      <section>
        <DocHeader />
        <div className="card-empty">Le dossier Drive ne répond pas : {error}</div>
      </section>
    );
  }

  const node = tree.byId.get(id);
  if (!node || node.id === tree.root.id) {
    return (
      <DocShell tree={tree} current={null}>
        <div className="card-empty">
          Ce fichier n&apos;est pas (ou plus) dans le dossier de la documentation. <Link href="/ressources/documentation">Retour à l&apos;accueil →</Link>
        </div>
      </DocShell>
    );
  }

  const folderHome = node.kind === "folder" ? homeDocOf(node) : null;
  const edit: EditCtx = (await canEditView(user, "/ressources/documentation")) ? { folders: folderOptions(tree), rootId: tree.root.id } : null;
  return (
    <DocShell tree={tree} current={node} edit={edit}>
      {node.kind === "doc" ? (
        <DocArticle tree={tree} node={node} edit={edit} />
      ) : node.kind === "folder" ? (
        folderHome ? <DocArticle tree={tree} node={folderHome} edit={edit} /> : <FolderView tree={tree} node={node} edit={edit} />
      ) : (
        <MediaView tree={tree} node={node} edit={edit} />
      )}
    </DocShell>
  );
}
