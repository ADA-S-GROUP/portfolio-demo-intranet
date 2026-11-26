"use client";

import { useState, useTransition } from "react";
import { addPrestataire, deletePrestataire, updatePrestataire, type PrestataireInput } from "@/app/(app)/dashboards/commissions/actions";
import { COMMISSION_ENTITIES } from "@/lib/commissions";

export type PrestataireRow = { id: string; name: string; memberId: string | null; entity: string; vatRate: number; active: boolean };

const showVat = (r: number) => (r * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const EMPTY = { name: "", memberId: "", entity: "micro", vatRate: "0" };

/**
 * Prestataires facturés : le nom tel qu'il apparaît dans le suivi, l'utilisateur Attio qui porte ses commissions
 * (closer des souscriptions, conseiller des fiches), le statut et le taux de TVA proposés sur ses factures.
 */
export function PrestataireTable({ rows, members }: { rows: PrestataireRow[]; members: { value: string; label: string }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(EMPTY);

  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
      if (!r.error) after?.();
    });
  const save = (id: string, input: PrestataireInput) => run(() => updatePrestataire(id, input));

  const memberSelect = (value: string, onChange: (v: string) => void, label: string, controlled: boolean) => (
    <select className="entry-input cm-select" {...(controlled ? { value } : { defaultValue: value })} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pas de commission</option>
      {members.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
    </select>
  );
  const entitySelect = (value: string, onChange: (v: string) => void, label: string, controlled: boolean) => (
    <select className="entry-input cm-select" {...(controlled ? { value } : { defaultValue: value })} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(COMMISSION_ENTITIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );

  return (
    <div className="entry">
      <div className="table-scroll">
        <table className="table table-compact entry-table">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Commissions de l&apos;utilisateur Attio</th>
              <th>Statut</th>
              <th className="num">TVA %</th>
              <th className="entry-flag">Actif</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.id}-${r.name}-${r.memberId}-${r.entity}-${r.vatRate}-${r.active}`}>
                <td><input className="entry-input" defaultValue={r.name} aria-label="Nom" onBlur={(e) => e.target.value.trim() !== r.name && save(r.id, { name: e.target.value })} /></td>
                <td>{memberSelect(r.memberId ?? "", (v) => save(r.id, { memberId: v }), `Utilisateur Attio de ${r.name}`, false)}</td>
                <td>{entitySelect(r.entity, (v) => save(r.id, { entity: v }), `Statut de ${r.name}`, false)}</td>
                <td><input className="entry-input entry-num cm-vat" defaultValue={showVat(r.vatRate)} inputMode="decimal" aria-label={`TVA de ${r.name}`} onBlur={(e) => e.target.value.trim() !== showVat(r.vatRate) && save(r.id, { vatRate: e.target.value })} /></td>
                <td className="entry-flag"><input type="checkbox" defaultChecked={r.active} aria-label={`${r.name} actif`} onChange={(e) => save(r.id, { active: e.target.checked })} /></td>
                <td className="num">
                  <button type="button" className="entry-trash" title="Supprimer" aria-label={`Supprimer ${r.name}`} disabled={pending} onClick={() => confirm(`Supprimer ${r.name} ?`) && run(() => deletePrestataire(r.id))}>
                    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </td>
              </tr>
            ))}
            <tr className="entry-new">
              <td><input className="entry-input" value={draft.name} placeholder="Nouveau prestataire…" aria-label="Nouveau prestataire : nom" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></td>
              <td>{memberSelect(draft.memberId, (v) => setDraft({ ...draft, memberId: v }), "Nouveau prestataire : utilisateur Attio", true)}</td>
              <td>{entitySelect(draft.entity, (v) => setDraft({ ...draft, entity: v, vatRate: v === "micro" ? "0" : "20" }), "Nouveau prestataire : statut", true)}</td>
              <td><input className="entry-input entry-num cm-vat" value={draft.vatRate} inputMode="decimal" aria-label="Nouveau prestataire : TVA en %" onChange={(e) => setDraft({ ...draft, vatRate: e.target.value })} /></td>
              <td />
              <td className="num"><button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => addPrestataire(draft), () => setDraft(EMPTY))}>Ajouter</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      {error && <p className="msg msg-error" role="alert">{error}</p>}
    </div>
  );
}
