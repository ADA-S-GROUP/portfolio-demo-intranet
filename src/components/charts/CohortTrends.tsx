import { ChartZoomGroup } from "@/components/charts/ChartZoom";
import { CohortAlerts } from "@/components/dashboards/CohortAlerts";
import type { ChannelCohortRow, Metric } from "@/lib/cohortAlerts";
import { fmtInt, fmtPct } from "@/lib/format";
import type { CohortRow } from "@/lib/queries/dashboards";

/** Un petit graphique : la taille de la cohorte (nombre) ou le taux d'une étape (% de la cohorte). */
export type TrendPanel = { key: Metric; title: string };

/** Deux tailles : la vignette de la grille, et la version agrandie ouverte d'un clic. */
const SIZES = {
  small: { W: 320, H: 150, M: { top: 16, right: 8, bottom: 22, left: 40 }, labels: 3 },
  large: { W: 1000, H: 400, M: { top: 24, right: 12, bottom: 28, left: 52 }, labels: 14 },
} as const;
type Size = keyof typeof SIZES;
/** Au-delà de ce nombre de cohortes, la vue agrandie n'écrit plus la valeur au-dessus de chaque barre. */
const MAX_VALUE_LABELS = 20;

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => v / p <= s) ?? 10;
  return step * p;
}
const nfAxis = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const nfAxisPct = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** La cohorte est en cours tant que sa semaine / son mois n'est pas terminé : ses chiffres sont partiels. */
function isCurrent(start: string, granularity: "week" | "month", today: string): boolean {
  const d = new Date(`${start}T00:00:00Z`);
  if (granularity === "month") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10) > today;
}

/**
 * Évolution des cohortes en petits multiples : un graphique par étape, une barre par cohorte, chacun avec son
 * échelle. Le premier donne la taille des cohortes, les suivants le taux de l'étape (% de la cohorte), avec la
 * moyenne de la plage en pointillé (= ligne Total du tableau). La cohorte en cours, partielle, est en clair.
 * Un clic sur un graphique l'ouvre en grand (libellés de toutes les cohortes, valeurs au-dessus des barres).
 * Rendu serveur ; info-bulles natives par barre.
 */
export function CohortTrends({
  rows,
  panels,
  granularity,
  today,
  baseName,
  scope,
  channelRows,
}: {
  rows: CohortRow[];
  /** Mêmes cohortes, détaillées par canal d'acquisition (explication des alertes). */
  channelRows: ChannelCohortRow[];
  panels: TrendPanel[];
  granularity: "week" | "month";
  today: string;
  baseName: string;
  /** Rappel de la base dans le titre de la vue agrandie (« par date d'entrée du lead »). */
  scope: string;
}) {
  if (rows.length === 0) return <div className="card-empty">Aucune cohorte pour ces filtres.</div>;

  const current = rows.map((r) => isCurrent(r.start, granularity, today));
  const leads = rows.reduce((t, r) => t + r.leads, 0);

  const items = panels.map((p) => {
    const isCount = p.key === "leads";
    const avg = isCount ? leads / rows.length : leads > 0 ? rows.reduce((t, r) => t + r[p.key], 0) / leads : 0;
    const avgText = `moyenne ${isCount ? fmtInt(avg) : fmtPct(avg * 1000, 1000)}`;
    const props = { rows, panel: p, current, avg, baseName };
    return {
      key: p.key,
      title: p.title,
      aside: avgText,
      zoomTitle: `${p.title}, ${scope}.`,
      small: <TrendChart {...props} size="small" label={`${p.title} par cohorte, ${avgText}`} />,
      large: <TrendChart {...props} size="large" label={`${p.title} par cohorte, ${avgText}`} />,
    };
  });
  return (
    <>
      <CohortAlerts
        rows={rows}
        channelRows={channelRows}
        panels={panels}
        currentStarts={rows.filter((_, i) => current[i]).map((r) => r.start)}
        unitName={baseName.toLowerCase()}
      />
      <ChartZoomGroup items={items} />
    </>
  );
}

function TrendChart({
  rows,
  panel,
  current,
  avg,
  baseName,
  size,
  label,
}: {
  rows: CohortRow[];
  panel: TrendPanel;
  current: boolean[];
  avg: number;
  baseName: string;
  size: Size;
  label: string;
}) {
  const { W, H, M, labels } = SIZES[size];
  const n = rows.length;
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const base = M.top + ih;
  const band = iw / n;
  const gap = band > 6 ? (size === "large" ? 4 : 2) : 0;
  const bw = Math.max(1, band - gap);
  const x = (i: number) => M.left + i * band + gap / 2;
  const labelEvery = Math.max(1, Math.ceil(n / labels));
  const isCount = panel.key === "leads";
  const val = (r: CohortRow) => (isCount ? r.leads : r.leads > 0 ? r[panel.key] / r.leads : 0);
  const peak = Math.max(...rows.map(val));
  // Aucune valeur (ex. aucun repeater) : une échelle basse plutôt que 0 à 100 %.
  const max = peak > 0 ? niceMax(peak) : isCount ? 10 : 0.04;
  const y = (v: number) => base - (v / max) * ih;
  const fmtVal = (v: number) => (isCount ? fmtInt(v) : fmtPct(v * 1000, 1000));
  const axis = (v: number) => (isCount ? nfAxis.format(v) : `${nfAxisPct.format(v * 100)} %`);
  const ticks = size === "large" ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1];
  const unitName = baseName.toLowerCase();
  /** Info-bulle (lue par ChartZoomGroup) : cohorte, puis la valeur en % et en nombre, et l'écart à la moyenne. */
  const tip = (r: CohortRow, i: number, v: number) => {
    const head = `${r.label}${current[i] ? " · en cours" : ""}`;
    if (isCount) return `${head}\n${fmtInt(r.leads)} ${unitName}\nmoyenne ${fmtInt(avg)}`;
    const diff = (v - avg) * 100;
    const pts = `${diff >= 0 ? "+" : "−"}${nfAxisPct.format(Math.abs(diff))} pt${Math.abs(diff) >= 2 ? "s" : ""}`;
    return `${head}\n${panel.title} : ${fmtVal(v)}\n${fmtInt(r[panel.key])} sur ${fmtInt(r.leads)} ${unitName}\n${pts} par rapport à la moyenne (${fmtVal(avg)})`;
  };
  const valueLabels = size === "large" && n <= MAX_VALUE_LABELS && peak > 0;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="chart-svg">
      {ticks.map((k) => (
        <g key={k}>
          <line x1={M.left} x2={W - M.right} y1={base - k * ih} y2={base - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
          <text x={M.left - 6} y={base - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">
            {axis(k * max)}
          </text>
        </g>
      ))}
      {rows.map((r, i) => {
        const v = val(r);
        const h = Math.max(0, base - y(v));
        return (
          <g key={r.start} className="chart-hit" data-tip={tip(r, i, v)}>
            <rect x={M.left + i * band} y={M.top} width={band} height={ih} fill="transparent" />
            {h > 0 && (
              <rect
                x={x(i)}
                y={base - h}
                width={bw}
                height={h}
                rx={Math.min(size === "large" ? 4 : 2, bw / 2)}
                className={current[i] ? "chart-bar-current" : "chart-bar"}
              />
            )}
            {valueLabels && (
              <text x={x(i) + bw / 2} y={base - h - 6} className="chart-tick ct-value" textAnchor="middle">
                {fmtVal(v)}
              </text>
            )}
          </g>
        );
      })}
      {avg > 0 && <line x1={M.left} x2={W - M.right} y1={y(avg)} y2={y(avg)} className="chart-target" />}
      {rows.map((r, i) =>
        (i % labelEvery === 0 && n - 1 - i >= labelEvery) || i === n - 1 ? (
          <text
            key={r.start}
            x={Math.min(Math.max(x(i) + bw / 2, M.left + 26), W - M.right - 26)}
            y={H - 6}
            className="chart-tick"
            textAnchor="middle"
          >
            {r.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}
