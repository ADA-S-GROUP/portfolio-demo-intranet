"use client";

import { useEffect, useRef } from "react";
import { OptionListEditor } from "@/components/admin/OptionListEditor";
import { OPTION_LISTS, type OptionItem, type OptionListKey } from "@/lib/optionLists";

/** Fenêtre « Modifier les options » : la vue d'Administration › Listes d'options, ouverte depuis une liste déroulante. */
export function OptionListModal({
  list,
  items,
  open,
  onClose,
  onAdded,
}: {
  list: OptionListKey;
  items: OptionItem[];
  open: boolean;
  onClose: () => void;
  onAdded?: (label: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const def = OPTION_LISTS[list];
  return (
    <dialog
      ref={ref}
      className="dlg"
      onClose={onClose}
      onMouseDown={(e) => {
        // Clic sur le fond (hors du contenu) = fermer.
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby={`dlg-${list}`}
    >
      {open && (
        <div className="dlg-body">
          <div className="dlg-head">
            <div>
              <span className="eyebrow">Liste d&apos;options · {def.where}</span>
              <h2 id={`dlg-${list}`} className="dlg-title">{def.label}.</h2>
            </div>
            <button type="button" className="te-icon" onClick={onClose} aria-label="Fermer" title="Fermer">✕</button>
          </div>
          <OptionListEditor list={list} items={items} onAdded={onAdded} autoFocus />
          <p className="footnote">
            Renommer une option la renomme partout où elle est utilisée. Chaque modification s&apos;applique tout de suite.
          </p>
        </div>
      )}
    </dialog>
  );
}
