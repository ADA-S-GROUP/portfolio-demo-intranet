import Link from "next/link";
import { redirect } from "next/navigation";
import { canEditView, requireView } from "@/lib/auth/views";
import { DocHeader } from "@/components/docs/DocViews";
import { DocEditor } from "@/components/docs/DocEditor";
import { clearDocsCache, docsConfigured, getDocTree, getFileMeta, readDocForEdit, type DocTree } from "@/lib/docs/drive";
import { getOptionLists } from "@/lib/queries/options";
import { getTeam } from "@/lib/queries/tickets";
import { notEditable } from "@/lib/docs/edit";
import { clientNodes } from "@/lib/docs/editData";
import { readProps } from "@/lib/docs/frontmatter";
import { splitFrontmatter } from "@/lib/docs/markdown";

export const metadata = { title: "Modifier — Documentation — Portail Démo" };

const VIEW = "/ressources/documentation";

/** Éditeur d'une page : toujours ouvert sur la version actuelle du Drive (relue si elle a changé). */
export default async function EditDocPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireView(VIEW);
  const { id } = await params;
  const back = `${VIEW}/${id}`;
  if (!(await canEditView(user, VIEW)) || !docsConfigured()) redirect(back);

  let tree: DocTree = await getDocTree();
  let node = tree.byId.get(id);
  if (!node) redirect(back);
  const why = notEditable(node);
  if (why) {
    return (
      <section className="docs">
        <DocHeader />
        <div className="card-empty">
          {why} <Link href={back}>Retour à la page →</Link>
        </div>
      </section>
    );
  }
  // Le Drive fait foi : si le fichier a changé depuis la dernière lecture, l'arborescence est relue.
  const meta = await getFileMeta(id);
  if (meta.md5 !== node.md5 || meta.modifiedTime !== node.modifiedTime) {
    clearDocsCache();
    tree = await getDocTree();
    node = tree.byId.get(id);
    if (!node) redirect(back);
  }
  const { text } = await readDocForEdit(node);
  const fm = splitFrontmatter(text);
  const [lists, team] = await Promise.all([getOptionLists(), getTeam()]);

  return (
    <section className="docs">
      <DocHeader />
      <DocEditor
        id={node.id}
        title={node.title}
        backHref={back}
        baseMd5={meta.md5}
        mode={fm.error ? "full" : "body"}
        text={fm.error ? text : fm.body}
        props={fm.error ? null : readProps(text)}
        lists={{ doc_type: lists.doc_type, doc_status: lists.doc_status, doc_priority: lists.doc_priority, doc_video: lists.doc_video, task_tool: lists.task_tool }}
        team={[...new Set(team.map((t) => t.name))]}
        isAdmin={user.role === "admin"}
        nodes={clientNodes(tree)}
        rootId={tree.root.id}
      />
    </section>
  );
}
