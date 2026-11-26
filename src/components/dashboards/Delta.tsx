const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0, signDisplay: "always" });

/**
 * Comparaison d'un chiffre à la période de référence, affichée en petit à droite du chiffre :
 * flèche (sens de l'évolution), valeur de référence, écart en % entre parenthèses.
 * Vert = mieux, rouge = moins bien ; `lowerIsBetter` inverse les couleurs (coûts), `neutral` les retire (dépense).
 */
export function Delta({
  cur,
  prev,
  fmt,
  label,
  lowerIsBetter = false,
  neutral = false,
}: {
  cur: number | null;
  prev: number | null | undefined;
  fmt: (n: number) => string;
  /** Période de référence, pour l'info-bulle (« août 2026 »). */
  label: string;
  lowerIsBetter?: boolean;
  neutral?: boolean;
}) {
  if (prev === undefined || (prev === null && cur === null)) return null;
  if (prev === null || cur === null) {
    return <span className="delta delta-flat" title={`${label} : non calculable`}>vs –</span>;
  }
  const diff = cur - prev;
  const dir = Math.abs(diff) < 1e-9 ? "flat" : diff > 0 ? "up" : "down";
  const good = dir === "flat" || neutral ? null : (dir === "up") !== lowerIsBetter;
  const pct = prev !== 0 ? `${nf0.format((100 * diff) / Math.abs(prev))} %` : dir === "flat" ? "=" : "nouveau";
  return (
    <span
      className={`delta ${good === null ? "delta-flat" : good ? "delta-good" : "delta-bad"}`}
      title={`${label} : ${fmt(prev)}`}
    >
      <span aria-hidden="true">{dir === "up" ? "▲" : dir === "down" ? "▼" : "="}</span> {fmt(prev)}{" "}
      <span className="delta-pct">({pct})</span>
    </span>
  );
}
