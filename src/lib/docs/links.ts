import type { DocNode, DocTree } from "./drive";
import { normName } from "./names";
import type { MdContext, MdTarget } from "./markdown";

/** Adresse d'un fichier ou dossier dans le portail. */
export const docHref = (node: DocNode, root: DocNode) =>
  node.id === root.id ? "/ressources/documentation" : `/ressources/documentation/${node.id}`;

/** Images et PDF passent par le portail (session vérifiée) ; les vidéos s'ouvrent dans le lecteur Drive. */
export const mediaSrc = (node: DocNode) => `/api/documentation/fichiers/${node.id}`;
export const videoSrc = (node: DocNode) => `https://drive.google.com/file/d/${encodeURIComponent(node.id)}/preview`;

/** Ce que la résolution des liens lit d'un fichier : une arborescence réelle ou simulée (renommage, déplacement). */
export type LinkNode = Pick<DocNode, "id" | "name" | "kind" | "path" | "parentId">;
export type LinkTree<N extends LinkNode = LinkNode> = { all: N[] };

/** Nom comparé d'un fichier : un document sans `.md`, un média avec son extension (`capture.png`). */
const keyOf = (n: LinkNode) => normName(n.name);

/**
 * Lien à la Obsidian `[[Nom]]` ou `[[Dossier/Nom]]` : par le nom du fichier (sans accents ni casse, `.md` et numéro
 * d'ordre facultatifs), n'importe où dans l'arborescence (un dossier aussi). Plusieurs fichiers du même nom : celui du même dossier,
 * sinon le moins profond.
 */
export function resolveName<N extends LinkNode>(tree: LinkTree<N>, target: string, from: LinkNode | null): N | null {
  const parts = target.split("/").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const name = normName(parts[parts.length - 1]);
  const dirs = parts.slice(0, -1).map(normName);
  const hits = tree.all.filter((n) => {
    if (keyOf(n) !== name) return false;
    if (!dirs.length) return true;
    const p = n.path.map(normName);
    return dirs.every((d, i) => p[p.length - dirs.length + i] === d);
  });
  if (hits.length <= 1) return hits[0] ?? null;
  // Un fichier avant un dossier du même nom (`Levées/Levées.md` avant le dossier `Levées`), puis le même dossier, puis le moins profond.
  const files = hits.filter((n) => n.kind !== "folder");
  const pool = files.length ? files : hits;
  const same = from && pool.find((n) => n.parentId === from.parentId);
  return same || [...pool].sort((a, b) => a.path.length - b.path.length)[0];
}

/** Lien Markdown relatif (`../Levées/Clôture.md`, `Images/capture.png`) depuis le fichier `from` ; à défaut, par le nom. */
export function resolvePath<N extends LinkNode>(tree: LinkTree<N>, href: string, from: LinkNode | null): N | null {
  let raw: string;
  try {
    raw = decodeURIComponent(href);
  } catch {
    raw = href;
  }
  const segs = raw.split("/").filter((s) => s && s !== ".");
  const base = raw.startsWith("/") ? [] : [...(from?.path ?? [])];
  for (const s of segs.slice(0, -1)) {
    if (s === "..") base.pop();
    else base.push(s);
  }
  const last = segs[segs.length - 1];
  if (!last) return null;
  const want = [...base.map(normName), normName(last)].join("/");
  const exact = tree.all.find((n) => [...n.path.map(normName), keyOf(n)].join("/") === want);
  return exact ?? resolveName(tree, last, from);
}

/** Cibles des liens internes d'un texte (`[[…]]` et liens `.md`), pour « Pages qui renvoient ici ». */
export function linkTargets(text: string): { wiki: string[]; paths: string[] } {
  const wiki = [...text.matchAll(/!?\[\[([^\]\n|#]+)[^\]\n]*\]\]/g)].map((m) => m[1]);
  const paths = [...text.matchAll(/\]\(([^)\s]+\.md)(?:#[^)]*)?\)/gi)].map((m) => m[1]).filter((p) => !/^[a-z]+:/i.test(p));
  return { wiki, paths };
}

/** Ce que désigne un fichier de l'arborescence, pour le rendu Markdown. */
export function targetOf(tree: DocTree, n: DocNode): MdTarget {
  const href = docHref(n, tree.root);
  if (n.kind === "image" || n.kind === "pdf") return { type: n.kind, href, name: n.name, src: mediaSrc(n) };
  if (n.kind === "video") return { type: "video", href, name: n.name, src: videoSrc(n) };
  return { type: n.kind === "doc" ? "doc" : n.kind === "folder" ? "folder" : "other", href, name: n.kind === "doc" ? n.title : n.name };
}

/** Résolution des liens d'un fichier `from` (null = racine). */
export function docContext(tree: DocTree, from: DocNode | null): MdContext {
  const wrap = (n: DocNode | null) => (n ? targetOf(tree, n) : null);
  return {
    byName: (target) => wrap(resolveName(tree, target, from)),
    byPath: (href) => wrap(resolvePath(tree, href, from)),
  };
}
