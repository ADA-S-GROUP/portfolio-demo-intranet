import { fmtEur, fmtInt, fmtPct } from "@/lib/format";

/** Identité d'une plateforme : libellé et couleur fixe (palette catégorielle validée). */
export type Identity = { key: string; label: string; color: string };

/* ───────────── Parcours : de l'impression au client ───────────── */

export type FunnelStep = {
  label: string;
  value: number;
  cost: number | null;
  costLabel: string;
  /** Taux de passage depuis l'étape précédente ; `text` remplace le pourcentage quand la base diffère. */
  rate?: { value: number | null; label: string; text?: string };
};

/** Étapes du parcours en cartes, reliées par le taux de passage. Le coût unitaire est sous chaque étape. */
export function FunnelFlow({ steps }: { steps: FunnelStep[] }) {
  return (
    <ol className="pv-flow" aria-label="Parcours jusqu'au client" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => (
        <li key={s.label} className={`pv-flow-card${i >= steps.length - 3 ? " pv-flow-card-key" : ""}`}>
          <span className="pv-flow-label">{s.label}</span>
          <span className="pv-flow-value">{fmtInt(s.value)}</span>
          {i > 0 && s.rate ? (
            <span className="pv-flow-rate" title={s.rate.label}>
              <span aria-hidden="true">↳ </span>
              {s.rate.text ?? (s.rate.value == null ? "–" : `${fmtPct(s.rate.value * 1000, 1000)} de l'étape précédente`)}
            </span>
          ) : (
            <span className="pv-flow-rate pv-muted">point de départ</span>
          )}
          <span className="pv-flow-cost">{s.cost == null ? "–" : s.cost < 10 ? `${s.cost.toFixed(2).replace(".", ",")} €` : fmtEur(s.cost)}</span>
          <span className="pv-flow-costlabel">{s.costLabel}</span>
        </li>
      ))}
    </ol>
  );
}

/* ───────────── Matrice des coûts par étape ───────────── */

export type CostRow = Identity & { costs: (number | null)[] };

/**
 * Coûts par étape (colonnes) et par plateforme (lignes). Barre neutre proportionnelle au coût dans sa colonne :
 * plus courte = moins chère. Le moins cher de chaque colonne est signalé par un libellé, pas par une couleur.
 */
export function CostMatrix({ columns, rows, total }: { columns: string[]; rows: CostRow[]; total: (number | null)[] }) {
  const max = columns.map((_, c) => Math.max(0, ...rows.map((r) => r.costs[c] ?? 0)));
  const best = columns.map((_, c) => {
    const vals = rows.map((r) => r.costs[c]).filter((v): v is number => v != null && v > 0);
    return vals.length > 1 ? Math.min(...vals) : null;
  });
  return (
    <div className="table-scroll">
      <table className="table pv-matrix">
        <thead>
          <tr>
            <th>Plateforme</th>
            {columns.map((c) => <th key={c}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td><i className="key" style={{ background: r.color }} /> {r.label}</td>
              {r.costs.map((v, c) => (
                <td key={c}>
                  {v == null ? (
                    <span className="pv-muted">–</span>
                  ) : (
                    <div className="pv-cell">
                      <span className="pv-cell-value">
                        {fmtEur(v)}
                        {best[c] === v && <span className="pv-best">le moins cher</span>}
                      </span>
                      <span className="pv-cell-track" aria-hidden="true">
                        <span className="pv-cell-bar" style={{ width: `${max[c] ? Math.max(3, (v / max[c]) * 100) : 0}%` }} />
                      </span>
                    </div>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Moyenne payante</td>
            {total.map((v, c) => <td key={c}>{v == null ? "–" : fmtEur(v)}</td>)}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── Barre intégrée à une cellule de tableau ───────────── */

export function InlineBar({ value, max, color, label }: { value: number; max: number; color?: string; label: string }) {
  return (
    <div className="pv-inline">
      <span className="pv-inline-value">{label}</span>
      <span className="pv-inline-track" aria-hidden="true">
        <span className="pv-inline-bar" style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%`, background: color }} />
      </span>
    </div>
  );
}

/* ───────────── Budget ou résultats ───────────── */

export type ShareMetric = { key: string; label: string; values: number[]; format: (v: number) => string };

const share = (v: number, t: number) => (t > 0 ? v / t : 0);

/** Budget ou résultats : une ligne par plateforme, sa part du budget puis ses parts de résultats (vert = au-dessus, rouge = en dessous). */
export function ShareSentences({ identities, budget, metrics, lowVolume }: { identities: Identity[]; budget: number[]; metrics: ShareMetric[]; lowVolume: Set<string> }) {
  const totalBudget = budget.reduce((t, v) => t + v, 0);
  return (
    <ul className="pv-ss">
      {identities.map((id, k) => {
        const b = share(budget[k], totalBudget);
        return (
          <li key={id.key} className="pv-ss-row">
            <span className="pv-ss-name"><i className="key" style={{ background: id.color }} /> {id.label}</span>
            <span className="pv-ss-text">
              <span className="pv-ss-chip pv-ss-chip-budget">{fmtPct(budget[k], totalBudget)} du budget</span>
              <span aria-hidden="true" className="pv-muted">→</span>
              {metrics.map((m) => {
                const t = m.values.reduce((a, v) => a + v, 0);
                const s = share(m.values[k], t);
                const cls = t === 0 ? "" : s - b > 0.02 ? " pv-ss-chip-good" : s - b < -0.02 ? " pv-ss-chip-bad" : "";
                return (
                  <span key={m.key} className={`pv-ss-chip${cls}`} title={lowVolume.has(m.key) ? "Peu de volume sur la période" : undefined}>
                    {t > 0 ? fmtPct(m.values[k], t) : "–"} des {(m.label === m.label.toUpperCase() ? m.label : m.label.toLowerCase())}
                    {lowVolume.has(m.key) && "*"}
                  </span>
                );
              })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
