import "server-only";
import { fakeDrive } from "@/demo/fakeDrive";
import { DRIVE_ROOT_ID } from "@/demo/seed/docs";

/**
 * Documentation : lecture du dossier Google Drive « process documentation » (drive partagé Général).
 * Le portail lit et écrit (édition : `src/lib/docs/edit.ts`) avec le compte Google relié par OAuth (GOOGLE_CLIENT_ID /
 * _SECRET / _REFRESH_TOKEN, jeton d'actualisation de contact@demo.example, portée `drive` pour écrire). Tout ce qui est
 * servi ou modifié doit appartenir à l'arborescence du dossier racine : le compte voit bien plus que ce dossier, on ne
 * touche jamais un id qui n'y est pas.
 * Arborescence gardée en mémoire `TREE_TTL_MS` (bouton « Rafraîchir » pour la relire), contenus par date de modification.
 */

import { MD_EXT, displayTitle, normName } from "./names";

export { displayTitle, normName };

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
const GOOGLE_DOC = "application/vnd.google-apps.document";
const TREE_TTL_MS = 5 * 60_000;
const DEMO_NO_CACHE = true;
const MAX_NODES = 3000;
const MAX_DEPTH = 10;
const MAX_TEXT_BYTES = 2_000_000;

/** Dossier racine de la documentation (id du dossier Drive « process documentation »). */
export const GOOGLE_DOC_MIME = GOOGLE_DOC;

// Démo : faux Drive servi par la base du visiteur (src/demo/fakeDrive.ts).
export const DOCS_ROOT_ID = DRIVE_ROOT_ID;

export const docsConfigured = () => true;

export type DocKind = "folder" | "doc" | "image" | "video" | "pdf" | "other";

export type DocNode = {
  id: string;
  /** Nom du fichier dans Drive. */
  name: string;
  /** Nom affiché : sans `.md` ni numéro d'ordre (« 01 - »). */
  title: string;
  kind: DocKind;
  mimeType: string;
  createdTime: string;
  modifiedTime: string;
  modifiedBy: string | null;
  size: number | null;
  /** Empreinte du contenu (fichiers ordinaires) : sert à détecter un fichier changé pendant qu'on le modifiait. */
  md5: string | null;
  webViewLink: string | null;
  parentId: string | null;
  /** Noms des dossiers depuis la racine (exclue). */
  path: string[];
  children: DocNode[];
};

export type DocTree = { root: DocNode; byId: Map<string, DocNode>; all: DocNode[]; loadedAt: number };

export class DriveError extends Error {}

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  createdTime?: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  lastModifyingUser?: { displayName?: string; emailAddress?: string };
  md5Checksum?: string;
  appProperties?: Record<string, string>;
  parents?: string[];
};

const FIELDS =
  "id,name,mimeType,createdTime,modifiedTime,size,webViewLink,md5Checksum,appProperties,parents,lastModifyingUser(displayName,emailAddress)";

/**
 * Le portail écrit avec le compte relié : Drive affiche donc toujours ce compte comme auteur. La personne connectée est
 * notée dans les `appProperties` du fichier (`portalEditor`, `portalEditedAt`) et affichée quand la dernière
 * modification est bien la sienne (même minute ou presque).
 */
function modifiedByOf(f: DriveFile): string | null {
  const by = f.appProperties?.portalEditor;
  const at = f.appProperties?.portalEditedAt;
  if (by && at && f.modifiedTime && Math.abs(Date.parse(f.modifiedTime) - Date.parse(at)) < 120_000) return by;
  return f.lastModifyingUser?.displayName || f.lastModifyingUser?.emailAddress || null;
}

async function drive(
  path: string,
  params: Record<string, string> = {},
  init: { method?: string; body?: string; headers?: Record<string, string>; upload?: boolean } = {},
): Promise<Response> {
  const res = await fakeDrive(path, params, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new DriveError(`Drive : ${body?.error?.message ?? `erreur ${res.status}`}`);
  }
  return res;
}

/* ── Noms : `names.ts` ── */

function kindOf(f: DriveFile): DocKind {
  if (f.mimeType === FOLDER) return "folder";
  if (MD_EXT.test(f.name) || f.mimeType === "text/markdown" || f.mimeType === GOOGLE_DOC) return "doc";
  if (f.mimeType.startsWith("image/")) return "image";
  if (f.mimeType.startsWith("video/")) return "video";
  if (f.mimeType === "application/pdf") return "pdf";
  return "other";
}

const HOME = new Set(["accueil", "readme", "index"]);

/**
 * Page d'accueil d'un dossier (« fichier mère ») : `Accueil` / `README` / `index`, ou du même nom que le dossier
 * (`Acquisition/Acquisition.md`, numéros d'ordre ignorés). Affichée à l'ouverture du dossier, en tête et en gras dans le sommaire.
 */
export const isFolderHome = (folder: Pick<DocNode, "name">, n: Pick<DocNode, "kind" | "name">) =>
  n.kind === "doc" && (HOME.has(normName(n.name)) || normName(n.name) === normName(folder.name));

/** Dossiers de rangement (pas des process) : médias, modèles, archives. */
const ANNEX_FOLDERS = new Set(["images", "image", "videos", "video", "medias", "modeles", "modele", "templates", "archives", "archive", "attachments", "assets"]);

/**
 * Annexe = ce qui est à la racine sans être une catégorie de process : les fichiers posés à la racine (cartographie,
 * notes de migration, CLAUDE.md…) et les dossiers de rangement. Rangés à part dans le sommaire, hors cartographie.
 */
export const isAnnex = (root: Pick<DocNode, "id" | "name">, n: DocNode) =>
  n.parentId === root.id && !isFolderHome(root, n) && (n.kind !== "folder" || ANNEX_FOLDERS.has(normName(n.name)));

/** Ordre d'un dossier : sa page d'accueil, puis tout par ordre alphabétique, dossiers et fichiers mêlés (les numéros « 01 - » trient). */
function sortChildren(folder: DocNode) {
  const key = (n: DocNode) => (n.kind === "doc" ? n.name.replace(MD_EXT, "") : n.name);
  return (a: DocNode, b: DocNode) => {
    const ha = isFolderHome(folder, a) ? 0 : 1;
    const hb = isFolderHome(folder, b) ? 0 : 1;
    if (ha !== hb) return ha - hb;
    return key(a).localeCompare(key(b), "fr", { numeric: true, sensitivity: "base" });
  };
}

/* ── Arborescence ── */

async function listChildren(folderId: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const res = await drive("files", {
      q: `'${folderId}' in parents and trashed = false`,
      fields: `nextPageToken,files(${FIELDS})`,
      pageSize: "1000",
      includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    const body = (await res.json()) as { files?: DriveFile[]; nextPageToken?: string };
    out.push(...(body.files ?? []));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return out;
}

function toNode(f: DriveFile, parent: DocNode | null): DocNode {
  const kind = kindOf(f);
  return {
    id: f.id,
    name: f.name,
    title: displayTitle(f.name, kind),
    kind,
    mimeType: f.mimeType,
    createdTime: f.createdTime ?? "",
    modifiedTime: f.modifiedTime ?? "",
    modifiedBy: modifiedByOf(f),
    size: f.size ? Number(f.size) : null,
    md5: f.md5Checksum ?? null,
    webViewLink: f.webViewLink ?? null,
    parentId: parent?.id ?? null,
    path: parent ? (parent.parentId === null ? [] : [...parent.path, parent.name]) : [],
    children: [],
  };
}

async function loadTree(): Promise<DocTree> {
  const rootFile = (await (await drive(`files/${DOCS_ROOT_ID}`, { fields: FIELDS })).json()) as DriveFile;
  if (rootFile.mimeType !== FOLDER) throw new DriveError("L'id configuré n'est pas un dossier Drive.");
  const root = toNode(rootFile, null);
  const byId = new Map<string, DocNode>([[root.id, root]]);
  let level = [root];
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth++) {
    const lists = await Promise.all(level.map((n) => listChildren(n.id)));
    const next: DocNode[] = [];
    lists.forEach((files, i) => {
      const parent = level[i];
      for (const f of files) {
        if (f.name.startsWith(".") || byId.has(f.id) || byId.size >= MAX_NODES) continue; // .obsidian, doublons
        const node = toNode(f, parent);
        parent.children.push(node);
        byId.set(node.id, node);
        if (node.kind === "folder") next.push(node);
      }
      parent.children.sort(sortChildren(parent));
    });
    level = next;
  }
  return { root, byId, all: [...byId.values()].filter((n) => n !== root), loadedAt: Date.now() };
}

let treeCache: { at: number; promise: Promise<DocTree> } | null = null;
let lastGood: DocTree | null = null;

/** Arborescence du dossier, gardée `TREE_TTL_MS`. Si Drive ne répond pas, la dernière lecture réussie sert encore. */
export async function getDocTree(): Promise<DocTree> {
  // Démo : chaque visiteur a son propre Drive (bac à sable) : pas d'arborescence commune en mémoire.
  if (DEMO_NO_CACHE) return loadTree();
  if (!treeCache || Date.now() - treeCache.at > TREE_TTL_MS) {
    const promise = loadTree().then((t) => (lastGood = t));
    treeCache = { at: Date.now(), promise };
    promise.catch(() => {
      if (treeCache?.promise === promise) treeCache = null;
    });
  }
  try {
    return await treeCache.promise;
  } catch (e) {
    if (lastGood) return lastGood;
    throw e;
  }
}

/** « Rafraîchir » : la prochaine lecture repart de Drive. */
export function clearDocsCache() {
  treeCache = null;
}

/* ── Contenus ── */

/** Écriture d'origine d'un fichier (marque BOM, fins de ligne Windows), rétablie à l'enregistrement. */
export type TextStyle = { bom: boolean; crlf: boolean };

const texts = new Map<string, { modifiedTime: string; text: string; style: TextStyle }>();

async function readEntry(node: DocNode) {
  const hit = texts.get(node.id);
  if (hit && hit.modifiedTime === node.modifiedTime) return hit;
  if (node.size && node.size > MAX_TEXT_BYTES) throw new DriveError("Fichier trop lourd pour être affiché (2 Mo au plus).");
  const res =
    node.mimeType === GOOGLE_DOC
      ? await drive(`files/${node.id}/export`, { mimeType: "text/markdown" })
      : await drive(`files/${node.id}`, { alt: "media" });
  const raw = await res.text();
  const style: TextStyle = { bom: raw.startsWith("\uFEFF"), crlf: /\r\n/.test(raw) };
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (texts.size > 1000) texts.clear();
  const entry = { modifiedTime: node.modifiedTime, text, style };
  texts.set(node.id, entry);
  return entry;
}

/** Texte Markdown d'un fichier (Google Doc : export Markdown de Drive), fins de ligne `\n`. Gardé tant que le fichier n'a pas changé. */
export async function readDocText(node: DocNode): Promise<string> {
  return (await readEntry(node)).text;
}

/** Texte et écriture d'origine, pour le réécrire à l'identique hors des changements. */
export async function readDocForEdit(node: DocNode): Promise<{ text: string; style: TextStyle }> {
  const { text, style } = await readEntry(node);
  return { text, style };
}

/** Tous les textes (recherche, pages qui renvoient ici), 6 lectures à la fois ; un fichier illisible est ignoré. */
export async function readAllDocs(tree: DocTree): Promise<{ node: DocNode; text: string }[]> {
  const docs = tree.all.filter((n) => n.kind === "doc");
  const out: { node: DocNode; text: string }[] = [];
  for (let i = 0; i < docs.length; i += 6) {
    const batch = await Promise.all(docs.slice(i, i + 6).map((node) => readDocText(node).then((text) => ({ node, text }), () => null)));
    for (const b of batch) if (b) out.push(b);
  }
  return out;
}

/** Contenu brut d'un fichier (images, PDF), relayé tel quel par la route `/api/documentation/fichiers/[id]`. */
export async function fetchDocMedia(node: DocNode): Promise<Response> {
  return drive(`files/${node.id}`, { alt: "media" });
}

/* ── Écriture (édition depuis le portail : `edit.ts`) ── */

export type FileMeta = { id: string; name: string; modifiedTime: string; md5: string | null; modifiedBy: string | null; parents: string[] };

const metaOf = (f: DriveFile): FileMeta => ({
  id: f.id,
  name: f.name,
  modifiedTime: f.modifiedTime ?? "",
  md5: f.md5Checksum ?? null,
  modifiedBy: modifiedByOf(f),
  parents: f.parents ?? [],
});

/** État actuel d'un fichier dans Drive (sans passer par l'arborescence en mémoire). */
export async function getFileMeta(id: string): Promise<FileMeta> {
  return metaOf((await (await drive(`files/${id}`, { fields: FIELDS })).json()) as DriveFile);
}

const portalProps = (editor: string) => ({ portalEditor: editor, portalEditedAt: new Date().toISOString() });

function multipart(meta: object, text: string, mime: string) {
  const boundary = `cp-${crypto.randomUUID()}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n${text}\r\n--${boundary}--`;
  return { body, headers: { "Content-Type": `multipart/related; boundary=${boundary}` } };
}

const encodeText = (text: string, style: TextStyle) => (style.bom ? "\uFEFF" : "") + (style.crlf ? text.replace(/\n/g, "\r\n") : text);

/** Remplace le contenu d'un fichier Markdown ; met à jour l'arborescence et le texte en mémoire (affichage immédiat). */
export async function writeDocText(node: DocNode, text: string, style: TextStyle, editor: string): Promise<FileMeta> {
  const { body, headers } = multipart({ appProperties: portalProps(editor) }, encodeText(text, style), "text/markdown; charset=UTF-8");
  const f = (await (await drive(`files/${node.id}`, { uploadType: "multipart", fields: FIELDS }, { method: "PATCH", body, headers, upload: true })).json()) as DriveFile;
  // Le fichier est le même objet dans l'arborescence en mémoire : la page suivante affiche déjà la nouvelle version.
  node.modifiedTime = f.modifiedTime ?? node.modifiedTime;
  node.modifiedBy = modifiedByOf(f);
  node.md5 = f.md5Checksum ?? null;
  node.size = f.size ? Number(f.size) : node.size;
  texts.set(node.id, { modifiedTime: node.modifiedTime, text, style });
  return metaOf(f);
}

/** Renomme et / ou déplace un fichier (dossier parent). L'arborescence est relue ensuite (`clearDocsCache`). */
export async function updateFile(id: string, change: { name?: string; fromParent?: string; toParent?: string }, editor: string): Promise<FileMeta> {
  const params: Record<string, string> = { fields: FIELDS };
  if (change.toParent && change.fromParent && change.toParent !== change.fromParent) {
    params.addParents = change.toParent;
    params.removeParents = change.fromParent;
  }
  const meta: Record<string, unknown> = { appProperties: portalProps(editor) };
  if (change.name) meta.name = change.name;
  const res = await drive(`files/${id}`, params, { method: "PATCH", body: JSON.stringify(meta), headers: { "Content-Type": "application/json; charset=UTF-8" } });
  return metaOf((await res.json()) as DriveFile);
}

/** Crée un fichier Markdown dans un dossier. */
export async function createDocFile(folderId: string, name: string, text: string, editor: string): Promise<FileMeta> {
  const { body, headers } = multipart(
    { name, parents: [folderId], mimeType: "text/markdown", appProperties: portalProps(editor) },
    text,
    "text/markdown; charset=UTF-8",
  );
  const res = await drive("files", { uploadType: "multipart", fields: FIELDS }, { method: "POST", body, headers, upload: true });
  return metaOf((await res.json()) as DriveFile);
}

/**
 * Téléversement d'un média : le serveur ouvre une session de téléversement Drive (nom et dossier fixés ici), le navigateur
 * y envoie le fichier directement (pas de limite de taille des Server Actions ; `Origin` = CORS de Google pour cette session).
 */
export async function startUpload(folderId: string, name: string, mimeType: string, size: number, origin: string, editor: string): Promise<string> {
  const res = await drive(
    "files",
    { uploadType: "resumable", fields: FIELDS },
    {
      method: "POST",
      upload: true,
      body: JSON.stringify({ name, parents: [folderId], mimeType, appProperties: portalProps(editor) }),
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(size),
        Origin: origin,
      },
    },
  );
  const url = res.headers.get("location");
  if (!url) throw new DriveError("Drive n'a pas ouvert de session de téléversement.");
  return url;
}
