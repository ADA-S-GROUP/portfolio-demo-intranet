import { fmtEur, fmtInt } from "@/lib/format";

/**
 * Montant à l'euro près, lisible d'un coup d'œil : millions et milliers en plein, les trois derniers chiffres
 * (centaines, dizaines, unités) estompés. « 1 064 322 € » se lit « 1 064 » comme un montant en k€, sans perdre l'exact.
 * Sous 10 000 €, affiché tel quel.
 */
export function Amount({ value }: { value: number }) {
  if (Math.abs(Math.round(value)) < 10_000) return <span className="amt">{fmtEur(value)}</span>;
  const s = fmtInt(value);
  const cut = s.length - 3;
  return (
    <span className="amt">
      {s.slice(0, cut)}
      <span className="amt-lo">{s.slice(cut)}</span>
      {" €"}
    </span>
  );
}
