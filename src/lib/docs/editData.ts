import type { DocNode, DocTree } from "./drive";

/** Ce que les composants d'édition (navigateur) reçoivent de l'arborescence : fichiers à plat, dossiers et leur contenu. */

export type ClientNode = Omit<DocNode, "children">;

export type FolderOption = {
  id: string;
  /** Chemin affiché : « Documentation › KYC › Process ». */
  label: string;
  depth: number;
  children: { id: string; name: string; title: string }[];
  /** Le dossier utilise des numéros d'ordre (« 01 - »). */
  numbered: boolean;
};

const ORDERED = /^\d+\s*[-–.)]?\s+/;

export const clientNodes = (tree: DocTree): ClientNode[] => [tree.root, ...tree.all].map(({ children: _children, ...n }) => n);

export function folderOptions(tree: DocTree): FolderOption[] {
  const out: FolderOption[] = [];
  const walk = (f: DocNode, label: string, depth: number) => {
    out.push({
      id: f.id,
      label,
      depth,
      children: f.children.map((c) => ({ id: c.id, name: c.name, title: c.title })),
      numbered: f.children.some((c) => ORDERED.test(c.name)),
    });
    for (const c of f.children) if (c.kind === "folder" && !c.name.startsWith(".")) walk(c, `${label} › ${c.title}`, depth + 1);
  };
  walk(tree.root, "Documentation", 0);
  return out;
}

/** Arborescence reconstruite côté navigateur (aperçu de l'éditeur : mêmes règles de liens que la page). */
export function treeFromClient(nodes: ClientNode[], rootId: string): DocTree {
  const full = nodes.map((n) => ({ ...n, children: [] as DocNode[] }));
  const byId = new Map(full.map((n) => [n.id, n]));
  const root = byId.get(rootId)!;
  return { root, byId, all: full.filter((n) => n.id !== rootId), loadedAt: 0 };
}
