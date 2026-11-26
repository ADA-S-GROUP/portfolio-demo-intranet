import Link from "next/link";
import { fmtInt, fmtPct } from "@/lib/format";

/**
 * Une part de l'anneau. `empty` = ce qui manque (champ vide, « à définir ») : dessinée en creux, sans couleur, pour
 * qu'un trou se voie. `href` = lien sur le libellé de la légende. `detail` = ce que la part regroupe (« Autres »),
 * dépliable sous la légende.
 */
export type Slice = {
  label: string;
  value: number;
  color: string;
  empty?: boolean;
  href?: string;
  detail?: { label: string; value: number }[];
};

/**
 * Anneau de répartition (part d'un total), légende chiffrée à côté (`compact` : en dessous, pour trois anneaux côte à
 * côte). Survol = info-bulle native.
 */
export function DonutChart({
  slices,
  centerLabel,
  ariaLabel = "Répartition des leads par canal",
  compact = false,
}: {
  slices: Slice[];
  centerLabel: string;
  ariaLabel?: string;
  compact?: boolean;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (total === 0) return <div className="card-empty">Aucun lead sur cette période.</div>;
  const R = 90;
  const r = 56;
  const C = 110;
  let angle = -Math.PI / 2;
  const gap = slices.filter((s) => s.value > 0).length > 1 ? 0.012 : 0;

  const arc = (a0: number, a1: number) => {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad: number, a: number) => `${C + rad * Math.cos(a)},${C + rad * Math.sin(a)}`;
    return `M${p(R, a0)} A${R},${R} 0 ${large} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${large} 0 ${p(r, a0)} Z`;
  };

  return (
    <div className={compact ? "donut donut-compact" : "donut"}>
      <svg viewBox="0 0 220 220" role="img" aria-label={ariaLabel} className="donut-svg">
        {slices.map((s) => {
          if (s.value <= 0) return null;
          const a0 = angle;
          const a1 = angle + (s.value / total) * Math.PI * 2;
          angle = a1;
          const path = s.value === total ? null : arc(a0 + gap / 2, a1 - gap / 2);
          const cls = s.empty ? "donut-slice donut-slice-empty" : "donut-slice";
          return (
            <g key={s.label} className={cls}>
              {path ? (
                <path d={path} fill={s.color} />
              ) : (
                <circle cx={C} cy={C} r={(R + r) / 2} fill="none" stroke={s.color} strokeWidth={R - r} />
              )}
              <title>{`${s.label} : ${fmtInt(s.value)} leads (${fmtPct(s.value, total)})`}</title>
            </g>
          );
        })}
        <text x={C} y={C - 4} textAnchor="middle" className="donut-total">{fmtInt(total)}</text>
        <text x={C} y={C + 16} textAnchor="middle" className="donut-caption">{centerLabel}</text>
      </svg>
      <ul className="donut-legend">
        {slices.map((s) => (
          <li key={s.label} className={s.empty ? "donut-legend-empty" : undefined}>
            <i className={s.empty ? "key key-empty" : "key"} style={{ background: s.color }} />
            <span className="donut-legend-label">
              {s.href ? <Link href={s.href} scroll={false}>{s.label} →</Link> : s.label}
            </span>
            <span className="donut-legend-value">{fmtInt(s.value)}</span>
            <span className="donut-legend-pct">{fmtPct(s.value, total)}</span>
            {s.detail && s.detail.length > 0 && (
              <details className="donut-legend-detail">
                <summary>Détail ({s.detail.length} valeurs)</summary>
                <ul>
                  {s.detail.map((d) => (
                    <li key={d.label}>
                      <span>{d.label}</span>
                      <span className="donut-legend-value">{fmtInt(d.value)}</span>
                      <span className="donut-legend-pct">{fmtPct(d.value, total)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
