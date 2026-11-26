/** Barre de progression vers un palier (or, verte une fois le palier atteint). */
export function Progress({ value, max }: { value: number; max: number }) {
  const w = Math.min(100, (100 * value) / max);
  return (
    <span className={`sl-progress${value >= max ? " sl-progress-done" : ""}`} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <span style={{ width: `${w}%` }} />
    </span>
  );
}
