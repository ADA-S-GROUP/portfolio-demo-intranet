import "server-only";
import { isAnnex, isFolderHome, normName, readAllDocs, type DocNode, type DocTree } from "./drive";
import { readProps, type PropValues } from "./frontmatter";
import { docHref, resolveName, resolvePath } from "./links";
import { TONE_ORDER, reviewLate, statusClass, toneIcon, toneOf } from "./props";
import { findLinks } from "./rewrite";

/**
 * Cartographie des process, calculée à chaque affichage à partir des pages elles-mêmes (comme une base Obsidian) :
 * une catégorie = un dossier de premier niveau (hors annexes), une ligne = une page du dossier et de ses sous-dossiers
 * (hors page d'accueil du dossier et modèles), colonnes = ses propriétés (statut, priorité, vidéo, responsable, revue,
 * reste à faire). Vidéo non renseignée : « faite » si la page affiche une vidéo du dossier.
 * Affichée sur `/ressources/documentation/cartographie` et dans toute page qui contient un bloc ```cartographie```.
 */

export type MapRow = { node: DocNode; sub: string[]; props: PropValues; video: string; videoAuto: boolean };
export type MapCategory = { folder: DocNode; rows: MapRow[] };
export type MapFilters = { statut?: string; responsable?: string; priorite?: string; video?: string };

const str = (v: PropValues[string] | undefined) => (Array.isArray(v) ? v.join(", ") : (v ?? "")).trim();

/** La page affiche-t-elle une vidéo (`![[film.mp4]]`, `![](Vidéos/film.mp4)`) ? */
function hasVideo(tree: DocTree, node: DocNode, text: string): boolean {
  return findLinks(text).some((o) => {
    if (o.kind === "wiki" && !o.embed) return false;
    const t = o.kind === "wiki" ? resolveName(tree, o.name.trim(), node) : resolvePath(tree, o.path, node);
    return t?.kind === "video";
  });
}

export async function getProcessMap(tree: DocTree): Promise<MapCategory[]> {
  const texts = new Map((await readAllDocs(tree)).map((d) => [d.node.id, d.text]));
  const out: MapCategory[] = [];
  for (const folder of tree.root.children) {
    if (folder.kind !== "folder" || isAnnex(tree.root, folder)) continue;
    const rows: MapRow[] = [];
    const walk = (f: DocNode) => {
      for (const n of f.children) {
        if (n.kind === "folder") walk(n);
        else if (n.kind === "doc" && !isFolderHome(f, n) && !normName(n.name).startsWith("modele ")) {
          const text = texts.get(n.id) ?? "";
          const props = readProps(text);
          const own = str(props.video);
          const auto = !own && hasVideo(tree, n, text);
          rows.push({ node: n, sub: n.path.slice(1), props, video: own || (auto ? "faite" : ""), videoAuto: auto });
        }
      }
    };
    walk(folder);
    out.push({ folder, rows });
  }
  return out;
}

/** Valeurs présentes d'une colonne (listes du filtre). */
export function mapValues(map: MapCategory[], key: keyof MapFilters): string[] {
  const set = new Set<string>();
  for (const c of map) for (const r of c.rows) {
    const v = key === "video" ? r.video : str(r.props[key]);
    if (v) set.add(v);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "fr"));
}

const NONE = "(non renseigné)";

export function filterMap(map: MapCategory[], f: MapFilters): MapCategory[] {
  const ok = (r: MapRow, key: keyof MapFilters) => {
    const want = f[key];
    if (!want) return true;
    const v = key === "video" ? r.video : str(r.props[key]);
    return want === NONE ? !v : v === want;
  };
  return map.map((c) => ({ ...c, rows: c.rows.filter((r) => ok(r, "statut") && ok(r, "responsable") && ok(r, "priorite") && ok(r, "video")) }));
}

export const MAP_NONE = NONE;

/* ── Rendu HTML (même tableau dans la page dédiée et dans un bloc ```cartographie```) ── */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const badge = (v: string, video = false) =>
  v ? `<span class="${statusClass(v)}">${toneIcon(v, video)} ${esc(v)}</span>` : `<span class="doc-map-empty">—</span>`;
const isDone = (v: string) => toneOf(v) === "ok";
const dateFr = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").reverse().join("/") : v);

/** « 9 à jour, 7 incomplète, … » : les valeurs d'une colonne et leur nombre, de la plus avancée à la moins avancée. */
function counts(values: string[], video: boolean): string {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  const rank = (v: string) => (v === NONE ? 99 : TONE_ORDER.indexOf(toneOf(v) ?? "todo"));
  return [...n.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1])
    .map(([v, k]) => `<strong>${k}</strong> ${v === NONE ? "non renseignées" : `${toneIcon(v, video)} ${esc(v)}`}`)
    .join(", ");
}

export function processMapHtml(tree: DocTree, map: MapCategory[]): string {
  const all = map.flatMap((c) => c.rows);
  if (!all.length) return `<p class="doc-map-empty">Aucune page ne correspond.</p>`;
  const late = all.filter((r) => reviewLate(str(r.props.revue))).length;
  const head =
    `<ul class="doc-map-sum"><li><b>${all.length}</b> page${all.length > 1 ? "s" : ""}` +
    (late ? `, dont <strong>${late}</strong> à relire (revue de plus de 6 mois)` : "") +
    `</li><li><b>Texte</b> : ${counts(all.map((r) => str(r.props.statut) || NONE), false)}.</li>` +
    `<li><b>Vidéo</b> : ${counts(all.map((r) => r.video || NONE), true)}.</li></ul>`;
  const tables = map
    .filter((c) => c.rows.length)
    .map((c) => {
      const d = c.rows.filter((r) => isDone(str(r.props.statut))).length;
      const rows = c.rows
        .map((r) => {
          const revue = str(r.props.revue);
          return (
            `<tr><td><a href="${esc(docHref(r.node, tree.root))}">${esc(r.node.title)}</a>` +
            (r.sub.length ? `<span class="doc-map-sub">${esc(r.sub.map((s) => s.replace(/^\d+\s*[-–.)]?\s+/, "")).join(" › "))}</span>` : "") +
            `</td><td>${esc(str(r.props.priorite)) || "—"}</td><td>${badge(str(r.props.statut))}</td>` +
            `<td>${badge(r.video, true)}${r.videoAuto ? `<span class="doc-map-sub">vidéo dans la page</span>` : ""}</td>` +
            `<td>${esc(str(r.props.responsable).replace(/^\[\[|\]\]$/g, "")) || "—"}</td>` +
            `<td>${revue ? esc(dateFr(revue)) + (reviewLate(revue) ? ` <span class="doc-status is-warn">à relire</span>` : "") : "—"}</td>` +
            `<td class="doc-map-rest">${esc(str(r.props.reste))}</td></tr>`
          );
        })
        .join("");
      return (
        `<h3 class="doc-map-cat"><a href="${esc(docHref(c.folder, tree.root))}">${esc(c.folder.title)}</a>` +
        `<span class="doc-map-count">${d} / ${c.rows.length} à jour</span></h3>` +
        `<div class="doc-table"><table class="doc-map"><thead><tr><th>Page</th><th>Prio</th><th>Texte</th><th>Vidéo</th>` +
        `<th>Responsable</th><th>Dernière revue</th><th>Reste à faire</th></tr></thead><tbody>${rows}</tbody></table></div>`
      );
    })
    .join("");
  return `<div class="doc-map-wrap">${head}${tables}</div>`;
}
