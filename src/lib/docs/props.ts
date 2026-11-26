/**
 * Propriétés des pages de la documentation (bloc YAML en tête) : celles du standard, dans l'ordre d'affichage, et
 * comment elles se saisissent dans l'éditeur. Partagé serveur / navigateur. Les valeurs proposées viennent des listes
 * d'options (Administration › Listes d'options) ; « responsable » = les prénoms de l'équipe.
 * Toute autre propriété trouvée dans un fichier s'affiche et se modifie en texte libre.
 */

export type PropInput =
  | { kind: "list"; list: "doc_type" | "doc_status" | "doc_priority" | "doc_video" }
  | { kind: "multi"; list: "task_tool" }
  | { kind: "person" }
  | { kind: "date" }
  | { kind: "text" };

export type PropDef = { key: string; label: string; input: PropInput; hint?: string };

export const DOC_PROPS: PropDef[] = [
  { key: "type", label: "Type", input: { kind: "list", list: "doc_type" } },
  { key: "statut", label: "Statut", input: { kind: "list", list: "doc_status" }, hint: "Où en est le texte : à jour, incomplète, à revoir, à écrire." },
  { key: "priorite", label: "Priorité", input: { kind: "list", list: "doc_priority" }, hint: "Pour la passation : P1 indispensable au run, P2 utile, P3 rare ou secondaire." },
  { key: "video", label: "Vidéo", input: { kind: "list", list: "doc_video" }, hint: "Vide : « faite » si la page affiche une vidéo." },
  { key: "responsable", label: "Responsable", input: { kind: "person" } },
  { key: "revue", label: "Dernière revue", input: { kind: "date" } },
  { key: "outils", label: "Outils", input: { kind: "multi", list: "task_tool" } },
  { key: "reste", label: "Reste à faire", input: { kind: "text" } },
  { key: "source", label: "Source", input: { kind: "text" } },
];

/** Propriétés jamais affichées dans l'en-tête (titre, alias Obsidian). */
export const HIDDEN_PROPS = new Set(["titre", "title", "aliases", "alias"]);

export const propDef = (key: string) => DOC_PROPS.find((d) => d.key === key.toLowerCase()) ?? null;
export const propLabel = (key: string) => propDef(key)?.label ?? key;
export const propRank = (key: string) => {
  const i = DOC_PROPS.findIndex((d) => d.key === key.toLowerCase());
  return i < 0 ? 99 : i;
};

/** Une procédure se relit au moins tous les 6 mois. */
export const REVIEW_DAYS = 183;
export const reviewLate = (v: string) => {
  const d = new Date(v);
  return !Number.isNaN(d.getTime()) && Date.now() - d.getTime() > REVIEW_DAYS * 86_400_000;
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Où en est un texte ou une vidéo, d'après sa valeur (vocabulaire de la cartographie : texte à jour / incomplète /
 * à revoir / à écrire ; vidéo faite / prévue / à tourner / pas utile) : ok, en cours, à reprendre, à faire, sans objet.
 */
export type Tone = "ok" | "mid" | "bad" | "todo" | "na";

export function toneOf(v: string): Tone | null {
  const f = fold(v).trim();
  if (!f) return null;
  if (/pas utile|sans objet|aucune/.test(f)) return "na";
  if (/revoir|obsolete|perime/.test(f)) return "bad";
  if (/a ecrire|a tourner|a faire|a filmer|manque/.test(f)) return "todo";
  if (/incomplet|prevue|en cours|brouillon|draft|partiel/.test(f)) return "mid";
  return "ok";
}

/** Pastille d'un statut ou d'un état de vidéo. */
export const statusClass = (v: string) => `doc-status is-${toneOf(v) ?? "todo"}`;

/** Le pictogramme de la légende de la cartographie. */
export function toneIcon(v: string, video = false): string {
  const t = toneOf(v);
  if (!t) return "";
  if (video) return { ok: "🎥", mid: "📌", bad: "🔴", todo: "⬜", na: "—" }[t];
  return { ok: "✅", mid: "🟡", bad: "🔴", todo: "⬜", na: "—" }[t];
}

export const TONE_ORDER: Tone[] = ["ok", "mid", "bad", "todo", "na"];
