import Link from "next/link";
import { redirect } from "next/navigation";
import { canEditView, requireView } from "@/lib/auth/views";
import { DocHeader } from "@/components/docs/DocViews";
import { NewDocForm } from "@/components/docs/NewDocForm";
import { docsConfigured, getDocTree } from "@/lib/docs/drive";
import { TEMPLATES, findTemplate } from "@/lib/docs/edit";
import { folderOptions } from "@/lib/docs/editData";

export const metadata = { title: "Nouvelle page — Documentation — Portail Démo" };

const VIEW = "/ressources/documentation";

/** Nouvelle page de la documentation, à partir de « Modèle - Procédure » ou « Modèle - Référence ». `?dossier=` = dossier proposé. */
export default async function NewDocPage({ searchParams }: { searchParams: Promise<{ dossier?: string }> }) {
  const { user } = await requireView(VIEW);
  if (!(await canEditView(user, VIEW)) || !docsConfigured()) redirect(VIEW);
  const tree = await getDocTree();
  const { dossier } = await searchParams;
  const folders = folderOptions(tree);
  const initial = folders.some((f) => f.id === dossier) ? dossier! : tree.root.id;
  const templates = (Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]).map((key) => ({
    key,
    label: TEMPLATES[key].replace(/^Modèle - /, ""),
    available: !!findTemplate(tree, key),
  }));
  return (
    <section className="docs">
      <DocHeader />
      <nav className="doc-crumbs" aria-label="Emplacement">
        <Link href={VIEW}>Documentation</Link> › Nouvelle page
      </nav>
      <h1 className="doc-title">Nouvelle page.</h1>
      <p className="subtitle">
        La page est créée dans le dossier Drive à partir du modèle, puis l&apos;éditeur s&apos;ouvre. Son nom doit être unique dans
        toute la documentation.
      </p>
      <NewDocForm folders={folders} initialFolder={initial} templates={templates} />
    </section>
  );
}
