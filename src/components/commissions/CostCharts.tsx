import { fmtEur, fmtEurAxis, fmtEurCompact, fmtMonth, fmtMonthLong } from "@/lib/format";

export type CostMonth = { month: string; fixed: number; variable: number; collected: number };

/** Coûts fixes / variables : couleurs validées (lisibles en daltonisme, contraste ≥ 3:1 sur fond clair). */
const FIXED = "#2a6fb8";
const VARIABLE = "#b0893a";

const W = 640;
const H = 260;
const M = { top: 18, right: 60, bottom: 30, left: 60 };
const GAP = 2;

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => v / p <= s) ?? 10;
  return step * p;
}

const pct = (v: number | null, digits = 2) => (v == null ? "–" : `${(v * 100).toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`);

/** Cumuls mois par mois (l'Excel raisonnait en cumulé : coûts depuis le début rapportés à la collecte depuis le début). */
export function cumulate(months: CostMonth[]) {
  let f = 0, v = 0, c = 0;
  return months.map((m) => {
    f += m.fixed;
    v += m.variable;
    c += m.collected;
    return { month: m.month, fixed: f, variable: v, collected: c, ratio: c > 0 ? (f + v) / c : null, ratioFixed: c > 0 ? f / c : null };
  });
}

/**
 * Deux graphiques sur la même frise de mois : coûts cumulés (barres empilées fixes + variables, une seule échelle en
 * euros), puis coût cumulé rapporté à la collecte cumulée (courbe en %). Rendu serveur, info-bulles natives.
 */
export function CostCharts({ months }: { months: CostMonth[] }) {
  if (months.length === 0) return <div className="card-empty">Aucune facture saisie pour le moment.</div>;
  const cum = cumulate(months);
  const n = cum.length;
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const base = M.top + ih;
  const band = iw / n;
  const bw = Math.min(30, band * 0.6);
  const x = (i: number) => M.left + band * i + band / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const labelEvery = n > 14 ? 2 : 1;
  const last = cum[n - 1];

  const maxCost = niceMax(Math.max(...cum.map((m) => m.fixed + m.variable)));
  const yC = (v: number) => base - (v / maxCost) * ih;
  /** Segment de barre ; `top` = arrondi 4 px sur le haut (dernier segment de la pile). */
  const seg = (i: number, from: number, to: number, top: boolean) => {
    const y0 = yC(to);
    const y1 = yC(from) - (from > 0 ? GAP : 0);
    const h = y1 - y0;
    if (h <= 0.5) return "";
    const x0 = x(i) - bw / 2;
    const r = top ? Math.min(4, h, bw / 2) : 0;
    return `M${x0},${y1} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${y1} Z`;
  };

  const maxRatio = niceMax(Math.max(0.0001, ...cum.map((m) => m.ratio ?? 0)));
  const yR = (v: number) => base - (v / maxRatio) * ih;
  const pts = cum.map((m, i) => (m.ratio == null ? null : { i, v: m.ratio }));
  const line = pts.filter((p): p is { i: number; v: number } => p !== null).map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i)},${yR(p.v)}`).join(" ");

  const axisMonths = (
    <>
      {cum.map((m, i) =>
        i % labelEvery === 0 ? (
          <text key={m.month} x={x(i)} y={base + 18} className="chart-tick" textAnchor="middle">{fmtMonth(m.month, i === 0)}</text>
        ) : null,
      )}
    </>
  );

  return (
    <div className="cm-charts">
      <figure className="chart">
        <figcaption className="cm-chart-title">Coûts cumulés, HT.</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Coûts fixes et variables cumulés par mois" className="chart-svg">
          {ticks.map((k) => (
            <g key={k}>
              <line x1={M.left} x2={W - M.right} y1={base - k * ih} y2={base - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
              <text x={M.left - 8} y={base - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmtEurAxis(k * maxCost)}</text>
            </g>
          ))}
          {axisMonths}
          {cum.map((m, i) => (
            <g key={m.month} className="chart-hit">
              <rect x={M.left + band * i} y={M.top} width={band} height={ih} fill="transparent" />
              <path d={seg(i, 0, m.fixed, m.variable === 0)} fill={FIXED} />
              <path d={seg(i, m.fixed, m.fixed + m.variable, true)} fill={VARIABLE} />
              <title>{`${fmtMonthLong(m.month)} · cumul ${fmtEur(m.fixed + m.variable)} HT (fixes ${fmtEur(m.fixed)}, variables ${fmtEur(m.variable)})`}</title>
            </g>
          ))}
          <text x={x(n - 1)} y={yC(last.fixed + last.variable) - 8} className="chart-endlabel" textAnchor="middle">{fmtEurCompact(last.fixed + last.variable)}</text>
        </svg>
        <div className="chart-legend">
          <span><i className="key" style={{ background: FIXED }} /> Coûts fixes</span>
          <span><i className="key" style={{ background: VARIABLE }} /> Coûts variables (commissions OP, KYC, autres)</span>
        </div>
      </figure>

      <figure className="chart">
        <figcaption className="cm-chart-title">Coût cumulé rapporté à la collecte cumulée.</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rapport coût cumulé sur collecte cumulée par mois" className="chart-svg">
          {ticks.map((k) => (
            <g key={k}>
              <line x1={M.left} x2={W - M.right} y1={base - k * ih} y2={base - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
              <text x={M.left - 8} y={base - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">{pct(k * maxRatio, 1)}</text>
            </g>
          ))}
          {axisMonths}
          <path d={line} className="chart-line" />
          {pts.map((p) => (p ? <circle key={p.i} cx={x(p.i)} cy={yR(p.v)} r={p.i === n - 1 ? 4.5 : 3} className="chart-dot" pointerEvents="none" /> : null))}
          {cum.map((m, i) => (
            <g key={m.month} className="chart-hit">
              <rect x={M.left + band * i} y={M.top} width={band} height={ih} fill="transparent" />
              <title>{`${fmtMonthLong(m.month)} · ${pct(m.ratio)} (fixes seuls ${pct(m.ratioFixed)}) · coûts ${fmtEur(m.fixed + m.variable)} pour ${fmtEurCompact(m.collected)} collectés`}</title>
            </g>
          ))}
          {last.ratio != null && (
            <text x={x(n - 1)} y={yR(last.ratio) - 10} className="chart-endlabel" textAnchor="end">{pct(last.ratio)}</text>
          )}
        </svg>
      </figure>

      <details className="chart-data">
        <summary>Voir les données</summary>
        <div className="table-scroll">
          <table className="table table-compact">
            <thead>
              <tr>
                <th>Mois</th>
                <th className="num">Fixes du mois</th>
                <th className="num">Variables du mois</th>
                <th className="num">Collecte du mois</th>
                <th className="num">Coûts cumulés</th>
                <th className="num">Collecte cumulée</th>
                <th className="num">Coût / collecte</th>
                <th className="num">Fixes / collecte</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m.month}>
                  <td>{fmtMonthLong(m.month)}</td>
                  <td className="num">{fmtEur(m.fixed)}</td>
                  <td className="num">{fmtEur(m.variable)}</td>
                  <td className="num">{fmtEur(m.collected)}</td>
                  <td className="num">{fmtEur(cum[i].fixed + cum[i].variable)}</td>
                  <td className="num">{fmtEur(cum[i].collected)}</td>
                  <td className="num">{pct(cum[i].ratio)}</td>
                  <td className="num">{pct(cum[i].ratioFixed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
