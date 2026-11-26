/** Noms des fichiers de la documentation (sans dépendance serveur : partagé par `drive.ts` et `links.ts`). */

export const ORDER_PREFIX = /^\d+\s*[-–.)]?\s+/;
export const MD_EXT = /\.(md|markdown)$/i;

/** Nom affiché d'un fichier : sans extension `.md` ni numéro d'ordre en tête (« 01 - Préparer » → « Préparer »). */
export function displayTitle(name: string, kind: string): string {
  const base = kind === "doc" ? name.replace(MD_EXT, "") : name;
  return base.replace(ORDER_PREFIX, "") || base;
}

/** Comparaison des noms (liens `[[…]]`) : sans accents, casse, extension `.md` ni numéro d'ordre. */
export function normName(s: string): string {
  return s
    .replace(MD_EXT, "")
    .replace(ORDER_PREFIX, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
