import Link from "next/link";
import { canEditView, requireView } from "@/lib/auth/views";
import { DocHeader, DocShell, type EditCtx } from "@/components/docs/DocViews";
import { docsConfigured, getDocTree, type DocTree } from "@/lib/docs/drive";
import { folderOptions } from "@/lib/docs/editData";
import { planMapImport } from "@/lib/docs/edit";
import { MapImport } from "@/components/docs/MapImport";
import { MAP_NONE, filterMap, getProcessMap, mapValues, processMapHtml, type MapFilters } from "@/lib/docs/processMap";

export const metadata = { title: "Cartographie des process — Documentation — Portail Démo" };

const VIEW = "/ressources/documentation";
const FILTERS: { key: keyof MapFilters; label: string }[] = [
  { key: "priorite", label: "Prio" },
  { key: "statut", label: "Texte" },
  { key: "video", label: "Vidéo" },
  { key: "responsable", label: "Responsable" },
];

/**
 * Cartographie des process : un tableau par catégorie (dossier de premier niveau), une ligne par page, calculé à chaque
 * affichage à partir des propriétés des pages. Modifier une page (statut, vidéo…) la met à jour ici aussitôt.
 */
export default async function ProcessMapPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user } = await requireView(VIEW);
  const sp = await searchParams;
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
  const edit: EditCtx = (await canEditView(user, VIEW)) ? { folders: folderOptions(tree), rootId: tree.root.id } : null;
  const map = await getProcessMap(tree);
  const filters: MapFilters = Object.fromEntries(FILTERS.map((f) => [f.key, (sp[f.key] ?? "").slice(0, 100) || undefined]));
  const active = Object.values(filters).some(Boolean);
  const html = processMapHtml(tree, filterMap(map, filters));
  const importPlan = edit ? await planMapImport() : null;

  return (
    <DocShell tree={tree} current={null} edit={edit} map>
      <article className="doc">
        <h1 className="doc-title">Cartographie des process.</h1>
        <p className="doc-drive">
          Calculée à partir des propriétés de chaque page (prio, texte = statut, vidéo, responsable, dernière revue, reste à faire) :
          modifiez une page, la ligne suit. Une vidéo non renseignée apparaît « faite » quand la page en affiche une.
        </p>
        <p className="doc-map-legend">
          <b>Texte</b> : ✅ à jour · 🟡 incomplète · 🔴 à revoir · ⬜ à écrire &nbsp;·&nbsp; <b>Vidéo</b> : 🎥 faite · 📌 prévue · ⬜ à tourner · — pas
          utile &nbsp;·&nbsp; <b>Prio</b> (passation) : P1 indispensable au run · P2 utile · P3 rare ou secondaire
        </p>
        {importPlan && importPlan.pages.length > 0 && <MapImport plan={importPlan} />}
        <form className="doc-map-filters" action={`${VIEW}/cartographie`}>
          {FILTERS.map((f) => (
            <label key={f.key}>
              <span>{f.label}</span>
              <select name={f.key} defaultValue={filters[f.key] ?? ""}>
                <option value="">Tous</option>
                <option value={MAP_NONE}>{MAP_NONE}</option>
                {mapValues(map, f.key).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button type="submit" className="btn-secondary">
            Filtrer
          </button>
          {active && <Link href={`${VIEW}/cartographie`}>Tout afficher</Link>}
        </form>
        <div className="doc-body doc-body-wide" dangerouslySetInnerHTML={{ __html: html }} />
        <p className="footnote">
          Pour l&apos;afficher dans une page (par exemple « Cartographie des process »), écrivez-y un bloc <code>```cartographie</code> suivi
          d&apos;une ligne <code>```</code>.
        </p>
      </article>
    </DocShell>
  );
}
