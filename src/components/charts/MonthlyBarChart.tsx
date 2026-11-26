import { fmtEur, fmtEurAxis, fmtEurCompact, fmtInt, fmtMonth, fmtMonthLong } from "@/lib/format";
import type { MonthPoint } from "@/lib/queries/dashboards";

type Unit = "eur" | "count";

const W = 640;
const H = 280;
const M = { top: 22, right: 64, bottom: 30, left: 60 };

/** Arrondit un maximum à une graduation lisible, divisible par 4. */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => f <= s) ?? 10;
  return step * p;
}

/**
 * Histogramme mensuel (échelle de gauche) + courbe du cumul superposée (échelle de droite).
 * Les deux échelles partagent les mêmes graduations (0, ¼, ½, ¾, max) pour que la grille reste unique.
 * Rendu serveur sans JavaScript : info-bulles natives au survol + tableau des valeurs.
 */
export function MonthlyBarChart({ data, unit, label }: { data: MonthPoint[]; unit: Unit; label: string }) {
  if (data.length === 0) return <div className="card-empty">Aucune donnée pour le moment.</div>;

  const fmtAxis = unit === "eur" ? fmtEurAxis : fmtInt;
  const fmtEnd = unit === "eur" ? fmtEurCompact : fmtInt;
  const fmtValue = unit === "eur" ? fmtEur : fmtInt;

  let run = 0;
  const cumul = data.map((d) => (run += d.value));
  const maxCum = niceMax(run);
  const maxMonth = niceMax(Math.max(...data.map((d) => d.value)));

  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const band = iw / data.length;
  const bw = Math.min(34, band * 0.6);
  const base = M.top + ih;
  const x = (i: number) => M.left + band * i + band / 2;
  const yBar = (v: number) => base - (Math.max(0, v) / maxMonth) * ih;
  const yCum = (v: number) => base - (v / maxCum) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const last = data.length - 1;
  const labelEvery = data.length > 14 ? 2 : 1;

  const bar = (i: number, v: number) => {
    const h = base - yBar(v);
    if (h <= 0.5) return "";
    const r = Math.min(4, h, bw / 2);
    const x0 = x(i) - bw / 2;
    const y0 = yBar(v);
    return `M${x0},${base} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${base} Z`;
  };
  const linePath = cumul.map((v, i) => `${i === 0 ? "M" : "L"}${x(i)},${yCum(v)}`).join(" ");

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="chart-svg">
        <text x={0} y={10} className="chart-panel">Par mois</text>
        <text x={W - M.right + 8} y={10} className="chart-panel">Cumul</text>
        {ticks.map((k) => (
          <g key={k}>
            <line x1={M.left} x2={W - M.right} y1={base - k * ih} y2={base - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 8} y={base - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">
              {fmtAxis(k * maxMonth)}
            </text>
            <text x={W - M.right + 8} y={base - k * ih} className="chart-tick" dominantBaseline="middle">
              {fmtAxis(k * maxCum)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const current = i === last;
          return (
            <g key={d.month} className="chart-hit">
              <rect x={M.left + band * i} y={M.top} width={band} height={ih} fill="transparent" />
              <path d={bar(i, d.value)} className={current ? "chart-bar chart-bar-current" : "chart-bar"} />
              <title>{`${fmtMonthLong(d.month)}${current ? " (mois en cours)" : ""} : ${fmtValue(d.value)} · cumul ${fmtValue(cumul[i])}`}</title>
              {i % labelEvery === 0 && (
                <text x={x(i)} y={base + 18} className="chart-tick" textAnchor="middle">
                  {fmtMonth(d.month, i === 0)}
                </text>
              )}
            </g>
          );
        })}
        <path d={linePath} className="chart-line" />
        {cumul.map((v, i) => (
          <circle key={i} cx={x(i)} cy={yCum(v)} r={i === last ? 4.5 : 3} className="chart-dot" pointerEvents="none" />
        ))}
        <text x={x(last)} y={yCum(cumul[last]) - 10} className="chart-endlabel" textAnchor="end">
          {fmtEnd(cumul[last])}
        </text>
      </svg>
      <figcaption className="chart-legend">
        <span><i className="key key-bar" /> {unit === "eur" ? "Montant du mois" : "Nombre du mois"} (échelle de gauche)</span>
        <span><i className="key key-line" /> Cumul (échelle de droite)</span>
        <span><i className="key key-current" /> Mois en cours</span>
      </figcaption>
      <details className="chart-data">
        <summary>Voir les données</summary>
        <table className="table">
          <thead>
            <tr><th>Mois</th><th className="num">{unit === "eur" ? "Montant" : "Nombre"}</th><th className="num">Cumul</th></tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.month}>
                <td>{fmtMonthLong(d.month)}</td>
                <td className="num">{fmtValue(d.value)}</td>
                <td className="num">{fmtValue(cumul[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
