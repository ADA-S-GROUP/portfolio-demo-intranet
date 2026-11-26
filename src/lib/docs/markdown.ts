import { Marked, type Tokens } from "marked";
import YAML from "yaml";

/**
 * Rendu Markdown de la documentation (marked, GFM : titres, listes, tableaux, citations, liens, images).
 * Ajouts à la Obsidian : propriétés en tête (`---` YAML), liens `[[Nom]]` / `[[Nom#Titre|texte]]`, médias
 * `![[capture.png]]`, encadrés `> [!info] Titre` (repliés avec `> [!faq]- Question`).
 * Le HTML écrit dans un fichier n'est jamais interprété (affiché tel quel) : la page ne peut rien exécuter.
 */

/** Ce qu'un lien désigne, fourni par la page (arborescence Drive). */
export type MdTarget =
  | { type: "doc" | "folder" | "other"; href: string; name: string }
  | { type: "image" | "pdf" | "video"; href: string; name: string; src: string };

export type MdContext = {
  /** `[[Nom]]`, `![[capture.png]]`. */
  byName(target: string): MdTarget | null;
  /** `[texte](../Dossier/Fichier.md)`, `![](Images/capture.png)`. */
  byPath(href: string): MdTarget | null;
  /** Bloc généré par le portail (```cartographie```) : son HTML, fourni par la page. */
  block?(lang: string): string | null;
};

/** Blocs de code que le portail remplace par un contenu généré. */
export const GENERATED_BLOCKS = ["cartographie"];

export type Heading = { depth: number; text: string; slug: string };

export type Frontmatter = { data: Record<string, unknown>; body: string; error: string | null };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const stripTags = (html: string) => unesc(html.replace(/<[^>]*>/g, "")).trim();

export function slugify(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

/** Propriétés en tête de fichier, entre deux lignes `---`. */
export function splitFrontmatter(src: string): Frontmatter {
  const m = /^---[ \t]*\n((?:[\s\S]*?\n)?)---[ \t]*(?:\n|$)/.exec(src);
  if (!m) return { data: {}, body: src, error: null };
  const body = src.slice(m[0].length);
  try {
    const data = YAML.parse(m[1]) as unknown;
    return { data: data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {}, body, error: null };
  } catch {
    return { data: {}, body, error: "Propriétés illisibles : vérifiez le bloc entre les deux lignes ---." };
  }
}

const isExternal = (href: string) => /^(https?:|mailto:|tel:)/i.test(href);
const hasScheme = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href);

const CALLOUTS: Record<string, { cls: string; label: string }> = {
  note: { cls: "note", label: "Note" },
  info: { cls: "note", label: "Info" },
  abstract: { cls: "note", label: "Résumé" },
  summary: { cls: "note", label: "Résumé" },
  tip: { cls: "tip", label: "Astuce" },
  astuce: { cls: "tip", label: "Astuce" },
  success: { cls: "tip", label: "À retenir" },
  example: { cls: "note", label: "Exemple" },
  exemple: { cls: "note", label: "Exemple" },
  question: { cls: "question", label: "Question" },
  faq: { cls: "question", label: "Question" },
  warning: { cls: "warning", label: "Attention" },
  attention: { cls: "warning", label: "Attention" },
  caution: { cls: "warning", label: "Attention" },
  important: { cls: "warning", label: "Important" },
  danger: { cls: "danger", label: "Danger" },
  error: { cls: "danger", label: "Erreur" },
  bug: { cls: "danger", label: "Bug" },
};

function mediaHtml(t: MdTarget, alt: string, width?: number): string {
  if (t.type === "image") {
    const w = width ? ` width="${width}"` : "";
    return `<a class="doc-img" href="${esc(t.src)}" target="_blank" rel="noopener"><img src="${esc(t.src)}" alt="${esc(alt || t.name)}" loading="lazy"${w} /></a>`;
  }
  if (t.type === "video") {
    return `<span class="doc-video"><iframe src="${esc(t.src)}" title="${esc(t.name)}" allow="autoplay; fullscreen" allowfullscreen loading="lazy"></iframe><a class="doc-media-cap" href="${esc(t.href)}">${esc(alt || t.name)}</a></span>`;
  }
  return `<a href="${esc(t.href)}">${esc(alt || t.name)}</a>`;
}

const broken = (text: string, target: string) =>
  `<span class="doc-broken" title="${esc(`Introuvable dans le dossier : ${target}`)}">${text}</span>`;

/** Rend le corps Markdown (sans les propriétés) ; renvoie le HTML, les titres (sommaire) et le premier titre de niveau 1. */
export function renderMarkdown(body: string, ctx: MdContext): { html: string; headings: Heading[]; title: string | null } {
  const headings: Heading[] = [];
  const used = new Map<string, number>();
  const uniqueSlug = (text: string) => {
    const base = slugify(text);
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return n ? `${base}-${n + 1}` : base;
  };
  const anchor = (h: string) => `#${slugify(h)}`;

  const md = new Marked({ gfm: true, breaks: false });
  md.use({
    extensions: [
      {
        name: "wikilink",
        level: "inline",
        start(src: string) {
          const i = src.indexOf("[[");
          if (i < 0) return undefined;
          return i > 0 && src[i - 1] === "!" ? i - 1 : i;
        },
        tokenizer(src: string) {
          const m = /^(!?)\[\[([^[\]\n]+?)\]\]/.exec(src);
          if (!m) return undefined;
          return { type: "wikilink", raw: m[0], embed: m[1] === "!", target: m[2] };
        },
        renderer(token: Tokens.Generic) {
          const [ref, alias] = String(token.target).split("|");
          const [name, heading] = ref.split("#");
          if (token.embed) {
            const t = ctx.byName(name.trim());
            const width = alias && /^\d+$/.test(alias.trim()) ? Number(alias.trim()) : undefined;
            if (!t) return broken(esc(ref), ref);
            if (t.type === "image" || t.type === "video") return mediaHtml(t, width ? "" : (alias ?? "").trim(), width);
            return `<a href="${esc(t.href)}">${esc((alias ?? t.name).trim())}</a>`;
          }
          const label = esc((alias ?? (heading && !name.trim() ? heading : name)).trim());
          if (!name.trim()) return `<a href="${esc(anchor(heading ?? ""))}">${label}</a>`;
          const t = ctx.byName(name.trim());
          if (!t) return broken(label, name.trim());
          return `<a href="${esc(t.href + (heading ? anchor(heading) : ""))}">${label}</a>`;
        },
      },
    ],
    renderer: {
      // Le HTML brut n'est jamais interprété : affiché comme du texte (seul <br> passe).
      html({ text }) {
        return /^<br\s*\/?>$/i.test(text.trim()) ? "<br />" : esc(text);
      },
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const text = stripTags(inner);
        const slug = uniqueSlug(text);
        headings.push({ depth, text, slug });
        return `<h${depth} id="${slug}">${inner}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const t = title ? ` title="${esc(title)}"` : "";
        if (href.startsWith("#")) return `<a href="${esc(anchor(unesc(href.slice(1))))}"${t}>${text}</a>`;
        if (isExternal(href)) return `<a href="${esc(href)}"${t} target="_blank" rel="noopener noreferrer">${text}</a>`;
        if (hasScheme(href)) return text;
        const [path, hash] = href.split("#");
        const target = ctx.byPath(path);
        if (!target) return broken(text, path);
        return `<a href="${esc(target.href + (hash ? anchor(hash) : ""))}"${t}>${text}</a>`;
      },
      image({ href, text }) {
        if (/^https:/i.test(href)) return `<img src="${esc(href)}" alt="${esc(text)}" loading="lazy" />`;
        if (hasScheme(href)) return esc(text);
        const target = ctx.byPath(href.split("#")[0]);
        if (!target) return broken(esc(text || href), href);
        return mediaHtml(target, text);
      },
      code({ lang }) {
        const l = (lang ?? "").trim().toLowerCase();
        if (!GENERATED_BLOCKS.includes(l)) return false;
        return (
          ctx.block?.(l) ??
          `<div class="doc-callout is-note"><div class="doc-callout-title">Cartographie des process</div><div class="doc-callout-body"><p>Tableau généré à l'affichage de la page, à partir des propriétés de chaque page.</p></div></div>\n`
        );
      },
      checkbox({ checked }) {
        return `<span class="doc-check${checked ? " is-done" : ""}" aria-hidden="true"></span>`;
      },
      blockquote({ tokens }) {
        const inner = this.parser.parse(tokens);
        const m = /^<p>\[!([a-z-]+)\]([+-]?)[ \t]*([\s\S]*?)(\n|<\/p>\n?)/i.exec(inner);
        if (!m) return `<blockquote>\n${inner}</blockquote>\n`;
        const kind = CALLOUTS[m[1].toLowerCase()] ?? { cls: "note", label: m[1] };
        const title = m[3].trim() || esc(kind.label);
        const rest = (m[4] === "\n" ? "<p>" : "") + inner.slice(m[0].length);
        const content = rest.trim() ? `<div class="doc-callout-body">${rest}</div>` : "";
        if (m[2]) {
          return `<details class="doc-callout is-${kind.cls}"${m[2] === "+" ? " open" : ""}><summary class="doc-callout-title">${title}</summary>${content}</details>\n`;
        }
        return `<div class="doc-callout is-${kind.cls}"><div class="doc-callout-title">${title}</div>${content}</div>\n`;
      },
    },
  });

  // Le premier titre de niveau 1 devient le titre de la page (pas répété dans le corps).
  const tokens = md.lexer(body);
  let title: string | null = null;
  const firstIdx = tokens.findIndex((t) => t.type !== "space");
  const first = tokens[firstIdx];
  if (first?.type === "heading" && (first as Tokens.Heading).depth === 1) {
    title = stripTags(md.parseInline((first as Tokens.Heading).text) as string);
    tokens.splice(firstIdx, 1);
  }
  // Tableaux : défilement horizontal sur téléphone (le HTML des fichiers étant échappé, ces balises viennent de marked).
  const html = md.parser(tokens).replace(/<table>/g, '<div class="doc-table"><table>').replace(/<\/table>/g, "</table></div>");
  return { html, headings, title };
}

/** Valeur d'une propriété en ligne (liens `[[…]]` compris), pour l'en-tête de la page. */
export function renderInline(text: string, ctx: MdContext): string {
  return renderMarkdown(text, ctx).html.replace(/^<p>([\s\S]*)<\/p>\n?$/, "$1");
}
