"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { Comparison, CompareUnit } from "@/lib/filters";
import type { Option } from "@/lib/queries/dashboards";

type Props = {
  /** Page du tableau de bord (cible des formulaires). */
  action: string;
  /** Panneau « Filtrer » (raccourcis + formulaire), rendu côté serveur. */
  filterPanel: ReactNode;
  comparison: Comparison | null;
  /** Listes de segment (Conseiller, sources) reprises dans le formulaire de comparaison ; absentes = aucune. */
  segmentFields?: ReactNode;
  months: Option[];
  weeks: Option[];
  /** Dates libres proposées par défaut en mode comparaison (période filtrée en cours). */
  from: string | null;
  to: string | null;
  exitHref: string;
};

/**
 * Barre de période d'un tableau de bord (Vue globale, Acquisition payante) : soit on filtre une période (les chiffres changent), soit on la compare à une période de
 * référence (chaque chiffre affiche en plus celui de la référence et l'écart). Formulaires GET : l'état vit dans l'URL.
 */
export function PeriodToolbar({ action, filterPanel, comparison, segmentFields, months, weeks, from, to, exitHref }: Props) {
  const [mode, setMode] = useState<"filtrer" | "comparer">(comparison ? "comparer" : "filtrer");
  const [unit, setUnit] = useState<CompareUnit>(comparison?.unit ?? "mois");
  const [ref, setRef] = useState(comparison?.ref ?? "precedente");
  const effectiveRef = unit === "dates" ? "an" : ref;

  return (
    <div className="gt">
      <div className="gt-modes" role="tablist" aria-label="Mode d'affichage">
        <button type="button" role="tab" aria-selected={mode === "filtrer"} className={mode === "filtrer" ? "gt-mode gt-mode-active" : "gt-mode"} onClick={() => setMode("filtrer")}>
          Filtrer
        </button>
        <button type="button" role="tab" aria-selected={mode === "comparer"} className={mode === "comparer" ? "gt-mode gt-mode-active" : "gt-mode"} onClick={() => setMode("comparer")}>
          Comparer à…
        </button>
        {comparison && (
          <Link href={exitHref} className="btn-link gt-exit">Quitter la comparaison</Link>
        )}
      </div>

      {mode === "filtrer" ? (
        filterPanel
      ) : (
        <form method="get" action={action} className="filters">
          <label className="filter">
            <span>Période</span>
            <select name="unite" value={unit} onChange={(e) => setUnit(e.target.value as CompareUnit)}>
              <option value="mois">Un mois</option>
              <option value="semaine">Une semaine</option>
              <option value="dates">Des dates</option>
            </select>
          </label>
          {unit === "mois" && (
            <label className="filter">
              <span>Mois</span>
              <select name="mois" defaultValue={comparison?.unit === "mois" ? comparison.pick ?? "" : months[0]?.value}>
                {months.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          {unit === "semaine" && (
            <label className="filter">
              <span>Semaine</span>
              <select name="semaine" defaultValue={comparison?.unit === "semaine" ? comparison.pick ?? "" : weeks[0]?.value}>
                {weeks.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          {unit === "dates" && (
            <>
              <label className="filter">
                <span>Du</span>
                <input type="date" name="du" required defaultValue={comparison?.unit === "dates" ? comparison.current.from : from ?? ""} />
              </label>
              <label className="filter">
                <span>Au</span>
                <input type="date" name="au" required defaultValue={comparison?.unit === "dates" ? comparison.current.to : to ?? ""} />
              </label>
            </>
          )}
          <label className="filter">
            <span>Comparer à</span>
            <select name="cmp" value={effectiveRef} onChange={(e) => setRef(e.target.value as "precedente" | "an")}>
              <option value="precedente" disabled={unit === "dates"}>
                {unit === "semaine" ? "La semaine précédente" : unit === "mois" ? "Le mois précédent" : "La période précédente"}
              </option>
              <option value="an">{unit === "semaine" ? "La même semaine l'an dernier" : unit === "mois" ? "Le même mois l'an dernier" : "Les mêmes dates l'an dernier"}</option>
            </select>
          </label>
          {segmentFields}
          <div className="filter-actions">
            <button type="submit" className="btn-primary btn-small">Comparer →</button>
          </div>
          {unit === "dates" && (
            <p className="gt-hint">Des dates libres se comparent aux mêmes dates l&apos;an dernier (29 février → 28 février).</p>
          )}
        </form>
      )}
    </div>
  );
}
