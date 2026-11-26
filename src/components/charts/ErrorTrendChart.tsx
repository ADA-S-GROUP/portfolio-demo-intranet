import { fmtInt } from "@/lib/format";
import type { TrendPoint } from "@/lib/queries/errors";

const W = 760;
const H = 240;
const M = { top: 16, right: 16, bottom: 28, left: 44 };
const STACK = ["critical", "error", "warning"] as const;
const LABEL = { critical: "Critique", error: "Erreur", warning: "Alerte" };

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const frShort = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => v / p <= s) ?? 10;
  return step * p;
}

/**
 * Erreurs par jour (ou par semaine), barres empilées par niveau : volume brut ou nouvelles erreurs selon `unit`, plus
 * la moyenne glissante du total (7 jours, ou 4 semaines) pour lire la tendance. Les jours sans erreur sont des barres
 * vides, pas des trous. Repères (`markers`) en pointillé vertical, explication au survol. Rendu serveur, info-bulles natives.
 */
export function ErrorTrendChart({
  data,
  from,
  to,
  weekly,
  markers = [],
  unit = "occurrences",
}: {
  data: TrendPoint[];
  from: string;
  to: string;
  weekly: boolean;
  markers?: { date: string; label: string }[];
  unit?: string;
}) {
  // Axe complet : chaque jour (ou lundi) de la période, même vide
  const start = weekly ? addDays(from, -((new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7)) : from;
  const byKey = new Map(data.map((d) => [d.bucket, d]));
  const points: TrendPoint[] = [];
  for (let d = start; d <= to; d = addDays(d, weekly ? 7 : 1)) {
    points.push(byKey.get(d) ?? { bucket: d, critical: 0, error: 0, warning: 0, info: 0 });
  }
  const total = (p: TrendPoint) => p.critical + p.error + p.warning;
  const win = weekly ? 4 : 7;
  const avg = points.map((_, i) => {
    const s = points.slice(Math.max(0, i - win + 1), i + 1);
    return s.reduce((a, p) => a + total(p), 0) / s.length;
  });

  const max = niceMax(Math.max(1, ...points.map(total)));
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const band = iw / points.length;
  const bw = Math.max(2, Math.min(22, band * 0.7));
  const base = M.top + ih;
  const x = (i: number) => M.left + band * i + band / 2;
  const y = (v: number) => base - (v / max) * ih;
  const every = Math.ceil(points.length / 10);
  const line = avg.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
  // Repère : la barre (jour, ou semaine qui contient la date) où il tombe ; hors période = pas affiché.
  const marks = markers
    .map((m) => ({ ...m, i: points.findIndex((p, k) => p.bucket <= m.date && (k === points.length - 1 || points[k + 1].bucket > m.date)) }))
    .filter((m) => m.date >= start && m.date <= to && m.i >= 0);

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Erreurs par ${weekly ? "semaine" : "jour"} et par niveau (${unit})`} className="chart-svg">
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <g key={k}>
            <line x1={M.left} x2={W - M.right} y1={y(k * max)} y2={y(k * max)} className={k === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 8} y={y(k * max)} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmtInt(k * max)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          let acc = 0;
          return (
            <g key={p.bucket} className="chart-hit">
              <rect x={M.left + band * i} y={M.top} width={band} height={ih} fill="transparent" />
              {STACK.map((lvl) => {
                const v = p[lvl];
                if (!v) return null;
                const y0 = y(acc + v);
                const h = y(acc) - y0;
                acc += v;
                return <rect key={lvl} x={x(i) - bw / 2} y={y0} width={bw} height={Math.max(1, h)} className={`et-${lvl}`} />;
              })}
              <title>
                {`${weekly ? "Semaine du " : ""}${frShort(p.bucket)} : ${fmtInt(total(p))} ${unit}` +
                  STACK.filter((l) => p[l]).map((l) => ` · ${LABEL[l]} ${fmtInt(p[l])}`).join("") +
                  ` · moyenne ${avg[i].toFixed(1).replace(".", ",")}`}
              </title>
              {i % every === 0 && (
                <text x={x(i)} y={H - 8} className="chart-tick" textAnchor="middle">{frShort(p.bucket)}</text>
              )}
            </g>
          );
        })}
        <path d={line} className="et-avg" />
        {marks.map((m) => (
          <g key={m.date} className="et-marker">
            <line x1={x(m.i) - band / 2} x2={x(m.i) - band / 2} y1={M.top} y2={base} />
            <text x={x(m.i) - band / 2 + 4} y={M.top + 10} className="chart-tick">{frShort(m.date)}</text>
            <title>{`${frShort(m.date)} : ${m.label}`}</title>
          </g>
        ))}
      </svg>
      <figcaption className="chart-legend">
        <span><i className="key et-key-critical" />Critique</span>
        <span><i className="key et-key-error" />Erreur</span>
        <span><i className="key et-key-warning" />Alerte</span>
        <span><i className="key key-line" />Moyenne glissante {weekly ? "4 semaines" : "7 jours"}</span>
        {marks.map((m) => (
          <span key={m.date} title={m.label}><i className="key et-key-marker" />{frShort(m.date)} : {m.label.split(" : ")[0]}</span>
        ))}
      </figcaption>
    </figure>
  );
}
