import YAML from "yaml";
import { splitFrontmatter } from "./markdown";
import { DOC_PROPS, HIDDEN_PROPS, propRank } from "./props";

/**
 * Propriétés en tête modifiables dans le formulaire de l'éditeur (toutes : celles du standard `DOC_PROPS` et toute
 * autre trouvée dans le fichier). Écriture chirurgicale : seule la propriété changée est réécrite (ses lignes, liste
 * comprise), ajoutée avant le `---` de fin, ou retirée si on la vide ; le reste du bloc reste tel quel, commentaires et
 * ordre compris. Le résultat est relu par la librairie `yaml` : s'il ne redonne pas les valeurs voulues, rien n'est écrit.
 */

export type PropValue = string | string[];
export type PropValues = Record<string, PropValue>;

/** Valeur d'une propriété en texte : listes jointes ; `[[Nom]]` non guillemeté (lu comme liste de liste) redevient un lien. */
export function propText(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return depth > 0 && v.length === 1 && typeof v[0] === "string" ? `[[${v[0]}]]` : v.map((x) => propText(x, depth + 1)).join(", ");
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Valeur lue pour le formulaire : une liste reste une liste (sauf `[[Nom]]` non guillemeté). */
function toValue(v: unknown): PropValue {
  if (Array.isArray(v) && !(v.length === 1 && Array.isArray(v[0]))) return v.map((x) => propText(x, 1)).filter(Boolean);
  return propText(v);
}

const same = (a: PropValue, b: PropValue) => JSON.stringify(a) === JSON.stringify(b);
const empty = (v: PropValue) => (Array.isArray(v) ? v.length === 0 : !v.trim());
const clean = (v: PropValue): PropValue => (Array.isArray(v) ? v.map((x) => x.trim()).filter(Boolean) : v.trim());

/** Les propriétés d'un texte : celles du standard (vides si absentes), puis les autres du fichier, dans l'ordre d'affichage. */
export function readProps(text: string): PropValues {
  const { data } = splitFrontmatter(text);
  const out: PropValues = {};
  for (const d of DOC_PROPS) {
    const k = Object.keys(data).find((x) => x.toLowerCase() === d.key);
    out[d.key] = k ? toValue(data[k]) : d.input.kind === "multi" ? [] : "";
  }
  const extra = Object.keys(data).filter((k) => !HIDDEN_PROPS.has(k.toLowerCase()) && !(k.toLowerCase() in out));
  for (const k of extra.sort((a, b) => propRank(a) - propRank(b))) out[k] = toValue(data[k]);
  return out;
}

/** Écriture YAML d'une valeur simple : telle quelle si YAML la relit à l'identique, sinon entre guillemets doubles. */
function scalar(v: string): string {
  const plain = !/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(v) && !/(:\s|\s#|:$|\s$)/.test(v) && !v.includes("\n");
  if (plain) {
    try {
      if (YAML.parse(`k: ${v}`)?.k === v) return v;
    } catch {}
  }
  return JSON.stringify(v);
}

const linesFor = (key: string, v: PropValue) => (Array.isArray(v) ? [`${key}:`, ...v.map((x) => `  - ${scalar(x)}`)] : [`${key}: ${scalar(v)}`]);

/** Les lignes d'une propriété dans le bloc : sa ligne, plus les suivantes indentées ou en `- ` (liste, texte sur plusieurs lignes). */
function findKey(lines: string[], key: string): { start: number; end: number; name: string } | null {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = lines.findIndex((l) => new RegExp(`^["']?${esc}["']?[ \\t]*:`, "i").test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && (/^[ \t]/.test(lines[end]) || /^-[ \t]/.test(lines[end]) || (lines[end] === "" && /^[ \t-]/.test(lines[end + 1] ?? "")))) end++;
  return { start, end, name: lines[start].slice(0, lines[start].indexOf(":")).replace(/["']/g, "") };
}

/** Applique les propriétés changées à un texte complet ; renvoie le texte tel quel si rien ne change. */
export function setProps(text: string, wanted: PropValues): string {
  const current = readProps(text);
  const changed = Object.keys(wanted).filter((k) => !same(clean(wanted[k]), current[k] ?? (Array.isArray(wanted[k]) ? [] : "")));
  if (!changed.length) return text;
  for (const k of changed) if (!/^[\p{L}\p{N}_ -]{1,40}$/u.test(k)) throw new Error(`Nom de propriété invalide : « ${k} ».`);
  const fm = splitFrontmatter(text);
  if (fm.error) throw new Error(fm.error);
  const hasBlock = text.length !== fm.body.length;
  const head = hasBlock ? text.slice(0, text.length - fm.body.length) : "---\n---\n";
  const m = /^(---[ \t]*\n)([\s\S]*?)(---[ \t]*(?:\n|$))$/.exec(head);
  if (!m) throw new Error("Propriétés illisibles.");
  const lines = m[2] === "" ? [] : m[2].replace(/\n$/, "").split("\n");
  for (const k of changed) {
    const v = clean(wanted[k]);
    const at = findKey(lines, k);
    if (at) lines.splice(at.start, at.end - at.start, ...(empty(v) ? [] : linesFor(at.name, v)));
    else if (!empty(v)) lines.push(...linesFor(k, v));
  }
  if (!hasBlock && !lines.length) return text;
  const next = m[1] + (lines.length ? lines.join("\n") + "\n" : "") + m[3] + fm.body;
  const check = readProps(next);
  for (const k of changed) {
    const v = clean(wanted[k]);
    if (!same(check[k] ?? (Array.isArray(v) ? [] : ""), v)) throw new Error(`La propriété « ${k} » n'a pas pu être écrite proprement.`);
  }
  return next;
}
