"use client";

import { useEffect, useRef, useState } from "react";
import { OptionListModal } from "@/components/admin/OptionListModal";
import type { OptionItem, OptionListKey } from "@/lib/optionLists";

/**
 * Liste déroulante à choix multiples (responsables ou outils des tâches). Pour un admin, la dernière ligne
 * « Modifier les options… » ouvre la fenêtre d'édition de la liste (même vue qu'Administration › Listes d'options).
 * Les cases cochées ne sont enregistrées qu'avec la tâche.
 */
export function OptionSelect({
  list,
  label,
  items,
  values,
  onChange,
  disabled,
  isAdmin,
}: {
  list: OptionListKey;
  label: string;
  items: OptionItem[];
  values: string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const labels = items.map((i) => i.label);
  // Une valeur retirée ou renommée entre-temps disparaît de la sélection.
  const shown = values.filter((v) => labels.includes(v));
  const toggle = (v: string) => onChange(shown.includes(v) ? shown.filter((x) => x !== v) : [...shown, v]);

  return (
    <div className="ms" ref={root}>
      <button type="button" className="ms-trigger" onClick={() => setOpen((o) => !o)} disabled={disabled} aria-label={label} aria-expanded={open}>
        <span className={shown.length ? "ms-value" : "ms-value ms-empty"}>{shown.length ? shown.join(", ") : label}</span>
        <span className="ms-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="ms-panel">
          <ul className="ms-options">
            {labels.map((o) => (
              <li key={o} className="ms-option">
                <label className="ms-check">
                  <input type="checkbox" checked={shown.includes(o)} onChange={() => toggle(o)} />
                  <span>{o}</span>
                </label>
              </li>
            ))}
            {labels.length === 0 && <li className="ms-none">Aucune option pour l&apos;instant.</li>}
          </ul>
          {isAdmin && (
            <button
              type="button"
              className="ms-edit"
              onClick={() => {
                setOpen(false);
                setEditing(true);
              }}
            >
              Modifier les options…
            </button>
          )}
        </div>
      )}
      {isAdmin && (
        <OptionListModal
          list={list}
          items={items}
          open={editing}
          onClose={() => setEditing(false)}
          onAdded={(l) => onChange(shown.includes(l) ? shown : [...shown, l])}
        />
      )}
    </div>
  );
}
