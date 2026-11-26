"use client";

import { ListSelect } from "@/components/admin/ListSelect";
import { OptionSelect } from "@/components/admin/OptionSelect";
import type { PropValue, PropValues } from "@/lib/docs/frontmatter";
import { propDef, propLabel } from "@/lib/docs/props";
import type { OptionItem, OptionListKey } from "@/lib/optionLists";

/**
 * Toutes les propriétés de la page dans l'éditeur : listes déroulantes alimentées par les listes d'options
 * (« Modifier les options… » pour un admin), responsable = prénoms de l'équipe, date de revue, outils à choix multiples,
 * et toute autre propriété du fichier en texte libre (une liste s'écrit séparée par des virgules ; découpée à l'enregistrement).
 */
export function DocPropsForm({
  values,
  onChange,
  lists,
  team,
  isAdmin,
}: {
  values: PropValues;
  onChange: (v: PropValues) => void;
  lists: Partial<Record<OptionListKey, OptionItem[]>>;
  team: string[];
  isAdmin: boolean;
}) {
  const set = (k: string, v: PropValue) => onChange({ ...values, [k]: v });
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

  return (
    <div className="doc-edit-props">
      {Object.entries(values).map(([key, value]) => {
        const def = propDef(key);
        const input = def?.input ?? { kind: "text" as const };
        const str = Array.isArray(value) ? value.join(", ") : value;
        let field;
        if (input.kind === "list") {
          field = (
            <ListSelect
              list={input.list}
              items={lists[input.list] ?? []}
              value={str}
              onChange={(v) => set(key, v)}
              isAdmin={isAdmin}
              allowEmpty
              ariaLabel={def!.label}
            />
          );
        } else if (input.kind === "multi") {
          const items = lists[input.list] ?? [];
          const vals = Array.isArray(value) ? value : value ? value.split(/,\s*/) : [];
          const labels = items.map((i) => i.label);
          const strays = vals.filter((v) => !labels.includes(v));
          field = (
            <span className="doc-edit-multi">
              <OptionSelect
                list={input.list}
                label="Choisir…"
                items={items}
                values={vals}
                onChange={(v) => set(key, [...strays, ...v])}
                disabled={false}
                isAdmin={isAdmin}
              />
              {strays.map((s) => (
                <span key={s} className="doc-chip" title="Valeur absente de la liste d'options">
                  {s}
                  <button type="button" onClick={() => set(key, vals.filter((v) => v !== s))} aria-label={`Retirer ${s}`}>
                    ×
                  </button>
                </span>
              ))}
            </span>
          );
        } else if (input.kind === "person") {
          const stray = str && !team.includes(str) ? str : null;
          field = (
            <select value={str} onChange={(e) => set(key, e.target.value)} aria-label={def!.label}>
              <option value="">—</option>
              {stray && <option value={stray}>{stray}</option>}
              {team.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          );
        } else if (input.kind === "date") {
          field = (
            <span className="doc-edit-revue">
              <input
                type={!str || /^\d{4}-\d{2}-\d{2}$/.test(str) ? "date" : "text"}
                value={str}
                onChange={(e) => set(key, e.target.value)}
                aria-label={def!.label}
              />
              <button type="button" className="btn-link" onClick={() => set(key, today())}>
                Aujourd&apos;hui
              </button>
            </span>
          );
        } else {
          field = (
            <input
              value={str}
              onChange={(e) => set(key, e.target.value)}
              aria-label={propLabel(key)}
              placeholder={Array.isArray(value) ? "valeurs séparées par des virgules" : undefined}
            />
          );
        }
        return (
          <div key={key} className={input.kind === "text" ? "doc-edit-prop is-wide" : "doc-edit-prop"} title={def?.hint}>
            <span>{propLabel(key)}</span>
            {field}
          </div>
        );
      })}
    </div>
  );
}
