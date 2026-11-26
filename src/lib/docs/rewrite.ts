import { fromMarkdown } from "mdast-util-from-markdown";
import { resolveName, resolvePath, type LinkNode, type LinkTree } from "./links";
import { MD_EXT, ORDER_PREFIX } from "./names";
import { splitFrontmatter } from "./markdown";

/**
 * Réécriture des liens quand un fichier change de nom ou de place (édition depuis le portail).
 *
 * 1. `findLinks` repère les liens d'un texte avec leur position exacte : `[[Nom]]`, `![[média]]` (même expression que
 *    le rendu, `markdown.ts`) et liens Markdown relatifs `[texte](../Dossier/Page.md)`, `![](Images/x.png)`. Le texte est
 *    analysé par `mdast-util-from-markdown` (l'analyseur de remark / unified) : un lien écrit dans du code (bloc ou
 *    `en ligne`) ou dans du HTML n'est pas un lien pour le portail, il n'est jamais touché.
 * 2. `simulate` construit l'arborescence telle qu'elle sera après les changements (noms, dossiers).
 * 3. `planLinkEdits` résout chaque lien avant et après : seul un lien qui désignait un fichier et ne le désignerait plus
 *    est réécrit, au plus près de son écriture d'origine (numéro d'ordre, `.md`, dossier, `#titre`, `|alias`, `<…>`).
 *    Tout le reste du texte est conservé à l'octet près.
 */

export type LinkOcc =
  | { kind: "wiki"; start: number; end: number; embed: boolean; name: string; rest: string }
  | { kind: "path"; start: number; end: number; path: string; hash: string; angle: boolean };

type Range = [number, number];

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WIKI = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const INLINE_DEST = /\]\(\s*(<[^>\n]*>|[^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)$/;
const DEF_DEST = /^\s*\[(?:[^\]\\]|\\.)*\]:\s*(<[^>\n]*>|\S+)/;

type MdNode = { type: string; url?: string; position?: { start: { offset?: number }; end: { offset?: number } }; children?: MdNode[] };

/** Liens d'un texte Markdown complet (propriétés en tête comprises pour les `[[…]]`). */
export function findLinks(text: string): LinkOcc[] {
  const body = splitFrontmatter(text).body;
  const offset = text.length - body.length;
  const code: Range[] = [];
  const dests: LinkOcc[] = [];
  const visit = (n: MdNode) => {
    const s = n.position?.start.offset;
    const e = n.position?.end.offset;
    if (s !== undefined && e !== undefined) {
      if (n.type === "code" || n.type === "inlineCode" || n.type === "html") code.push([offset + s, offset + e]);
      if ((n.type === "link" || n.type === "image" || n.type === "definition") && n.url && !n.url.startsWith("#") && !SCHEME.test(n.url)) {
        const slice = body.slice(s, e);
        const m = n.type === "definition" ? DEF_DEST.exec(slice) : INLINE_DEST.exec(slice);
        if (m) {
          const at = s + m.index + m[0].lastIndexOf(m[1], m[0].length - 1);
          const raw = m[1];
          const angle = raw.startsWith("<");
          const url = angle ? raw.slice(1, -1) : raw;
          const i = url.indexOf("#");
          const path = i < 0 ? url : url.slice(0, i);
          if (path) dests.push({ kind: "path", start: offset + at, end: offset + at + raw.length, path, hash: i < 0 ? "" : url.slice(i), angle });
        }
      }
    }
    n.children?.forEach(visit);
  };
  visit(fromMarkdown(body) as unknown as MdNode);

  const inCode = (a: number, b: number) => code.some(([s, e]) => a < e && b > s);
  const out: LinkOcc[] = [];
  for (const m of text.matchAll(WIKI)) {
    const start = m.index;
    const end = start + m[0].length;
    if (inCode(start, end)) continue;
    let name = m[2].split("|")[0].split("#")[0];
    // Dans un tableau, l'alias s'écrit `[[Nom\|texte]]`.
    if (name.endsWith("\\")) name = name.slice(0, -1);
    out.push({ kind: "wiki", start, end, embed: m[1] === "!", name, rest: m[2].slice(name.length) });
  }
  for (const d of dests) if (!inCode(d.start, d.end)) out.push(d);
  return out.sort((a, b) => a.start - b.start);
}

/* ── Arborescence simulée ── */

export type FileChange = { id: string; name?: string; parentId?: string };

export type SimTree = LinkTree<LinkNode> & { byId: Map<string, LinkNode> };

/** L'arborescence après les changements : noms, dossiers parents et chemins recalculés. */
export function simulate(all: LinkNode[], rootId: string, changes: FileChange[]): SimTree {
  const byChange = new Map(changes.map((c) => [c.id, c]));
  const clones = all.map((n) => {
    const c = byChange.get(n.id);
    return { ...n, name: c?.name ?? n.name, parentId: c?.parentId ?? n.parentId, path: [] as string[] };
  });
  const byId = new Map<string, LinkNode>(clones.map((n) => [n.id, n]));
  const memo = new Map<string, string[]>();
  const pathOf = (n: LinkNode, depth = 0): string[] => {
    if (!n.parentId || n.parentId === rootId || depth > 20) return [];
    const hit = memo.get(n.id);
    if (hit) return hit;
    const p = byId.get(n.parentId);
    const path = p ? [...pathOf(p, depth + 1), p.name] : [];
    memo.set(n.id, path);
    return path;
  };
  for (const n of clones) n.path = pathOf(n);
  return { all: clones, byId };
}

/* ── Réécriture ── */

function resolveOcc<N extends LinkNode>(tree: LinkTree<N>, o: LinkOcc, from: LinkNode | null): N | null {
  if (o.kind === "wiki") return o.name.trim() ? resolveName(tree, o.name.trim(), from) : null;
  return resolvePath(tree, o.path, from);
}

/**
 * Chemin relatif écrit à la lettre (dossiers et nom exacts, numéros d'ordre compris, casse ignorée) : le portail
 * retrouve un fichier même si le chemin a vieilli, Obsidian et les IA non. Un chemin exact doit le rester.
 */
function literalTarget<N extends LinkNode>(tree: LinkTree<N>, path: string, from: LinkNode | null): N | null {
  let raw = path;
  try {
    raw = decodeURIComponent(path);
  } catch {}
  const segs = raw.split("/").filter((s) => s && s !== ".");
  const base = raw.startsWith("/") ? [] : [...(from?.path ?? [])];
  for (const s of segs.slice(0, -1)) {
    if (s === "..") base.pop();
    else base.push(s);
  }
  const want = [...base, segs[segs.length - 1] ?? ""].join("/").toLowerCase();
  return tree.all.find((n) => [...n.path, n.name].join("/").toLowerCase() === want) ?? null;
}

/** Écritures possibles d'un `[[…]]` vers `target`, de la plus proche de l'original à la plus qualifiée. */
function wikiCandidates(target: LinkNode, oldName: string): string[] {
  const oldLast = (oldName.split("/").pop() ?? "").trim();
  const bare = target.kind === "doc" ? target.name.replace(MD_EXT, "") : target.name;
  let base = ORDER_PREFIX.test(oldLast) ? bare : bare.replace(ORDER_PREFIX, "") || bare;
  if (target.kind === "doc" && MD_EXT.test(oldLast)) base += MD_EXT.exec(target.name)?.[0] ?? ".md";
  // Même nombre de dossiers que l'original d'abord (`[[Dossier/Nom]]` garde son dossier), puis du plus court au plus long.
  const depth = Math.min(oldName.split("/").filter((p) => p.trim()).length - 1, target.path.length);
  const all = Array.from({ length: target.path.length + 1 }, (_, k) => [...target.path.slice(target.path.length - k), base].join("/"));
  return [all[depth], ...all.filter((_, k) => k !== depth)];
}

const encodeSeg = (s: string) => s.replace(/[%\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/** Chemin relatif de `from` (fichier) vers `target`, écrit comme l'original (`<…>` ou encodé, absolu si l'original l'était). */
function pathFor(o: Extract<LinkOcc, { kind: "path" }>, target: LinkNode, from: LinkNode | null): string {
  const to = [...target.path, target.name];
  let segs: string[];
  if (o.path.startsWith("/")) segs = ["", ...to];
  else {
    const dir = from?.path ?? [];
    let i = 0;
    while (i < dir.length && i < target.path.length && dir[i] === target.path[i]) i++;
    segs = [...Array<string>(dir.length - i).fill(".."), ...to.slice(i)];
  }
  if (o.angle) return `<${segs.join("/")}${o.hash}>`;
  return segs.map(encodeSeg).join("/") + o.hash;
}

export type PageEdit = {
  id: string;
  after: string;
  /** Liens réécrits. */
  count: number;
  /** Liens qui désignaient le fichier et qu'on ne sait pas réécrire : à corriger à la main. */
  unresolved: number;
};

/**
 * Réécritures nécessaires dans `docs` pour que chaque lien désigne, après les changements, le même fichier qu'avant.
 * `editable` = faux pour un fichier qu'on n'écrit pas (Google Doc) : ses liens touchés sont comptés « à la main ».
 */
export function planLinkEdits(
  before: LinkTree<LinkNode>,
  after: SimTree,
  docs: { node: LinkNode; text: string; editable: boolean }[],
): PageEdit[] {
  const out: PageEdit[] = [];
  for (const { node, text, editable } of docs) {
    const fromNew = after.byId.get(node.id) ?? null;
    const edits: { start: number; end: number; value: string }[] = [];
    let unresolved = 0;
    for (const o of findLinks(text)) {
      const was = resolveOcc(before, o, node);
      if (!was) continue;
      // Un chemin relatif exact avant doit rester exact (Obsidian ne retrouve pas un fichier par son nom seul).
      const strict = o.kind === "path" && literalTarget(before, o.path, node)?.id === was.id;
      const now = strict ? literalTarget(after, (o as Extract<LinkOcc, { kind: "path" }>).path, fromNew) : resolveOcc(after, o, fromNew);
      if (now?.id === was.id) continue;
      const target = after.byId.get(was.id);
      let value: string | null = null;
      if (target && o.kind === "wiki") {
        const name = wikiCandidates(target, o.name).find((c) => resolveName(after, c, fromNew)?.id === target.id);
        if (name) value = `${o.embed ? "!" : ""}[[${name}${o.rest}]]`;
      } else if (target && o.kind === "path") {
        const v = pathFor(o, target, fromNew);
        const check = v.startsWith("<") ? v.slice(1, -1) : v;
        if (literalTarget(after, check.split("#")[0], fromNew)?.id === target.id) value = v;
      }
      if (value === null || !editable) unresolved++;
      else edits.push({ start: o.start, end: o.end, value });
    }
    if (!edits.length && !unresolved) continue;
    let result = text;
    for (const e of [...edits].sort((a, b) => b.start - a.start)) result = result.slice(0, e.start) + e.value + result.slice(e.end);
    // Les propriétés en tête doivent rester lisibles : sinon on laisse ces liens-là, à corriger à la main.
    if (result !== text && !splitFrontmatter(text).error && splitFrontmatter(result).error) {
      const fmEnd = text.length - splitFrontmatter(text).body.length;
      const kept = edits.filter((e) => e.start >= fmEnd);
      unresolved += edits.length - kept.length;
      edits.splice(0, edits.length, ...kept);
      result = text;
      for (const e of [...edits].sort((a, b) => b.start - a.start)) result = result.slice(0, e.start) + e.value + result.slice(e.end);
    }
    out.push({ id: node.id, after: result, count: edits.length, unresolved });
  }
  return out;
}

/* ── Place dans un dossier (numéro d'ordre « 01 - ») ── */

const PREFIX = /^(\d+)(\s*[-–.)]?\s+)/;

export type Sibling = { id: string; name: string };

/**
 * Numéro d'ordre d'un fichier placé après `afterId` (null = en tête) parmi `siblings` (le fichier exclu). Si le dossier
 * n'est pas numéroté : pas de numéro. Sinon le premier numéro libre après le précédent ; si le suivant le prend déjà,
 * les suivants sont décalés d'un cran (seulement ce qu'il faut). Renvoie le préfixe et les renommages des voisins.
 */
export function placeInFolder(siblings: Sibling[], afterId: string | null): { prefix: string; renames: { id: string; name: string }[] } {
  const numbered = siblings
    .map((s) => ({ ...s, m: PREFIX.exec(s.name) }))
    .filter((s): s is Sibling & { m: RegExpExecArray } => !!s.m)
    .map((s) => ({ id: s.id, name: s.name, n: Number(s.m[1]), width: s.m[1].length, sep: s.m[2], rest: s.name.slice(s.m[0].length) }))
    .sort((a, b) => a.n - b.n || a.name.localeCompare(b.name, "fr", { numeric: true }));
  if (!numbered.length) return { prefix: "", renames: [] };
  const width = Math.max(2, ...numbered.map((s) => s.width));
  const sep = numbered[0].sep;
  const fmt = (n: number) => String(n).padStart(width, "0") + sep;
  const idx = afterId === null ? -1 : numbered.findIndex((s) => s.id === afterId);
  const prev = idx >= 0 ? numbered[idx].n : afterId === null ? 0 : numbered[numbered.length - 1].n;
  const from = idx >= 0 || afterId === null ? idx + 1 : numbered.length;
  const own = prev + 1;
  const renames: { id: string; name: string }[] = [];
  let cur = own;
  for (const s of numbered.slice(from)) {
    if (s.n > cur) break;
    cur += 1;
    renames.push({ id: s.id, name: fmt(cur) + s.rest });
  }
  return { prefix: fmt(own), renames };
}
