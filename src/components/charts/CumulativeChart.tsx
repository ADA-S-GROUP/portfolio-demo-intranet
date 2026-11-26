import { fmtEur, fmtEurAxis, fmtEurCompact } from "@/lib/format";

export type CumulativeSeries = { key: string; label: string; color: string; dash?: boolean; values: number[] };

const W = 720;
const H = 280;
const M = { top: 18, right: 92, bottom: 30, left: 64 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => v / p <= s) ?? 10;
  return step * p;
}

const fmtDay = (d: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/**
 * Courbes cumulées jour par jour (montants pré-souscrits, signés, payés) face à la cible de l'opération.
 * Rendu serveur : info-bulles natives par jour, sans JavaScript.
 */
export function CumulativeChart({ days, series, target, label }: { days: string[]; series: CumulativeSeries[]; target: number; label: string }) {
  if (days.length === 0) return <div className="card-empty">Aucune souscription pour le moment.</div>;

  const max = niceMax(Math.max(target, ...series.flatMap((s) => s.values)));
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const base = M.top + ih;
  const n = days.length;
  const x = (i: number) => M.left + (n === 1 ? iw / 2 : (iw * i) / (n - 1));
  const y = (v: number) => base - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const labelEvery = Math.max(1, Math.ceil(n / 8));
  const band = n === 1 ? iw : iw / (n - 1);

  // Étiquettes de fin de courbe, écartées si elles se chevauchent
  const ends = series
    .map((s) => ({ s, y: y(s.values[n - 1]) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="chart-svg">
        {ticks.map((k) => (
          <g key={k}>
            <line x1={M.left} x2={W - M.right} y1={base - k * ih} y2={base - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 8} y={base - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmtEurAxis(k * max)}</text>
          </g>
        ))}
        {target > 0 && (
          <g>
            <line x1={M.left} x2={W - M.right} y1={y(target)} y2={y(target)} className="chart-target" />
            <text x={W - M.right + 8} y={y(target)} className="chart-target-label" dominantBaseline="middle">Cible {fmtEurCompact(target)}</text>
          </g>
        )}
        {days.map((d, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text key={d} x={x(i)} y={H - 8} className="chart-tick" textAnchor="middle">{fmtDay(d)}</text>
          ) : null,
        )}
        {series.map((s) => (
          <path
            key={s.key}
            d={s.values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(v)}`).join(" ")}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeDasharray={s.dash ? "5 4" : undefined}
            strokeLinejoin="round"
          />
        ))}
        {ends.map(({ s, y: ly }) => (
          <text key={s.key} x={W - M.right + 8} y={ly} className="chart-endlabel" fill={s.color} dominantBaseline="middle" style={{ fill: s.color }}>
            {fmtEurCompact(s.values[n - 1])}
          </text>
        ))}
        {days.map((d, i) => (
          <g key={d} className="chart-hit">
            <rect x={x(i) - band / 2} y={M.top} width={band} height={ih} fill="transparent" />
            <title>{`${fmtDay(d)} · ${series.map((s) => `${s.label} ${fmtEur(s.values[i])}`).join(" · ")}`}</title>
          </g>
        ))}
      </svg>
      <div className="chart-legend">
        {series.map((s) => (
          <span key={s.key}>
            <span className="key key-line" style={{ borderTopColor: s.color, borderTopStyle: s.dash ? "dashed" : "solid" }} />
            {s.label}
          </span>
        ))}
        {target > 0 && (
          <span><span className="key key-line key-target" />Cible de l&apos;opération</span>
        )}
      </div>
    </figure>
  );
}
