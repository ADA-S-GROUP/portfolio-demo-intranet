import Link from "next/link";
import type { ReactNode } from "react";
import { RessourcesTabs } from "@/components/ressources/RessourcesTabs";
import { refreshDocs } from "@/app/(app)/ressources/documentation/actions";
import { isAnnex, isFolderHome, readDocText, type DocKind, type DocNode, type DocTree } from "@/lib/docs/drive";
import { docContext, docHref, mediaSrc, videoSrc } from "@/lib/docs/links";
import { renderInline, renderMarkdown, splitFrontmatter, type MdContext } from "@/lib/docs/markdown";
import { backlinksOf, type SearchHit } from "@/lib/docs/search";
import { notEditable } from "@/lib/docs/edit";
import type { FolderOption } from "@/lib/docs/editData";
import { propText } from "@/lib/docs/frontmatter";
import { HIDDEN_PROPS, propLabel, propRank, reviewLate, statusClass } from "@/lib/docs/props";
import { getProcessMap, processMapHtml } from "@/lib/docs/processMap";
import { DocManage } from "./DocManage";

const VIEW = "/ressources/documentation";

const KIND_LABEL: Record<DocKind, string> = { folder: "Dossier", doc: "Page", image: "Image", video: "Vidéo", pdf: "PDF", other: "Fichier" };

const dateFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
const fmtDate = (iso: string) => (iso ? dateFmt.format(new Date(iso)) : "–");
const fmtDateTime = (iso: string) => (iso ? `${dateFmt.format(new Date(iso))} à ${timeFmt.format(new Date(iso))}` : "–");

/** Page d'accueil d'un dossier (`isFolderHome`), affichée à son ouverture. */
export const homeDocOf = (folder: DocNode) => folder.children.find((c) => isFolderHome(folder, c)) ?? null;

/** Pour une personne qui peut modifier (Accès aux vues) : dossiers proposés pour déplacer ou créer. Sinon null. */
export type EditCtx = { folders: FolderOption[]; rootId: string } | null;

/* ── Cadre : en-tête, arborescence, contenu ── */

function ancestors(tree: DocTree, node: DocNode | null): DocNode[] {
  const out: DocNode[] = [];
  for (let n = node?.parentId ? tree.byId.get(node.parentId) : undefined; n && n.id !== tree.root.id; n = n.parentId ? tree.byId.get(n.parentId) : undefined) {
    out.unshift(n);
  }
  return out;
}

function TreeList({
  folder,
  tree,
  current,
  open,
  only,
}: {
  folder: DocNode;
  tree: DocTree;
  current: DocNode | null;
  open: Set<string>;
  /** À la racine : les fichiers à afficher (process ou annexes). */
  only?: DocNode[];
}) {
  const nodes = only ?? folder.children;
  return (
    <ul className="doc-tree-list">
      {nodes.map((n) =>
        n.kind === "folder" ? (
          <li key={n.id}>
            <details open={open.has(n.id)}>
              <summary className={n.id === current?.id ? "doc-tree-folder is-current" : "doc-tree-folder"}>{n.title}</summary>
              {n.children.length ? <TreeList folder={n} tree={tree} current={current} open={open} /> : <span className="doc-tree-empty">Dossier vide</span>}
            </details>
          </li>
        ) : (
          <li key={n.id}>
            <Link
              href={docHref(n, tree.root)}
              className={`doc-tree-link${isFolderHome(folder, n) ? " is-home" : ""}${n.id === current?.id ? " is-current" : ""}`}
              aria-current={n.id === current?.id ? "page" : undefined}
            >
              {n.kind !== "doc" && <span className="doc-tree-kind">{KIND_LABEL[n.kind]}</span>}
              {n.title}
            </Link>
          </li>
        ),
      )}
    </ul>
  );
}

export function DocHeader({ intro }: { intro?: boolean }) {
  return (
    <>
      <span className="eyebrow">Ressources</span>
      {intro && (
        <>
          <h1>Documentation.</h1>
          <p className="subtitle">Les process de l'équipe, écrits en Markdown et lus ici.</p>
        </>
      )}
      <RessourcesTabs current={VIEW} />
    </>
  );
}

export function DocShell({
  tree,
  current,
  q,
  intro,
  edit,
  map,
  children,
}: {
  tree: DocTree;
  current: DocNode | null;
  q?: string;
  intro?: boolean;
  edit?: EditCtx;
  /** Page de la cartographie (lien surligné). */
  map?: boolean;
  children: ReactNode;
}) {
  const newIn = current?.kind === "folder" ? current.id : current?.parentId && current.parentId !== tree.root.id ? current.parentId : null;
  const open = new Set(ancestors(tree, current).map((n) => n.id));
  if (current?.kind === "folder") open.add(current.id);
  // Racine : les catégories de process d'un côté, les annexes (fichiers à la racine, Images, Vidéos…) de l'autre.
  // L'accueil de la racine est le lien « Accueil » du haut : pas de doublon.
  const top = tree.root.children.filter((n) => !isFolderHome(tree.root, n));
  const annexes = top.filter((n) => isAnnex(tree.root, n));
  const processes = top.filter((n) => !isAnnex(tree.root, n));
  const inAnnex = !!current && annexes.some((a) => a.id === current.id || open.has(a.id));
  return (
    <section className="docs">
      <DocHeader intro={intro} />
      <div className="docs-grid">
        <aside className="docs-side">
          <form action={VIEW} className="docs-search" role="search">
            <input type="search" name="q" defaultValue={q} placeholder="Rechercher dans la doc…" aria-label="Rechercher dans la documentation" />
          </form>
          <details className="docs-tree" open>
            <summary className="docs-tree-toggle">Sommaire</summary>
            <nav aria-label="Arborescence de la documentation">
              <Link href={VIEW} className={!current && !q && !map ? "doc-tree-link doc-tree-home is-current" : "doc-tree-link doc-tree-home"}>
                Accueil
              </Link>
              <Link href={`${VIEW}/cartographie`} className={`doc-tree-link doc-tree-home${map ? " is-current" : ""}`}>
                Cartographie des process
              </Link>
              <TreeList folder={tree.root} tree={tree} current={current} open={open} only={processes} />
              {annexes.length > 0 && (
                <details className="docs-annex" open={inAnnex}>
                  <summary className="doc-tree-folder">Annexes</summary>
                  <TreeList folder={tree.root} tree={tree} current={current} open={open} only={annexes} />
                </details>
              )}
            </nav>
          </details>
          <div className="docs-side-foot">
            {edit && (
              <Link href={`${VIEW}/nouvelle${newIn ? `?dossier=${newIn}` : ""}`} className="docs-new">
                + Nouvelle page
              </Link>
            )}
            <form action={refreshDocs}>
              <button type="submit" className="btn-link" title={`Dossier lu à ${timeFmt.format(new Date(tree.loadedAt))} (relu toutes les 5 minutes)`}>
                Rafraîchir
              </button>
            </form>
            {tree.root.webViewLink && (
              <a href={tree.root.webViewLink} target="_blank" rel="noopener noreferrer">
                Dossier Drive ↗
              </a>
            )}
          </div>
        </aside>
        <div className="docs-main">{children}</div>
      </div>
    </section>
  );
}

function Breadcrumb({ tree, node }: { tree: DocTree; node: DocNode }) {
  return (
    <nav className="doc-crumbs" aria-label="Emplacement">
      <Link href={VIEW}>Documentation</Link>
      {ancestors(tree, node).map((a) => (
        <span key={a.id}>
          {" › "}
          <Link href={docHref(a, tree.root)}>{a.title}</Link>
        </span>
      ))}
    </nav>
  );
}

/* ── Propriétés (en-tête du fichier) ── */

function DocProps({ data, error, ctx }: { data: Record<string, unknown>; error: string | null; ctx: MdContext }) {
  const keys = Object.keys(data).filter((k) => !HIDDEN_PROPS.has(k.toLowerCase()) && propText(data[k]).trim());
  keys.sort((a, b) => propRank(a) - propRank(b));
  if (!keys.length && !error) return null;
  return (
    <dl className="doc-props">
      {keys.map((k) => {
        const key = k.toLowerCase();
        const text = propText(data[k]);
        let extra: ReactNode = null;
        if (key === "revue" && reviewLate(text)) extra = <span className="doc-status is-warn">à relire (plus de 6 mois)</span>;
        return (
          <div key={k} className="doc-prop">
            <dt>{propLabel(k)}</dt>
            <dd>
              {key === "statut" || key === "video" ? (
                <span className={statusClass(text)}>{text}</span>
              ) : (
                <span dangerouslySetInnerHTML={{ __html: renderInline(text, ctx) }} />
              )}
              {extra}
            </dd>
          </div>
        );
      })}
      {error && <div className="doc-prop-error">{error}</div>}
    </dl>
  );
}

/** Boutons d'édition d'un fichier (page ou média). */
function Manage({ node, edit }: { node: DocNode; edit: EditCtx }) {
  if (!edit) return null;
  const ext = node.kind === "doc" ? "" : (/\.[a-z0-9]+$/i.exec(node.name)?.[0] ?? "");
  const why = node.kind === "doc" ? notEditable(node) : null;
  return (
    <DocManage
      node={{ id: node.id, title: node.title, kind: node.kind, base: ext ? node.name.slice(0, -ext.length) : node.title, ext, parentId: node.parentId }}
      editHref={node.kind === "doc" && !why ? `${VIEW}/${node.id}/modifier` : null}
      editBlocked={why}
      folders={edit.folders}
      rootId={edit.rootId}
    />
  );
}

function DriveLine({ node }: { node: DocNode }) {
  return (
    <p className="doc-drive">
      Créé le {fmtDate(node.createdTime)} · modifié le {fmtDateTime(node.modifiedTime)}
      {node.modifiedBy ? ` par ${node.modifiedBy}` : ""}
      {node.webViewLink && (
        <>
          {" · "}
          <a href={node.webViewLink} target="_blank" rel="noopener noreferrer">
            Ouvrir dans Drive ↗
          </a>
        </>
      )}
    </p>
  );
}

/* ── Une page Markdown ── */

export async function DocArticle({ tree, node, home, edit = null }: { tree: DocTree; node: DocNode; home?: boolean; edit?: EditCtx }) {
  let text: string;
  try {
    text = await readDocText(node);
  } catch (e) {
    return <div className="card-empty">Lecture impossible : {e instanceof Error ? e.message : "erreur Drive"}.</div>;
  }
  const fm = splitFrontmatter(text);
  const ctx = docContext(tree, node);
  // Bloc ```cartographie``` : le tableau des process, calculé à partir des propriétés des pages.
  if (/^```+\s*cartographie\s*$/im.test(fm.body)) {
    const html = processMapHtml(tree, await getProcessMap(tree));
    ctx.block = (lang) => (lang === "cartographie" ? html : null);
  }
  const { html, headings, title } = renderMarkdown(fm.body, ctx);
  const backlinks = home ? [] : await backlinksOf(tree, node);
  const fmTitle = typeof fm.data.titre === "string" ? fm.data.titre : typeof fm.data.title === "string" ? fm.data.title : null;
  const toc = headings.filter((h) => h.depth === 2 || h.depth === 3);
  return (
    <article className="doc">
      {!home && <Breadcrumb tree={tree} node={node} />}
      {!home && <h1 className="doc-title">{fmTitle || title || node.title}</h1>}
      <Manage node={node} edit={edit} />
      <DocProps data={fm.data} error={fm.error} ctx={ctx} />
      {!home && <DriveLine node={node} />}
      <div className={toc.length >= 3 ? "doc-layout has-toc" : "doc-layout"}>
        <div className="doc-body" dangerouslySetInnerHTML={{ __html: html }} />
        {toc.length >= 3 && (
          <nav className="doc-toc" aria-label="Sur cette page">
            <div className="doc-toc-title">Sur cette page</div>
            {toc.map((h) => (
              <a key={h.slug} href={`#${h.slug}`} className={h.depth === 3 ? "is-sub" : undefined}>
                {h.text}
              </a>
            ))}
          </nav>
        )}
      </div>
      {backlinks.length > 0 && (
        <div className="doc-backlinks">
          <div className="doc-toc-title">Pages qui renvoient ici</div>
          {backlinks.map((b) => (
            <Link key={b.id} href={docHref(b, tree.root)}>
              {b.title}
            </Link>
          ))}
        </div>
      )}
    </article>
  );
}

/* ── Dossier, médias, listes ── */

function FileList({ tree, nodes, showPath }: { tree: DocTree; nodes: DocNode[]; showPath?: boolean }) {
  return (
    <ul className="doc-list">
      {nodes.map((n) => (
        <li key={n.id}>
          <Link href={docHref(n, tree.root)}>{n.title}</Link>
          <span className="doc-list-meta">
            {KIND_LABEL[n.kind]}
            {showPath && n.path.length ? ` · ${n.path.join(" › ")}` : ""}
            {n.kind !== "folder" ? ` · modifié le ${fmtDate(n.modifiedTime)}${n.modifiedBy ? ` par ${n.modifiedBy}` : ""}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function FolderView({ tree, node, edit = null }: { tree: DocTree; node: DocNode; edit?: EditCtx }) {
  return (
    <article className="doc">
      <Breadcrumb tree={tree} node={node} />
      <h1 className="doc-title">{node.title}</h1>
      {edit && (
        <div className="doc-manage">
          <Link href={`${VIEW}/nouvelle?dossier=${node.id}`} className="btn-secondary">
            Nouvelle page dans ce dossier
          </Link>
        </div>
      )}
      {node.children.length ? <FileList tree={tree} nodes={node.children} /> : <div className="card-empty">Ce dossier est vide.</div>}
    </article>
  );
}

export function MediaView({ tree, node, edit = null }: { tree: DocTree; node: DocNode; edit?: EditCtx }) {
  return (
    <article className="doc">
      <Breadcrumb tree={tree} node={node} />
      <h1 className="doc-title">{node.title}</h1>
      <Manage node={node} edit={edit} />
      <DriveLine node={node} />
      {node.kind === "image" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="doc-media-full" src={mediaSrc(node)} alt={node.name} />
      )}
      {node.kind === "video" && (
        <>
          <span className="doc-video">
            <iframe src={videoSrc(node)} title={node.name} allow="autoplay; fullscreen" allowFullScreen />
          </span>
          <p className="footnote">Lecteur Google Drive : il faut être connecté à Google avec un compte qui a accès au drive partagé.</p>
        </>
      )}
      {node.kind === "pdf" && <iframe className="doc-pdf" src={mediaSrc(node)} title={node.name} />}
      {node.kind === "other" && <div className="card-empty">Ce fichier ne s&apos;affiche pas dans le portail : ouvrez-le dans Drive.</div>}
    </article>
  );
}

export function RecentList({ tree }: { tree: DocTree }) {
  const recent = tree.all
    .filter((n) => n.kind === "doc")
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
    .slice(0, 8);
  if (!recent.length) return null;
  return (
    <div className="doc-recent">
      <h2>Dernières modifications.</h2>
      <FileList tree={tree} nodes={recent} showPath />
    </div>
  );
}

export function SearchResults({ tree, q, hits }: { tree: DocTree; q: string; hits: SearchHit[] }) {
  return (
    <div className="doc">
      <h1 className="doc-title">Recherche : « {q} »</h1>
      {hits.length === 0 ? (
        <div className="card-empty">Aucun fichier ne contient tous ces mots.</div>
      ) : (
        <ul className="doc-list doc-hits">
          {hits.map((h) => (
            <li key={h.node.id}>
              <Link href={docHref(h.node, tree.root)}>{h.node.title}</Link>
              <span className="doc-list-meta">
                {KIND_LABEL[h.node.kind]}
                {h.node.path.length ? ` · ${h.node.path.join(" › ")}` : ""}
              </span>
              {h.snippet.length > 0 && (
                <p className="doc-hit-snippet">{h.snippet.map((s, i) => (s.hit ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>))}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
