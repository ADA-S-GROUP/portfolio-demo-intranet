"use client";

import { operationStatusLabel } from "@/lib/levees";

type Option = { id: string; name: string; status: string | null };

/**
 * Liste déroulante d'opérations en formulaire GET (?op=…), envoyée dès qu'on change de valeur.
 * `experts` : ajoute une liste conseiller (?expert=…) dans le même formulaire.
 */
export function OperationPicker({
  action,
  options,
  value,
  extra,
  experts,
  expert,
}: {
  action: string;
  options: Option[];
  value: string;
  extra?: Record<string, string>;
  experts?: { value: string; label: string }[];
  expert?: string | null;
}) {
  const groups = new Map<string, Option[]>();
  for (const o of options) {
    const g = operationStatusLabel(o.status);
    groups.set(g, [...(groups.get(g) ?? []), o]);
  }
  return (
    <form method="get" action={action} className="op-picker">
      <label className="filter">
        <span>Opération</span>
        <select name="op" defaultValue={value} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          {[...groups].map(([label, ops]) => (
            <optgroup key={label} label={label}>
              {ops.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {experts && (
        <label className="filter">
          <span>Conseiller</span>
          <select name="expert" defaultValue={expert ?? ""} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="">Tous</option>
            {experts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      {extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <noscript><button type="submit" className="btn-primary btn-small">Afficher</button></noscript>
    </form>
  );
}
