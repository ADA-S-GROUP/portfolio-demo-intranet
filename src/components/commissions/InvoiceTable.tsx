"use client";

import { useMemo, useState, useTransition, type ChangeEvent, type FocusEvent } from "react";
import { addInvoice, deleteInvoice, updateInvoice, type InvoiceInput } from "@/app/(app)/dashboards/commissions/actions";
import { INVOICE_KINDS, INVOICE_STATUSES, ttc } from "@/lib/commissions";
import { parseAmount } from "@/lib/levees";

export type InvoiceRow = {
  id: string;
  prestataireId: string;
  invoiceNumber: string | null;
  issuedOn: string;
  kind: string;
  operationId: string | null;
  operationName: string | null;
  kycUntil: string | null;
  amountHt: number;
  vatRate: number;
  status: string;
  baseAmount: number | null;
  comment: string | null;
  updatedAt: string;
};

type Option = { id: string; name: string };
type PrestataireOption = Option & { vatRate: number; active: boolean };
type Draft = Record<keyof InvoiceInput, string>;

const nf = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const show = (v: number | null) => (v == null ? "" : nf.format(v));
const showVat = (r: number) => (r * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const num = (s: string) => {
  const n = parseAmount(s);
  return typeof n === "number" ? n : null;
};
const today = () => new Date().toISOString().slice(0, 10);

const EMPTY: Draft = {
  prestataireId: "", invoiceNumber: "", issuedOn: "", kind: "fixe", operationId: "", kycUntil: "",
  amountHt: "", vatRate: "", status: "envoyee", baseAmount: "", comment: "",
};

const Trash = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * Suivi des factures des prestataires (reprise de l'onglet « Suivi » de l'Excel). Chaque cellule s'enregistre en
 * quittant le champ (listes : au changement) ; la première ligne sert à saisir une facture, préremplie quand on
 * arrive du calculateur. Filtres et totaux sur les lignes affichées.
 */
export function InvoiceTable({
  rows,
  prestataires,
  operations,
  prefill,
}: {
  rows: InvoiceRow[];
  prestataires: PrestataireOption[];
  operations: Option[];
  prefill: Partial<Draft> | null;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => ({ ...EMPTY, issuedOn: today(), ...prefill }));
  const [fP, setFP] = useState("");
  const [fS, setFS] = useState("");
  const [fK, setFK] = useState("");
  const names = useMemo(() => new Map(prestataires.map((p) => [p.id, p.name])), [prestataires]);

  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
      if (!r.error) after?.();
    });

  const save = (row: InvoiceRow, field: keyof InvoiceInput, value: string, before: string) => {
    if (value === before) return;
    run(() => updateInvoice(row.id, { [field]: value }));
  };

  const add = () => run(() => addInvoice(draft), () => setDraft({ ...EMPTY, issuedOn: today() }));

  const pickPrestataire = (id: string) => {
    const p = prestataires.find((x) => x.id === id);
    setDraft({ ...draft, prestataireId: id, vatRate: draft.vatRate || (p ? showVat(p.vatRate) : "") });
  };

  const shown = rows.filter((r) => (!fP || r.prestataireId === fP) && (!fS || r.status === fS) && (!fK || r.kind === fK));
  const sumHt = shown.reduce((s, r) => s + r.amountHt, 0);
  const sumTtc = shown.reduce((s, r) => s + ttc(r.amountHt, r.vatRate), 0);
  const pendingTtc = shown.filter((r) => r.status === "envoyee").reduce((s, r) => s + ttc(r.amountHt, r.vatRate), 0);

  /** Cellule « Opération / KYC arrêtés au » : contrôlée pour la saisie, enregistrée au changement pour une ligne. */
  const objectCell = (kind: string, op: string, until: string, label: string, onOp: (v: string) => void, onUntil: (v: string) => void, draftMode: boolean) =>
    kind === "op" ? (
      <select className="entry-input cm-select cm-op" {...(draftMode ? { value: op } : { defaultValue: op })} aria-label={`${label} : opération`} onChange={(e) => onOp(e.target.value)}>
        <option value="">Opération…</option>
        {operations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    ) : kind === "kyc" ? (
      <input
        type="date"
        className="entry-input cm-date"
        {...(draftMode ? { value: until, onChange: (e: ChangeEvent<HTMLInputElement>) => onUntil(e.target.value) } : { defaultValue: until, onBlur: (e: FocusEvent<HTMLInputElement>) => onUntil(e.target.value) })}
        title="KYC des semaines terminées avant cette date"
        aria-label={`${label} : KYC arrêtés au`}
      />
    ) : (
      <span className="cm-muted">—</span>
    );

  return (
    <div className="entry">
      <div className="cm-filters">
        <label className="filter">
          <span>Prestataire</span>
          <select value={fP} onChange={(e) => setFP(e.target.value)}>
            <option value="">Tous</option>
            {prestataires.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="filter">
          <span>Type</span>
          <select value={fK} onChange={(e) => setFK(e.target.value)}>
            <option value="">Tous</option>
            {Object.entries(INVOICE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="filter">
          <span>Statut</span>
          <select value={fS} onChange={(e) => setFS(e.target.value)}>
            <option value="">Tous</option>
            {Object.entries(INVOICE_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <p className="cm-filters-sum">
          {shown.length} facture{shown.length > 1 ? "s" : ""} · {nf.format(sumHt)} € HT · {nf.format(sumTtc)} € TTC
          <br />
          <strong>En attente de paiement : {nf.format(pendingTtc)} € TTC</strong>
        </p>
      </div>
      <div className="table-scroll">
        <table className="table table-compact entry-table cm-invoices">
          <thead>
            <tr>
              <th>Date</th>
              <th>Prestataire</th>
              <th>N°</th>
              <th>Type</th>
              <th>Opération / KYC au</th>
              <th className="num">HT</th>
              <th className="num">TVA</th>
              <th className="num">TTC</th>
              <th>Statut</th>
              <th>Commentaire</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            <tr className="entry-new" id="nouvelle">
              <td><input type="date" className="entry-input cm-date" value={draft.issuedOn} aria-label="Nouvelle facture : date" onChange={(e) => setDraft({ ...draft, issuedOn: e.target.value })} /></td>
              <td>
                <select className="entry-input cm-select cm-who" value={draft.prestataireId} aria-label="Nouvelle facture : prestataire" onChange={(e) => pickPrestataire(e.target.value)}>
                  <option value="">Prestataire…</option>
                  {prestataires.filter((p) => p.active || p.id === draft.prestataireId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </td>
              <td><input className="entry-input cm-short" value={draft.invoiceNumber} placeholder="N°" aria-label="Nouvelle facture : numéro" onChange={(e) => setDraft({ ...draft, invoiceNumber: e.target.value })} /></td>
              <td>
                <select className="entry-input cm-select cm-kind" value={draft.kind} aria-label="Nouvelle facture : type" onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                  {Object.entries(INVOICE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </td>
              <td>{objectCell(draft.kind, draft.operationId, draft.kycUntil, "Nouvelle facture", (v) => setDraft({ ...draft, operationId: v }), (v) => setDraft({ ...draft, kycUntil: v }), true)}</td>
              <td><input className="entry-input entry-num" value={draft.amountHt} placeholder="HT" inputMode="decimal" aria-label="Nouvelle facture : montant HT" onChange={(e) => setDraft({ ...draft, amountHt: e.target.value })} /></td>
              <td><input className="entry-input entry-num cm-vat" value={draft.vatRate} placeholder="0" inputMode="decimal" aria-label="Nouvelle facture : TVA en %" onChange={(e) => setDraft({ ...draft, vatRate: e.target.value })} /></td>
              <td className="num entry-computed">{num(draft.amountHt) == null ? "" : nf.format(ttc(num(draft.amountHt)!, (num(draft.vatRate) ?? 0) / 100))}</td>
              <td>
                <select className="entry-input cm-select cm-status" value={draft.status} aria-label="Nouvelle facture : statut" onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                  {Object.entries(INVOICE_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </td>
              <td><input className="entry-input entry-note" value={draft.comment} placeholder="Commentaire" aria-label="Nouvelle facture : commentaire" onChange={(e) => setDraft({ ...draft, comment: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} /></td>
              <td className="num"><button type="button" className="btn-secondary" disabled={pending} onClick={add}>Ajouter</button></td>
            </tr>
            {shown.map((r) => (
              <tr key={`${r.id}-${r.updatedAt}`} className={r.status === "payee" ? "cm-paid" : undefined}>
                <td><input type="date" className="entry-input cm-date" defaultValue={r.issuedOn} aria-label="Date" onBlur={(e) => e.target.value && save(r, "issuedOn", e.target.value, r.issuedOn)} /></td>
                <td>
                  <select className="entry-input cm-select cm-who" defaultValue={r.prestataireId} aria-label="Prestataire" onChange={(e) => save(r, "prestataireId", e.target.value, r.prestataireId)}>
                    {prestataires.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </td>
                <td><input className="entry-input cm-short" defaultValue={r.invoiceNumber ?? ""} aria-label="Numéro de facture" onBlur={(e) => save(r, "invoiceNumber", e.target.value.trim(), r.invoiceNumber ?? "")} /></td>
                <td>
                  <select className="entry-input cm-select cm-kind" defaultValue={r.kind} aria-label="Type" onChange={(e) => save(r, "kind", e.target.value, r.kind)}>
                    {Object.entries(INVOICE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </td>
                <td>
                  {objectCell(
                    r.kind,
                    r.operationId ?? "",
                    r.kycUntil ?? "",
                    names.get(r.prestataireId) ?? "Facture",
                    (v) => save(r, "operationId", v, r.operationId ?? ""),
                    (v) => save(r, "kycUntil", v, r.kycUntil ?? ""),
                    false,
                  )}
                  {r.baseAmount != null && (
                    <span className="cm-base" title="Base retenue par le calculateur au moment de la saisie">
                      base : {r.kind === "kyc" ? `${nf.format(r.baseAmount).replace(",00", "")} KYC` : `${nf.format(r.baseAmount)} €`}
                    </span>
                  )}
                </td>
                <td><input className="entry-input entry-num" defaultValue={show(r.amountHt)} inputMode="decimal" aria-label="Montant HT" onBlur={(e) => save(r, "amountHt", e.target.value.trim(), show(r.amountHt))} /></td>
                <td><input className="entry-input entry-num cm-vat" defaultValue={showVat(r.vatRate)} inputMode="decimal" aria-label="TVA en %" onBlur={(e) => save(r, "vatRate", e.target.value.trim(), showVat(r.vatRate))} /></td>
                <td className="num entry-computed">{nf.format(ttc(r.amountHt, r.vatRate))}</td>
                <td>
                  <select className={r.status === "payee" ? "entry-input cm-select cm-status cm-status-paid" : "entry-input cm-select cm-status cm-status-sent"} defaultValue={r.status} aria-label="Statut" onChange={(e) => save(r, "status", e.target.value, r.status)}>
                    {Object.entries(INVOICE_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </td>
                <td><input className="entry-input entry-note" defaultValue={r.comment ?? ""} aria-label="Commentaire" onBlur={(e) => save(r, "comment", e.target.value.trim(), r.comment ?? "")} /></td>
                <td className="num">
                  <button
                    type="button"
                    className="entry-trash"
                    title="Supprimer la facture"
                    aria-label="Supprimer la facture"
                    disabled={pending}
                    onClick={() => confirm(`Supprimer la facture de ${names.get(r.prestataireId) ?? "ce prestataire"} (${nf.format(r.amountHt)} € HT) ?`) && run(() => deleteInvoice(r.id))}
                  >
                    <Trash />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="msg msg-error" role="alert">{error}</p>}
    </div>
  );
}
