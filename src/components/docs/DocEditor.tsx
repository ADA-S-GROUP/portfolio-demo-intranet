"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { EditorView, basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { saveDocAction } from "@/app/(app)/ressources/documentation/actions";
import { docContext } from "@/lib/docs/links";
import { renderMarkdown, splitFrontmatter } from "@/lib/docs/markdown";
import { treeFromClient, type ClientNode } from "@/lib/docs/editData";
import type { PropValues } from "@/lib/docs/frontmatter";
import type { OptionItem, OptionListKey } from "@/lib/optionLists";
import { DocPropsForm } from "./DocPropsForm";
import { MediaPicker } from "./MediaPicker";

/**
 * Éditeur d'une page de la documentation : le texte Markdown tel qu'il est dans le fichier (CodeMirror 6, coloration
 * Markdown, complétion des `[[liens]]` et `![[médias]]`), l'aperçu rendu exactement comme la page (même moteur), les
 * propriétés de la page (toutes) dans un formulaire à listes déroulantes. Pas d'éditeur visuel : il réécrirait tout le fichier
 * à sa façon, alors qu'ici seul ce que vous tapez change.
 */

type Props = {
  id: string;
  title: string;
  backHref: string;
  baseMd5: string | null;
  mode: "body" | "full";
  text: string;
  props: PropValues | null;
  lists: Partial<Record<OptionListKey, OptionItem[]>>;
  team: string[];
  isAdmin: boolean;
  nodes: ClientNode[];
  rootId: string;
};

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "error"; message: string }
  | { kind: "conflict"; modifiedBy: string | null; modifiedTime: string };

/** Une propriété en liste dans le fichier, saisie en texte (« a, b ») : redécoupée à l'enregistrement. */
function toSave(props: PropValues, initial: PropValues): PropValues {
  const out: PropValues = {};
  for (const [k, v] of Object.entries(props)) out[k] = Array.isArray(initial[k]) && typeof v === "string" ? v.split(/,\s*/).filter(Boolean) : v;
  return out;
}

const dtFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const HTML_TAG = /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/gi;
const htmlTags = (s: string) => (s.match(HTML_TAG) ?? []).filter((t) => !/^<br\s*\/?>$/i.test(t)).length;

/* ── Barre d'outils : insertions au curseur ── */

function wrap(view: EditorView, before: string, after = before, placeholder = "texte") {
  const { from, to } = view.state.selection.main;
  const sel = view.state.sliceDoc(from, to) || placeholder;
  view.dispatch({
    changes: { from, to, insert: before + sel + after },
    selection: { anchor: from + before.length, head: from + before.length + sel.length },
  });
  view.focus();
}

function linePrefix(view: EditorView, prefix: string) {
  const { from, to } = view.state.selection.main;
  const changes = [];
  for (let pos = from; pos <= to; ) {
    const line = view.state.doc.lineAt(pos);
    changes.push({ from: line.from, insert: prefix });
    pos = line.to + 1;
  }
  view.dispatch({ changes });
  view.focus();
}

function insertAt(view: EditorView, text: string) {
  view.dispatch(view.state.replaceSelection(text));
  view.focus();
}

export function DocEditor(p: Props) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [text, setText] = useState(p.text);
  const [preview, setPreview] = useState(p.text);
  const [props, setProps] = useState<PropValues | null>(p.props);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [tab, setTab] = useState<"text" | "preview">("text");
  const [picker, setPicker] = useState(false);
  const [nodes, setNodes] = useState(p.nodes);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const dirty = text !== p.text || JSON.stringify(props) !== JSON.stringify(p.props);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const saveRef = useRef<() => void>(() => {});

  /* CodeMirror : créé une fois ; le texte remonte dans l'état React. */
  useEffect(() => {
    if (!host.current) return;
    const complete = (ctx: CompletionContext): CompletionResult | null => {
      const m = ctx.matchBefore(/!?\[\[[^\]\n|#]*$/);
      if (!m) return null;
      const embed = m.text.startsWith("!");
      const start = m.from + (embed ? 3 : 2);
      const closed = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2) === "]]";
      const options = nodesRef.current
        .filter((n) => n.id !== p.rootId && (embed ? n.kind === "image" || n.kind === "video" || n.kind === "pdf" : n.kind !== "folder"))
        .map((n) => {
          const label = n.kind === "doc" ? n.title : n.name;
          return {
            label,
            detail: n.kind === "doc" ? n.path.join(" › ") : n.kind === "video" ? "vidéo" : n.kind === "image" ? "image" : n.kind,
            apply: closed ? label : `${label}]]`,
            boost: n.kind === "doc" ? 1 : 0,
          };
        });
      return { from: start, options, validFor: /^[^\]\n|#]*$/ };
    };
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: p.text,
        extensions: [
          keymap.of([
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                saveRef.current();
                return true;
              },
            },
          ]),
          basicSetup,
          markdown(),
          EditorView.lineWrapping,
          EditorState.languageData.of(() => [{ autocomplete: complete }]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) setText(u.state.doc.toString());
          }),
          EditorView.contentAttributes.of({ "aria-label": "Texte Markdown de la page", spellcheck: "true", lang: "fr" }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Aperçu : recalculé 250 ms après la dernière frappe. */
  useEffect(() => {
    const t = setTimeout(() => setPreview(text), 250);
    return () => clearTimeout(t);
  }, [text]);

  /* Quitter avec des modifications non enregistrées : le navigateur demande confirmation. */
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);

  const tree = useMemo(() => treeFromClient(nodes, p.rootId), [nodes, p.rootId]);
  const rendered = useMemo(() => {
    const from = tree.byId.get(p.id) ?? null;
    const body = p.mode === "full" ? splitFrontmatter(preview).body : preview;
    try {
      return renderMarkdown(body, docContext(tree, from));
    } catch {
      return { html: "<p>Aperçu indisponible.</p>", headings: [], title: null };
    }
  }, [preview, tree, p.id, p.mode]);

  const newHtml = htmlTags(text) > htmlTags(p.text);

  async function save() {
    if (status.kind === "saving") return;
    setStatus({ kind: "saving" });
    const res = await saveDocAction({ id: p.id, baseMd5: p.baseMd5, mode: p.mode, text, props: props && p.props ? toSave(props, p.props) : undefined });
    if (res.ok) {
      dirtyRef.current = false;
      router.push(p.backHref);
      router.refresh();
      return;
    }
    if (res.conflict) setStatus({ kind: "conflict", modifiedBy: res.modifiedBy, modifiedTime: res.modifiedTime });
    else setStatus({ kind: "error", message: res.error });
  }
  saveRef.current = save;

  const tool = (fn: (v: EditorView) => void) => () => view.current && fn(view.current);

  return (
    <div className="doc-edit">
      <div className="doc-edit-head">
        <div>
          <span className="doc-crumbs">Modifier la page</span>
          <h1 className="doc-title">{p.title}</h1>
        </div>
        <div className="doc-edit-actions">
          <Link
            href={p.backHref}
            className="btn-link"
            onClick={(e) => {
              if (dirty && !confirm("Quitter sans enregistrer ? Vos modifications seront perdues.")) e.preventDefault();
              else dirtyRef.current = false;
            }}
          >
            Annuler
          </Link>
          <button type="button" className="btn-primary" onClick={save} disabled={status.kind === "saving" || status.kind === "conflict"}>
            {status.kind === "saving" ? "Enregistrement…" : "Enregistrer →"}
          </button>
        </div>
      </div>

      {status.kind === "conflict" && (
        <div className="doc-edit-alert" role="alert">
          <strong>Cette page a changé dans le Drive depuis que vous l&apos;avez ouverte</strong>
          {status.modifiedBy ? ` (par ${status.modifiedBy}` : " ("}
          {status.modifiedTime ? `${status.modifiedBy ? ", " : ""}le ${dtFmt.format(new Date(status.modifiedTime))})` : ")"}. Rien n&apos;a été
          écrasé. Copiez votre texte, rechargez la page pour repartir de la nouvelle version, puis reportez vos changements.
          <div className="doc-edit-alert-actions">
            <button type="button" className="btn-secondary" onClick={() => navigator.clipboard?.writeText(text)}>
              Copier mon texte
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                dirtyRef.current = false;
                window.location.reload();
              }}
            >
              Recharger la page →
            </button>
          </div>
        </div>
      )}
      {status.kind === "error" && (
        <div className="doc-edit-alert" role="alert">
          {status.message}
        </div>
      )}

      {props ? (
        <DocPropsForm values={props} onChange={setProps} lists={p.lists} team={p.team} isAdmin={p.isAdmin} />
      ) : (
        <p className="doc-edit-note">
          Les propriétés en tête du fichier sont illisibles : le fichier entier est affiché, corrigez le bloc entre les deux lignes{" "}
          <code>---</code>.
        </p>
      )}

      <div className="doc-edit-toolbar" role="toolbar" aria-label="Mise en forme">
        <button type="button" onClick={tool((v) => wrap(v, "**"))} title="Gras">
          <b>G</b>
        </button>
        <button type="button" onClick={tool((v) => wrap(v, "*"))} title="Italique">
          <i>I</i>
        </button>
        <button type="button" onClick={tool((v) => linePrefix(v, "## "))} title="Titre de section">
          Titre
        </button>
        <button type="button" onClick={tool((v) => linePrefix(v, "- "))} title="Liste à puces">
          • Liste
        </button>
        <button type="button" onClick={tool((v) => linePrefix(v, "1. "))} title="Liste numérotée">
          1. Étapes
        </button>
        <button type="button" onClick={tool((v) => linePrefix(v, "- [ ] "))} title="Case à cocher">
          ☐ Case
        </button>
        <button type="button" onClick={tool((v) => wrap(v, "[[", "]]", "Nom de la page"))} title="Lien vers une page : tapez [[ pour la liste">
          [[Lien]]
        </button>
        <button type="button" onClick={tool((v) => insertAt(v, "\n> [!info] Titre\n> Texte\n"))} title="Encadré">
          Encadré
        </button>
        <button type="button" onClick={tool((v) => insertAt(v, "\n> [!faq]- Question\n> Réponse\n"))} title="Question repliée">
          Repliable
        </button>
        <button type="button" onClick={() => setPicker(true)} title="Insérer une image ou une vidéo">
          Média…
        </button>
        <span className="doc-edit-tabs">
          <button type="button" className={tab === "text" ? "is-on" : ""} onClick={() => setTab("text")}>
            Texte
          </button>
          <button type="button" className={tab === "preview" ? "is-on" : ""} onClick={() => setTab("preview")}>
            Aperçu
          </button>
        </span>
      </div>
      {newHtml && <p className="doc-edit-note">Du HTML a été ajouté : le portail l&apos;affiche en texte. Utilisez la syntaxe Markdown.</p>}

      <div className={`doc-edit-panes show-${tab}`}>
        <div className="doc-edit-text" ref={host} />
        <div className="doc-edit-preview">
          <div className="doc-edit-preview-label">Aperçu</div>
          {rendered.title && <h1 className="doc-title">{rendered.title}</h1>}
          <div className="doc-body" dangerouslySetInnerHTML={{ __html: rendered.html }} />
        </div>
      </div>
      <p className="footnote">
        Tapez <code>[[</code> pour lier une page, <code>![[</code> pour afficher une image ou une vidéo. Ctrl + S (⌘ S) enregistre. Chaque
        enregistrement crée une version dans l&apos;historique du fichier Drive.
      </p>

      <MediaPicker
        open={picker}
        onClose={() => setPicker(false)}
        nodes={nodes}
        onPick={(name) => {
          setPicker(false);
          if (view.current) insertAt(view.current, `![[${name}]]`);
        }}
        onUploaded={(n) => setNodes((prev) => [...prev, n])}
      />
    </div>
  );
}
