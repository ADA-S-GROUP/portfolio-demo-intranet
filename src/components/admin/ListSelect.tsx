"use client";

import { useState } from "react";
import { OptionListModal } from "@/components/admin/OptionListModal";
import type { OptionItem, OptionListKey } from "@/lib/optionLists";

const EDIT = "__edit_options__";

/**
 * Liste déroulante (choix unique) alimentée par une liste d'options. Pour un admin, la dernière ligne
 * « Modifier les options… » ouvre la fenêtre d'édition de la liste ; une option ajoutée là est sélectionnée.
 */
export function ListSelect({
  list,
  items,
  value,
  onChange,
  isAdmin,
  placeholder,
  className,
  ariaLabel,
  disabled,
  allowEmpty,
}: {
  list: OptionListKey;
  items: OptionItem[];
  value: string;
  onChange: (v: string) => void;
  isAdmin: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  /** Une première ligne « — » remet la valeur à vide. */
  allowEmpty?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const labels = items.map((i) => i.label);
  // Valeur qui n'est plus dans la liste (option renommée ou retirée entre-temps) : gardée visible.
  const stray = value && !labels.includes(value) ? value : null;

  return (
    <>
      <select
        className={className}
        value={value}
        aria-label={ariaLabel}
        disabled={disabled}
        onChange={(e) => (e.target.value === EDIT ? setEditing(true) : onChange(e.target.value))}
      >
        {allowEmpty ? <option value="">{placeholder ?? "—"}</option> : !value && <option value="" disabled>{placeholder ?? "Choisir…"}</option>}
        {stray && <option value={stray}>{stray}</option>}
        {labels.map((l) => <option key={l} value={l}>{l}</option>)}
        {isAdmin && (
          <>
            <option disabled>──────────</option>
            <option value={EDIT}>Modifier les options…</option>
          </>
        )}
      </select>
      {isAdmin && <OptionListModal list={list} items={items} open={editing} onClose={() => setEditing(false)} onAdded={onChange} />}
    </>
  );
}
