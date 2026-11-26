import "server-only";
import {
  GOOGLE_DOC_MIME,
  clearDocsCache,
  createDocFile,
  getDocTree,
  getFileMeta,
  readAllDocs,
  readDocForEdit,
  startUpload,
  updateFile,
  writeDocText,
  type DocNode,
  type DocTree,
} from "./drive";
import { readProps, setProps, type PropValues } from "./frontmatter";
import { splitFrontmatter } from "./markdown";
import { MD_EXT, ORDER_PREFIX, normName } from "./names";
import { placeInFolder, planLinkEdits, simulate, type FileChange, type PageEdit } from "./rewrite";

/**
 * Édition de la documentation depuis le portail : le Drive reste la seule source, le portail écrit dans les mêmes
 * fichiers `.md`. Règles : noms uniques dans tout le dossier ; un fichier changé dans Drive depuis l'ouverture de
 * l'éditeur n'est jamais écrasé (empreinte md5 du contenu) ; renommer ou déplacer réécrit les liens qui en dépendent
 * (`rewrite.ts`), rien d'autre. Les Google Docs se lisent mais ne s'écrivent pas (à modifier dans Drive).
 */

export class EditError extends Error {}

/** Caractères refusés dans un nom (liens `[[…]]`, chemins, Drive / Obsidian). */
const BAD_CHARS = /[\\/[\]|#^:*?"<>]/;
const MAX_NAME = 120;

/** Pourquoi un fichier ne se modifie pas depuis le portail (null = modifiable). */
export function notEditable(node: DocNode): string | null {
  if (node.kind !== "doc") return "Ce n'est pas une page.";
  if (node.mimeType === GOOGLE_DOC_MIME) return "Page Google Docs : elle se modifie dans Drive.";
  return null;
}

function checkTitle(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (!t) throw new EditError("Indiquez un nom.");
  if (t.length > MAX_NAME) throw new EditError(`Nom trop long (${MAX_NAME} caractères au plus).`);
  if (t.startsWith(".")) throw new EditError("Un nom ne commence pas par un point.");
  if (BAD_CHARS.test(t)) throw new EditError("Un nom ne contient pas ces caractères : \\ / [ ] | # ^ : * ? \" < >");
  return t;
}

/** Un autre fichier (hors dossiers) porte-t-il déjà ce nom (sans accents, casse, `.md` ni numéro d'ordre) ? */
function nameTaken(tree: DocTree, name: string, exceptId: string | null): DocNode | null {
  const key = normName(name);
  return tree.all.find((n) => n.kind !== "folder" && n.id !== exceptId && normName(n.name) === key) ?? null;
}

function assertFree(tree: DocTree, name: string, exceptId: string | null) {
  const other = nameTaken(tree, name, exceptId);
  if (other) throw new EditError(`Le nom « ${other.title} » est déjà pris${other.path.length ? ` (${other.path.join(" › ")})` : ""} : choisissez-en un autre.`);
}

const extOf = (node: DocNode) => (node.kind === "doc" ? (MD_EXT.exec(node.name)?.[0] ?? ".md") : (/\.[a-z0-9]+$/i.exec(node.name)?.[0] ?? ""));
const prefixOf = (name: string) => ORDER_PREFIX.exec(name)?.[0] ?? "";

function nodeOf(tree: DocTree, id: string): DocNode {
  const n = tree.byId.get(id);
  if (!n || n.id === tree.root.id) throw new EditError("Ce fichier n'est pas (ou plus) dans le dossier de la documentation.");
  return n;
}

/** Arborescence relue dans Drive : toute écriture part de l'état réel, pas d'une lecture vieille de 5 minutes. */
async function freshTree(): Promise<DocTree> {
  clearDocsCache();
  return getDocTree();
}

/* ── Enregistrer une page ── */

export type SaveInput = {
  id: string;
  /** Empreinte md5 du fichier à l'ouverture de l'éditeur. */
  baseMd5: string | null;
  /** `body` = corps seul (propriétés via `props`) ; `full` = fichier entier (propriétés illisibles, à corriger à la main). */
  mode: "body" | "full";
  text: string;
  props?: PropValues;
};

export type SaveResult =
  | { ok: true; unchanged?: boolean }
  | { ok: false; conflict: true; modifiedBy: string | null; modifiedTime: string }
  | { ok: false; conflict?: false; error: string };

export async function saveDoc(input: SaveInput, editor: string): Promise<SaveResult> {
  const tree = await getDocTree();
  const node = nodeOf(tree, input.id);
  const why = notEditable(node);
  if (why) return { ok: false, error: why };
  const meta = await getFileMeta(node.id);
  if (!input.baseMd5 || meta.md5 !== input.baseMd5) return { ok: false, conflict: true, modifiedBy: meta.modifiedBy, modifiedTime: meta.modifiedTime };
  // Même contenu, mais le fichier a pu être renommé : on relit au besoin avec la date à jour.
  node.modifiedTime = meta.modifiedTime;
  const { text: current, style } = await readDocForEdit(node);
  const text = input.text.replace(/\r\n?/g, "\n");
  let next: string;
  if (input.mode === "full") next = text;
  else {
    const fm = splitFrontmatter(current);
    next = current.slice(0, current.length - fm.body.length) + text;
    if (input.props) next = setProps(next, cleanProps(input.props));
  }
  if (next === current) return { ok: true, unchanged: true };
  await writeDocText(node, next, style, editor);
  return { ok: true };
}

/** Propriétés reçues du navigateur : noms et valeurs contrôlés (texte ou liste de textes, longueurs bornées). */
function cleanProps(raw: unknown): PropValues {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new EditError("Propriétés invalides.");
  const out: PropValues = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
    if (!/^[\p{L}\p{N}_ -]{1,40}$/u.test(k)) throw new EditError(`Nom de propriété invalide : « ${k} ».`);
    if (typeof v === "string") out[k] = v.replace(/[\r\n]+/g, " ").slice(0, 500);
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) out[k] = v.slice(0, 50).map((x) => x.replace(/[\r\n]+/g, " ").slice(0, 200));
    else throw new EditError(`Valeur invalide pour « ${k} ».`);
  }
  return out;
}

/* ── Renommer, déplacer : plan (aperçu) puis application ── */

export type PlanPage = { id: string; title: string; path: string[]; count: number; unresolved: number };
export type Plan = {
  /** Fichiers renommés ou déplacés (le fichier lui-même, puis les voisins dont le numéro d'ordre est décalé). */
  files: { id: string; from: string; to: string; folder: string | null }[];
  /** Pages dont des liens sont réécrits. */
  pages: PlanPage[];
};

type Built = { plan: Plan; changes: FileChange[]; edits: PageEdit[] };

async function build(tree: DocTree, changes: FileChange[]): Promise<Built> {
  const docs = (await readAllDocs(tree)).map(({ node, text }) => ({ node, text, editable: notEditable(node) === null }));
  const after = simulate(tree.all, tree.root.id, changes);
  const edits = planLinkEdits(tree, after, docs);
  const folderTitle = (id: string | undefined) => (id ? (id === tree.root.id ? "Documentation" : (tree.byId.get(id)?.title ?? null)) : null);
  return {
    changes,
    edits,
    plan: {
      files: changes.map((c) => {
        const n = tree.byId.get(c.id)!;
        return { id: c.id, from: n.name, to: c.name ?? n.name, folder: c.parentId && c.parentId !== n.parentId ? folderTitle(c.parentId) : null };
      }),
      pages: edits.map((e) => {
        const n = tree.byId.get(e.id)!;
        return { id: e.id, title: n.title, path: n.path, count: e.count, unresolved: e.unresolved };
      }),
    },
  };
}

function renameChanges(tree: DocTree, id: string, title: string): FileChange[] {
  const node = nodeOf(tree, id);
  if (node.kind === "folder") throw new EditError("Les dossiers se renomment dans Drive.");
  const ext = extOf(node);
  let base = checkTitle(title);
  if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) base = base.slice(0, -ext.length).trim();
  const name = prefixOf(node.name) + base + ext;
  if (name === node.name) throw new EditError("C'est déjà son nom.");
  assertFree(tree, name, node.id);
  return [{ id, name }];
}

function moveChanges(tree: DocTree, id: string, folderId: string, afterId: string | null): FileChange[] {
  const node = nodeOf(tree, id);
  if (node.kind === "folder") throw new EditError("Les dossiers se déplacent dans Drive.");
  const folder = folderId === tree.root.id ? tree.root : tree.byId.get(folderId);
  if (!folder || folder.kind !== "folder") throw new EditError("Dossier introuvable.");
  const siblings = folder.children.filter((c) => c.id !== id).map((c) => ({ id: c.id, name: c.name }));
  const { prefix, renames } = placeInFolder(siblings, afterId);
  const name = prefix + node.name.replace(ORDER_PREFIX, "");
  if (name === node.name && folder.id === node.parentId && !renames.length) throw new EditError("La page est déjà à cette place.");
  return [{ id, name, parentId: folder.id }, ...renames];
}

export type PlanRequest = { action: "rename"; id: string; title: string } | { action: "move"; id: string; folderId: string; afterId: string | null };

const changesFor = (tree: DocTree, r: PlanRequest) => (r.action === "rename" ? renameChanges(tree, r.id, r.title) : moveChanges(tree, r.id, r.folderId, r.afterId));

/** Aperçu : fichiers renommés ou déplacés, pages dont les liens suivent. Rien n'est écrit. */
export async function planChange(r: PlanRequest): Promise<Plan> {
  const tree = await getDocTree();
  return (await build(tree, changesFor(tree, r))).plan;
}

export type ApplyResult = { files: number; pages: number; links: number; failed: string[]; manual: PlanPage[] };

/** Applique : recalcule le plan sur l'état réel du Drive, renomme / déplace, puis réécrit les liens. */
export async function applyChange(r: PlanRequest, editor: string): Promise<ApplyResult> {
  const tree = await freshTree();
  const { plan, changes, edits } = await build(tree, changesFor(tree, r));
  return run(tree, plan, changes, edits, editor);
}

async function run(tree: DocTree, plan: Plan, changes: FileChange[], edits: PageEdit[], editor: string): Promise<ApplyResult> {
  const failed: string[] = [];
  let files = 0;
  for (const c of changes) {
    const n = tree.byId.get(c.id)!;
    try {
      await updateFile(c.id, { name: c.name !== n.name ? c.name : undefined, fromParent: n.parentId ?? undefined, toParent: c.parentId }, editor);
      files++;
    } catch (e) {
      // Le fichier principal d'abord : s'il échoue, on ne touche à rien d'autre.
      if (c === changes[0]) {
        clearDocsCache();
        throw e;
      }
      failed.push(`${n.title} : ${e instanceof Error ? e.message : "erreur Drive"}`);
    }
  }
  let pages = 0;
  let links = 0;
  for (const e of edits) {
    if (!e.count) continue;
    const n = tree.byId.get(e.id)!;
    try {
      const { style } = await readDocForEdit(n);
      await writeDocText(n, e.after, style, editor);
      pages++;
      links += e.count;
    } catch (err) {
      failed.push(`${n.title} : ${err instanceof Error ? err.message : "erreur Drive"}`);
    }
  }
  clearDocsCache();
  return { files, pages, links, failed, manual: plan.pages.filter((p) => p.unresolved > 0) };
}

/* ── Créer une page depuis un modèle ── */

export const TEMPLATES = { procedure: "Modèle - Procédure", reference: "Modèle - Référence" } as const;
export type TemplateKey = keyof typeof TEMPLATES;

export function findTemplate(tree: DocTree, key: TemplateKey): DocNode | null {
  const want = normName(TEMPLATES[key]);
  return tree.all.find((n) => n.kind === "doc" && normName(n.name) === want) ?? null;
}

/** Texte d'une nouvelle page : le modèle, son premier titre `#` remplacé par le nom de la page. */
function fromTemplate(text: string, title: string): string {
  const fm = splitFrontmatter(text);
  const head = text.slice(0, text.length - fm.body.length);
  const body = /^#[ \t]+.*$/m.test(fm.body) ? fm.body.replace(/^#[ \t]+.*$/m, `# ${title}`) : `# ${title}\n\n${fm.body}`;
  return head + body;
}

export async function createPage(
  input: { template: TemplateKey; title: string; folderId: string; afterId: string | null },
  editor: string,
): Promise<{ id: string; result: ApplyResult | null }> {
  const tree = await freshTree();
  const title = checkTitle(input.title);
  const tpl = findTemplate(tree, input.template);
  if (!tpl) throw new EditError(`Modèle introuvable : « ${TEMPLATES[input.template]} » doit être dans le dossier.`);
  const folder = input.folderId === tree.root.id ? tree.root : tree.byId.get(input.folderId);
  if (!folder || folder.kind !== "folder") throw new EditError("Dossier introuvable.");
  const { prefix, renames } = placeInFolder(folder.children.map((c) => ({ id: c.id, name: c.name })), input.afterId);
  const name = `${prefix}${title}.md`;
  assertFree(tree, name, null);
  const text = fromTemplate((await readDocForEdit(tpl)).text, title);
  // Les voisins dont le numéro d'ordre est décalé d'abord (avec leurs liens), puis la nouvelle page.
  let result: ApplyResult | null = null;
  if (renames.length) {
    const { plan, changes, edits } = await build(tree, renames);
    result = await run(tree, plan, changes, edits, editor);
  }
  const meta = await createDocFile(folder.id, name, text, editor);
  clearDocsCache();
  return { id: meta.id, result };
}

/* ── Médias : insérer, téléverser ── */

export const UPLOAD_TYPES: Record<string, { folder: "images" | "videos"; max: number }> = {
  "image/png": { folder: "images", max: 20 * 1024 * 1024 },
  "image/jpeg": { folder: "images", max: 20 * 1024 * 1024 },
  "image/gif": { folder: "images", max: 20 * 1024 * 1024 },
  "image/webp": { folder: "images", max: 20 * 1024 * 1024 },
  "video/mp4": { folder: "videos", max: 2 * 1024 ** 3 },
  "video/quicktime": { folder: "videos", max: 2 * 1024 ** 3 },
  "video/webm": { folder: "videos", max: 2 * 1024 ** 3 },
};

/** Dossier « Images » ou « Vidéos » du dossier de la documentation (le moins profond s'il y en a plusieurs). */
export function mediaFolder(tree: DocTree, which: "images" | "videos"): DocNode | null {
  const names = which === "images" ? ["images", "image"] : ["videos", "video"];
  return tree.all.filter((n) => n.kind === "folder" && names.includes(normName(n.name))).sort((a, b) => a.path.length - b.path.length)[0] ?? null;
}

/** Ouvre une session de téléversement Drive dans Images/ ou Vidéos/ ; le navigateur y envoie le fichier. */
export async function startMediaUpload(
  file: { name: string; type: string; size: number },
  origin: string,
  editor: string,
): Promise<{ url: string; name: string }> {
  const type = UPLOAD_TYPES[file.type];
  if (!type) throw new EditError("Images PNG, JPEG, GIF, WebP ou vidéos MP4, MOV, WebM seulement.");
  if (!(file.size > 0) || file.size > type.max) throw new EditError(`Fichier trop lourd (${type.folder === "images" ? "20 Mo" : "2 Go"} au plus).`);
  const tree = await freshTree();
  const folder = mediaFolder(tree, type.folder);
  if (!folder) throw new EditError(`Dossier « ${type.folder === "images" ? "Images" : "Vidéos"} » introuvable dans la documentation.`);
  const ext = /\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? "";
  const base = checkTitle(file.name.slice(0, file.name.length - ext.length).replace(/[\\/[\]|#^:*?"<>]/g, " "));
  const name = base + ext.toLowerCase();
  assertFree(tree, name, null);
  return { url: await startUpload(folder.id, name, file.type, file.size, origin, editor), name };
}

/* ── Reprise de l'ancien tableau « Cartographie des process » dans les propriétés des pages ── */

const TEXT_ICONS: [string, string][] = [["✅", "à jour"], ["🟡", "incomplète"], ["🔴", "à revoir"], ["⬜", "à écrire"]];
const VIDEO_ICONS: [string, string][] = [["🎥", "faite"], ["📌", "prévue"], ["⬜", "à tourner"], ["—", "pas utile"], ["-", "pas utile"]];
const TEXT_VALUES = new Set(TEXT_ICONS.map(([, v]) => normName(v)));
const fromIcon = (cell: string, table: [string, string][]) => table.find(([i]) => cell.includes(i))?.[1] ?? "";

export type ImportPage = { id: string; title: string; changes: { key: string; from: string; to: string }[] };
export type ImportPlan = { source: { id: string; title: string } | null; pages: ImportPage[]; missing: string[] };

/**
 * Lit les tableaux « Page | Prio | Texte | Vidéo | Reste à faire » de la page « Cartographie des process » et prépare
 * le report dans chaque page : priorité, vidéo et reste à faire seulement s'ils sont vides dans la page ; statut s'il est
 * vide ou hors du vocabulaire (à jour, incomplète, à revoir, à écrire). Rien n'est écrasé : relancer ne change rien.
 */
async function buildImport(tree: DocTree): Promise<{ plan: ImportPlan; texts: Map<string, PropValues> }> {
  const source = tree.all.find((n) => n.kind === "doc" && normName(n.name) === "cartographie des process") ?? null;
  const empty: ImportPlan = { source: null, pages: [], missing: [] };
  if (!source) return { plan: empty, texts: new Map() };
  const text = (await readDocForEdit(source)).text;
  const pages: ImportPage[] = [];
  const missing: string[] = [];
  const wanted = new Map<string, PropValues>();
  for (const line of text.split("\n")) {
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const link = /\[\[([^\]|#]+)/.exec(cells[0] ?? "");
    if (cells.length < 5 || !link) continue;
    const node = tree.all.find((n) => n.kind === "doc" && normName(n.name) === normName(link[1].trim()));
    if (!node || notEditable(node)) {
      missing.push(link[1].trim());
      continue;
    }
    const current = readProps((await readDocForEdit(node)).text);
    const cur = (k: string) => (Array.isArray(current[k]) ? (current[k] as string[]).join(", ") : (current[k] as string) ?? "").trim();
    const reste = cells[4] && !/^[—–-]$/.test(cells[4]) ? cells[4] : "";
    const table: Record<string, string> = {
      priorite: /^P\d$/.test(cells[1]) ? cells[1] : "",
      statut: fromIcon(cells[2], TEXT_ICONS),
      video: fromIcon(cells[3], VIDEO_ICONS),
      reste,
    };
    const changes: ImportPage["changes"] = [];
    for (const [key, to] of Object.entries(table)) {
      const from = cur(key);
      if (!to || from === to) continue;
      if (key === "statut" ? from && TEXT_VALUES.has(normName(from)) : from) continue;
      changes.push({ key, from, to });
    }
    if (changes.length) {
      pages.push({ id: node.id, title: node.title, changes });
      wanted.set(node.id, Object.fromEntries(changes.map((c) => [c.key, c.to])));
    }
  }
  return { plan: { source: { id: source.id, title: source.title }, pages, missing }, texts: wanted };
}

export async function planMapImport(): Promise<ImportPlan> {
  return (await buildImport(await getDocTree())).plan;
}

export async function applyMapImport(editor: string): Promise<{ pages: number; failed: string[] }> {
  const tree = await freshTree();
  const { plan, texts } = await buildImport(tree);
  const failed: string[] = [];
  let pages = 0;
  for (const p of plan.pages) {
    const node = tree.byId.get(p.id)!;
    try {
      const { text, style } = await readDocForEdit(node);
      await writeDocText(node, setProps(text, texts.get(p.id)!), style, editor);
      pages++;
    } catch (e) {
      failed.push(`${p.title} : ${e instanceof Error ? e.message : "erreur Drive"}`);
    }
  }
  return { pages, failed };
}
