"use client";

export type ScopeOption = { value: string; label: string; group?: string };

/**
 * Une liste déroulante en formulaire GET, envoyée dès qu'on change de valeur : le filtre est posé à côté de ce qu'il
 * change (l'opération sur ses cartes, la semaine sur la sienne). `hidden` = les autres paramètres de la page, gardés.
 */
export function ScopeSelect({
  action,
  name,
  label,
  options,
  value,
  hidden = {},
  className,
}: {
  action: string;
  name: string;
  label: string;
  options: ScopeOption[];
  value: string;
  hidden?: Record<string, string | null>;
  className?: string;
}) {
  const groups = new Map<string, ScopeOption[]>();
  for (const o of options) groups.set(o.group ?? "", [...(groups.get(o.group ?? "") ?? []), o]);
  return (
    <form method="get" action={action} className={`sl-scope${className ? ` ${className}` : ""}`}>
      {Object.entries(hidden).map(([k, v]) => (v !== null ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label className="filter">
        <span>{label}</span>
        <select name={name} defaultValue={value} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          {[...groups].map(([g, list]) =>
            g ? (
              <optgroup key={g} label={g}>
                {list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </optgroup>
            ) : (
              list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)
            ),
          )}
        </select>
      </label>
      <noscript><button type="submit" className="btn-primary btn-small">Afficher</button></noscript>
    </form>
  );
}
