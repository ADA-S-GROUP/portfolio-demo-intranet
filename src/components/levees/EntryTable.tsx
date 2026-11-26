"use client";

import { useState, useTransition } from "react";
import { addEntry, deleteEntry, updateEntry, type EntryInput } from "@/app/(app)/dashboards/levees/actions";
import { ENTRY_KINDS, parseAmount, type EntryField, type EntryKind } from "@/lib/levees";

export type EntryRow = {
  id: string;
  account: string;
  expectedAmount: number | null;
  receivedAmount: number | null;
  refundAmount: number | null;
  flag: boolean;
  note: string | null;
  updatedAt: string;
};

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const show = (v: number | null) => (v == null ? "" : nf.format(v));
const isAmount = (f: EntryField) => f === "expectedAmount" || f === "receivedAmount" || f === "refundAmount";
const num = (s: string) => {
  const n = parseAmount(s);
  return typeof n === "number" ? n : null;
};

/** Valeur calculée affichée à droite : reste dû (paiement partiel) ou écart (erreur de paiement). */
function computed(kind: EntryKind, expected: number | null, received: number | null): string {
  if (expected == null || received == null) return "";
  if (kind === "partiel") return `${nf.format(expected - received)} €`;
  if (kind === "erreur") {
    const d = received - expected;
    return d === 0 ? "0 €" : `${d > 0 ? "+" : ""}${nf.format(d)} €`;
  }
  return "";
}
const COMPUTED_LABEL: Partial<Record<EntryKind, string>> = { partiel: "Reste dû", erreur: "Écart" };

/**
 * Tableau de suivi saisi à la main (erreurs de paiement, paiements partiels, liste d'attente).
 * Chaque cellule s'enregistre en quittant le champ ; la dernière ligne sert à ajouter une entrée.
 */
export function EntryTable({ operationId, kind, rows }: { operationId: string; kind: EntryKind; rows: EntryRow[] }) {
  const def = ENTRY_KINDS[kind];
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const computedLabel = COMPUTED_LABEL[kind];

  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
    });

  const save = (row: EntryRow, field: EntryField, value: string | boolean) => {
    const before = field === "flag" ? row.flag : isAmount(field) ? show(row[field] as number | null) : (row[field] ?? "");
    if (value === before) return;
    run(() => updateEntry(row.id, { [field]: value } as EntryInput));
  };

  const add = () => {
    const input: EntryInput = {};
    for (const c of def.columns) {
      const v = draft[c.field];
      if (v === undefined) continue;
      if (c.field === "flag") input.flag = Boolean(v);
      else input[c.field] = String(v);
    }
    run(async () => {
      const r = await addEntry(operationId, kind, input);
      if (!r.error) setDraft({});
      return r;
    });
  };

  const totalExpected = rows.reduce((s, r) => s + (r.expectedAmount ?? 0), 0);

  return (
    <div className="entry">
      <div className="table-scroll">
        <table className="table table-compact entry-table">
          <thead>
            <tr>
              {def.columns.map((c) => (
                <th key={c.field} className={isAmount(c.field) ? "num" : c.field === "flag" ? "entry-flag" : undefined}>{c.label}</th>
              ))}
              {computedLabel && <th className="num">{computedLabel}</th>}
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.id}-${r.updatedAt}`} className={r.flag && kind === "erreur" ? "entry-done" : undefined}>
                {def.columns.map((c) => (
                  <td key={c.field} className={c.field === "flag" ? "entry-flag" : undefined}>
                    {c.field === "flag" ? (
                      <input type="checkbox" defaultChecked={r.flag} aria-label={c.label} onChange={(e) => save(r, "flag", e.target.checked)} />
                    ) : (
                      <input
                        className={isAmount(c.field) ? "entry-input entry-num" : c.field === "note" ? "entry-input entry-note" : "entry-input"}
                        defaultValue={isAmount(c.field) ? show(r[c.field] as number | null) : ((r[c.field] as string | null) ?? "")}
                        inputMode={isAmount(c.field) ? "decimal" : undefined}
                        aria-label={c.label}
                        onBlur={(e) => save(r, c.field, e.target.value.trim())}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      />
                    )}
                  </td>
                ))}
                {computedLabel && <td className="num entry-computed">{computed(kind, r.expectedAmount, r.receivedAmount)}</td>}
                <td className="num">
                  <button
                    type="button"
                    className="entry-trash"
                    title="Supprimer la ligne"
                    aria-label={`Supprimer la ligne ${r.account}`}
                    disabled={pending}
                    onClick={() => confirm(`Supprimer la ligne « ${r.account} » ?`) && run(() => deleteEntry(r.id))}
                  >
                    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </td>
              </tr>
            ))}
            <tr className="entry-new">
              {def.columns.map((c, i) => (
                <td key={c.field} className={c.field === "flag" ? "entry-flag" : undefined}>
                  {c.field === "flag" ? (
                    <input type="checkbox" checked={Boolean(draft.flag)} aria-label={c.label} onChange={(e) => setDraft({ ...draft, flag: e.target.checked })} />
                  ) : (
                    <input
                      className={isAmount(c.field) ? "entry-input entry-num" : c.field === "note" ? "entry-input entry-note" : "entry-input"}
                      value={String(draft[c.field] ?? "")}
                      placeholder={i === 0 ? "Nouvelle ligne…" : c.label}
                      inputMode={isAmount(c.field) ? "decimal" : undefined}
                      aria-label={`Nouvelle ligne : ${c.label}`}
                      onChange={(e) => setDraft({ ...draft, [c.field]: e.target.value })}
                      onKeyDown={(e) => e.key === "Enter" && add()}
                    />
                  )}
                </td>
              ))}
              {computedLabel && (
                <td className="num entry-computed">
                  {computed(kind, num(String(draft.expectedAmount ?? "")), num(String(draft.receivedAmount ?? "")))}
                </td>
              )}
              <td className="num">
                <button type="button" className="btn-secondary" disabled={pending} onClick={add}>Ajouter</button>
              </td>
            </tr>
          </tbody>
          {rows.length > 1 && kind === "partiel" && (
            <tfoot>
              <tr>
                <td>{rows.length} lignes</td>
                <td className="num">{nf.format(totalExpected)} €</td>
                <td className="num">{nf.format(rows.reduce((s, r) => s + (r.receivedAmount ?? 0), 0))} €</td>
                <td />
                <td className="num">{nf.format(rows.reduce((s, r) => s + ((r.expectedAmount ?? 0) - (r.receivedAmount ?? 0)), 0))} €</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {error && <p className="msg msg-error" role="alert">{error}</p>}
    </div>
  );
}
