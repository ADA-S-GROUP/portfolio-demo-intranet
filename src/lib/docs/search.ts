import "server-only";
import { readAllDocs, type DocNode, type DocTree } from "./drive";
import { linkTargets, resolveName, resolvePath } from "./links";
import { splitFrontmatter } from "./markdown";

/** Une lettre comparée : sans accent, en minuscule ; garde la longueur du texte (extraits surlignés). */
const foldChar = (c: string) => (c.normalize("NFD")[0] ?? c).toLowerCase();
const fold = (s: string) => Array.from(s, foldChar).join("");

/** Texte lisible d'un fichier pour un extrait : sans propriétés ni syntaxe Markdown. */
const plain = (md: string) =>
  splitFrontmatter(md)
    .body.replace(/!\[\[[^\]]*\]\]/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#+|>|[-*+]|\d+\.)\s*(\[[ xX]\]\s*)?(\[![a-z]+\][+-]?\s*)?/gm, "")
    .replace(/[*_`|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type Segment = { text: string; hit: boolean };
export type SearchHit = { node: DocNode; inTitle: boolean; snippet: Segment[] };

function segments(text: string, words: string[]): Segment[] {
  const folded = Array.from(text, foldChar);
  const chars = Array.from(text);
  const marks = new Array<boolean>(chars.length).fill(false);
  const f = folded.join("");
  // Indices en caractères (Array.from) : `folded` et `chars` ont la même longueur.
  const flat = Array.from(f);
  for (const w of words) {
    const wl = Array.from(w).length;
    for (let i = 0; i + wl <= flat.length; i++) {
      if (flat.slice(i, i + wl).join("") === w) for (let k = i; k < i + wl; k++) marks[k] = true;
    }
  }
  const out: Segment[] = [];
  chars.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.hit === marks[i]) last.text += c;
    else out.push({ text: c, hit: marks[i] });
  });
  return out;
}

/** Recherche dans les titres et les textes : tous les mots, sans accents ; titres d'abord, puis les plus récents. 50 au plus. */
export async function searchDocs(tree: DocTree, q: string): Promise<SearchHit[]> {
  const words = fold(q).split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const texts = new Map((await readAllDocs(tree)).map((d) => [d.node.id, plain(d.text)]));
  const hits: SearchHit[] = [];
  for (const node of tree.all) {
    if (node.kind === "folder") continue;
    const title = fold(node.title);
    const text = texts.get(node.id) ?? "";
    const hay = `${title} ${fold(text)}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const inTitle = words.every((w) => title.includes(w));
    const at = Math.max(0, ...words.map((w) => fold(text).indexOf(w)).filter((i) => i >= 0).slice(0, 1));
    const start = Math.max(0, at - 70);
    const excerpt = (start > 0 ? "…" : "") + Array.from(text).slice(start, start + 220).join("") + (text.length > start + 220 ? "…" : "");
    hits.push({ node, inTitle, snippet: text ? segments(excerpt, words) : [] });
  }
  return hits
    .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || b.node.modifiedTime.localeCompare(a.node.modifiedTime))
    .slice(0, 50);
}

/** Fichiers qui renvoient vers `node` (liens `[[…]]` ou liens relatifs). */
export async function backlinksOf(tree: DocTree, node: DocNode): Promise<DocNode[]> {
  const out: DocNode[] = [];
  for (const { node: from, text } of await readAllDocs(tree)) {
    if (from.id === node.id) continue;
    const { wiki, paths } = linkTargets(text);
    const points =
      wiki.some((w) => resolveName(tree, w.trim(), from)?.id === node.id) || paths.some((p) => resolvePath(tree, p, from)?.id === node.id);
    if (points) out.push(from);
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, "fr"));
}
