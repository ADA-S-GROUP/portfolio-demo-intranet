"use client";

import { useEffect, useRef, useState } from "react";

type Option = { value: string; label: string };

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Liste déroulante à choix multiples d'un formulaire de filtres GET : chaque valeur cochée part dans l'URL sous le
 * même nom (`?liste=A&liste=B`), comme l'état des autres filtres. Sans sélection = tout. Une zone de recherche
 * s'affiche quand les options sont nombreuses (`searchable`).
 */
export function FilterMultiSelect({
  name,
  label,
  allLabel,
  plural,
  options,
  values,
  searchable = false,
}: {
  name: string;
  label: string;
  /** Texte du déclencheur sans sélection (« Toutes », « Tous »). */
  allLabel: string;
  /** Nom pluriel pour résumer plusieurs choix (« 3 listes »). */
  plural: string;
  options: Option[];
  values: string[];
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(values);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const toggle = (v: string) => setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));
  const q = plain(query.trim());
  const shown = q ? options.filter((o) => plain(o.label).includes(q)) : options;
  const summary = selected.length === 0 ? allLabel : selected.length === 1 ? selected[0] : `${selected.length} ${plural}`;

  return (
    <div className="filter filter-ms">
      <span>{label}</span>
      <div className="ms" ref={root}>
        <button type="button" className="ms-trigger" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={label}>
          <span className={selected.length ? "ms-value" : "ms-value ms-empty"}>{summary}</span>
          <span className="ms-caret" aria-hidden>▾</span>
        </button>
        {selected.map((v) => <input key={v} type="hidden" name={name} value={v} />)}
        {open && (
          <div className="ms-panel fms-panel">
            {(searchable || selected.length > 0) && (
              <div className="fms-head">
                {searchable && (
                  <input
                    type="search"
                    className="fms-search"
                    placeholder="Rechercher…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                    aria-label={`Rechercher dans ${plural}`}
                    autoFocus
                  />
                )}
                {selected.length > 0 && <button type="button" className="btn-link" onClick={() => setSelected([])}>Tout décocher</button>}
              </div>
            )}
            <ul className="ms-options">
              {shown.map((o) => (
                <li key={o.value} className="ms-option">
                  <label className="ms-check">
                    <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
                    <span>{o.label}</span>
                  </label>
                </li>
              ))}
              {shown.length === 0 && <li className="ms-none">Aucun résultat.</li>}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
