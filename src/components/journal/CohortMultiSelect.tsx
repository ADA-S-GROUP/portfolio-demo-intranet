"use client";

import { useEffect, useRef, useState } from "react";
import { cohortLabel, shiftCohort, type Granularity } from "@/lib/actionLog";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const fmt = (s: string, g: Granularity) => {
  const d = new Date(`${s}T00:00:00Z`);
  return g === "month" ? MONTH.format(d) : `semaine du ${DAY.format(d)}`;
};

/** Résumé de la sélection : une plage continue « W45 → W22 », sinon les premières cohortes. */
function summary(values: string[], g: Granularity): string {
  if (values.length === 0) return "";
  const v = [...values].sort();
  const label = (s: string) => cohortLabel(s, g);
  if (v.length === 1) return label(v[0]);
  const contiguous = v.every((s, i) => i === 0 || shiftCohort(v[i - 1], g, 1) === s);
  if (contiguous) return `${label(v[0])} → ${label(v.at(-1)!)} (${v.length} cohortes)`;
  return `${v.length} cohortes : ${v.slice(0, 3).map(label).join(", ")}${v.length > 3 ? "…" : ""}`;
}

/**
 * Liste déroulante à choix multiples des cohortes, de la plus récente à la toute première (`options`, débuts de
 * semaine ou de mois). Maj + clic coche toute la plage depuis la dernière case cliquée (ex. novembre → mai).
 */
export function CohortMultiSelect({ options, values, onChange, granularity }: { options: string[]; values: string[]; onChange: (v: string[]) => void; granularity: Granularity }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Ferme la liste sans fermer la fenêtre qui la contient.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const click = (s: string, shift: boolean) => {
    const on = !values.includes(s);
    if (shift && anchor) {
      const [a, b] = [options.indexOf(anchor), options.indexOf(s)].sort((x, y) => x - y);
      const range = options.slice(a, b + 1);
      onChange(on ? [...new Set([...values, ...range])] : values.filter((v) => !range.includes(v)));
    } else onChange(on ? [...values, s] : values.filter((v) => v !== s));
    setAnchor(s);
  };

  return (
    <div className="ms al-ms" ref={root}>
      <button type="button" className="ms-trigger" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Cohortes">
        <span className={values.length ? "ms-value" : "ms-value ms-empty"}>{values.length ? summary(values, granularity) : "Choisir les cohortes"}</span>
        <span className="ms-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="ms-panel al-ms-panel">
          <div className="al-ms-head">
            <span>Maj + clic : toute une plage</span>
            {values.length > 0 && <button type="button" className="btn-link" onClick={() => onChange([])}>Tout décocher</button>}
          </div>
          <ul className="ms-options">
            {options.map((s) => (
              <li key={s} className="ms-option">
                <button type="button" role="checkbox" aria-checked={values.includes(s)} className="ms-check al-ms-item" onClick={(e) => click(s, e.shiftKey)}>
                  <input type="checkbox" checked={values.includes(s)} readOnly tabIndex={-1} aria-hidden />
                  <span className="al-ms-label">{cohortLabel(s, granularity)}</span>
                  <span className="al-ms-date">{fmt(s, granularity)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
