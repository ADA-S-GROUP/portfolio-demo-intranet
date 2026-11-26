"use client";

import { useEffect, useState } from "react";
import { loadErrorTargets } from "@/app/(app)/operations/journal/actions";
import { fmtInt } from "@/lib/format";
import { systemLabel } from "@/lib/stack";
import type { ErrorTargetOption } from "@/lib/queries/errors";

/**
 * Champs d'une action « Stack & erreurs » : les systèmes visés, puis leurs codes d'erreur (aucun code = tous). Les
 * valeurs viennent de `error_logs` (un an), chargées à l'affichage ; une valeur déjà enregistrée reste proposée.
 */
export function ErrorTargetFields({ systems, codes, onChange }: { systems: string[]; codes: string[]; onChange: (v: { systems: string[]; codes: string[] }) => void }) {
  const [options, setOptions] = useState<ErrorTargetOption[] | null>(null);

  useEffect(() => {
    let live = true;
    loadErrorTargets().then((o) => live && setOptions(o)).catch(() => live && setOptions([]));
    return () => {
      live = false;
    };
  }, []);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const known = options ?? [];
  const shownSystems = [...known.map((o) => o.system), ...systems.filter((s) => !known.some((o) => o.system === s))];
  const codeCounts = new Map<string, number>();
  for (const o of known) if (systems.includes(o.system)) for (const c of o.codes) codeCounts.set(c.code, (codeCounts.get(c.code) ?? 0) + c.occurrences);
  const shownCodes = [...[...codeCounts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c), ...codes.filter((c) => !codeCounts.has(c))];
  const setSystems = (next: string[]) => {
    // Un code n'a de sens que pour les systèmes encore cochés.
    const allowed = new Set(known.filter((o) => next.includes(o.system)).flatMap((o) => o.codes.map((c) => c.code)));
    onChange({ systems: next, codes: codes.filter((c) => allowed.has(c)) });
  };

  if (options === null) return <p className="tk-field-help">Chargement des systèmes…</p>;
  if (shownSystems.length === 0) return <p className="msg">Aucune erreur journalisée : rien à cibler pour l&apos;instant.</p>;

  return (
    <>
      <div className="tk-field">
        <span>Système{systems.length > 1 ? "s" : ""} visé{systems.length > 1 ? "s" : ""}</span>
        <div className="al-chips">
          {shownSystems.map((s) => {
            const n = known.find((o) => o.system === s)?.occurrences;
            return (
              <button key={s} type="button" aria-pressed={systems.includes(s)} className={systems.includes(s) ? "al-chip al-chip-on" : "al-chip"} onClick={() => setSystems(toggle(systems, s))} title={n != null ? `${fmtInt(n)} erreurs sur un an` : undefined}>
                {systemLabel(s)}
              </button>
            );
          })}
        </div>
      </div>
      {systems.length > 0 && (
        <div className="tk-field">
          <span>Codes d&apos;erreur</span>
          {shownCodes.length === 0 ? (
            <span className="tk-field-help">Pas de code sur ce système : toutes ses erreurs comptent.</span>
          ) : (
            <>
              <div className="al-chips al-chips-scroll">
                {shownCodes.map((c) => (
                  <button key={c} type="button" aria-pressed={codes.includes(c)} className={codes.includes(c) ? "al-chip al-chip-on" : "al-chip"} onClick={() => onChange({ systems, codes: toggle(codes, c) })} title={codeCounts.has(c) ? `${fmtInt(codeCounts.get(c)!)} erreurs sur un an` : undefined}>
                    {c}
                  </button>
                ))}
              </div>
              <span className="tk-field-help">
                {codes.length === 0 ? "Aucun code coché : toutes les erreurs de ces systèmes comptent." : "Seuls les codes cochés comptent."} Les plus fréquents d&apos;abord.
              </span>
            </>
          )}
        </div>
      )}
    </>
  );
}
