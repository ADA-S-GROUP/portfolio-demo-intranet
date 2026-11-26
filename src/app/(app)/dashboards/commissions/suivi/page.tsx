import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { CommissionTabs } from "@/components/commissions/CommissionTabs";
import { InvoiceTable } from "@/components/commissions/InvoiceTable";
import { PrestataireTable } from "@/components/commissions/PrestataireTable";
import { INVOICE_KINDS, INVOICE_STATUSES, isInvoiceKind, ttc } from "@/lib/commissions";
import { fmtEurCents } from "@/lib/format";
import type { SearchParams } from "@/lib/filters";
import { getCommissionOperations, getCommissionScope, getInvoices, getPrestataires, getWorkspaceMembers, type Invoice } from "@/lib/queries/commissions";

export const metadata = { title: "Suivi des factures — Portail Démo" };

const BASE = "/dashboards/commissions/suivi";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Commissions › Suivi des factures : les factures des prestataires (reprise de l'onglet « Suivi » de l'Excel) et la
 * liste des prestataires. `nouvelle=1` dans l'URL = facture préremplie depuis le calculateur. Saisie réservée aux
 * admins ; les autres voient les factures en lecture (les leurs seulement si la restriction est cochée).
 */
export default async function SuiviPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, scoped } = await requireView("/dashboards/commissions");
  const scope = await getCommissionScope(user.email, scoped);
  const sp = await searchParams;
  if (user.role !== "admin") {
    const [invoices, prestataires] = await Promise.all([getInvoices(scope), getPrestataires(scope)]);
    return (
      <section>
        <span className="eyebrow">Tableaux de bord</span>
        <h1>{scoped ? "Vos commissions." : "Commissions des prestataires."}</h1>
        <p className="subtitle">Les factures, envoyées puis payées. Le calculateur les rapproche des commissions dues.</p>
        <DashboardTabs current="/dashboards/commissions" />
        <CommissionTabs current={BASE} scoped={scoped} />
        <h2 className="section-title">{scoped ? "Vos factures." : "Suivi des factures."}</h2>
        <p className="section-text">Une ligne par facture. Pour en ajouter ou en corriger une, adressez-vous à un admin.</p>
        <InvoiceList rows={invoices} names={new Map(prestataires.map((p) => [p.id, p.name]))} />
      </section>
    );
  }
  const [invoices, prestataires, operations, members] = await Promise.all([getInvoices(scope), getPrestataires(scope), getCommissionOperations(), getWorkspaceMembers()]);
  const kind = one(sp.type);
  const prefill =
    one(sp.nouvelle) === "1"
      ? {
          prestataireId: one(sp.p),
          kind: isInvoiceKind(kind) ? kind : "fixe",
          operationId: one(sp.op),
          kycUntil: one(sp.au),
          amountHt: one(sp.ht),
          vatRate: one(sp.tva),
          baseAmount: one(sp.base),
          comment: one(sp.com),
        }
      : null;

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Commissions des prestataires.</h1>
      <p className="subtitle">Les factures des prestataires, envoyées puis payées. Le calculateur les rapproche des commissions dues.</p>
      <DashboardTabs current="/dashboards/commissions" />
      <CommissionTabs current={BASE} />

      <h2 className="section-title">Suivi des factures.</h2>
      <p className="section-text">
        Une ligne par facture. Une commission OP est rattachée à son opération, une commission KYC à la date où les KYC
        ont été arrêtés (semaines terminées avant cette date) : c&apos;est ce qui permet le rapprochement avec le calculateur.
        {prefill && " La première ligne est préremplie depuis le calculateur : vérifiez, complétez le numéro de facture, puis « Ajouter »."}
      </p>
      <InvoiceTable
        rows={invoices}
        prestataires={prestataires.map((p) => ({ id: p.id, name: p.name, vatRate: p.vatRate, active: p.active }))}
        operations={operations.map((o) => ({ id: o.id, name: o.name }))}
        prefill={prefill}
      />

      <h2 className="section-title">Prestataires.</h2>
      <p className="section-text">
        Pour qu&apos;un prestataire apparaisse au calculateur, rattachez-le à son utilisateur Attio : celui qui est saisi
        comme conseiller sur les souscriptions et les fiches People. Le taux de TVA est proposé sur ses nouvelles factures.
      </p>
      <PrestataireTable rows={prestataires} members={members} />
    </section>
  );
}

const frDate = (d: string) => d.split("-").reverse().join("/");

/** Factures en lecture seule (non-admins). */
function InvoiceList({ rows, names }: { rows: Invoice[]; names: Map<string, string> }) {
  if (rows.length === 0) return <div className="card-empty">Aucune facture enregistrée.</div>;
  const pending = rows.filter((r) => r.status === "envoyee").reduce((s, r) => s + ttc(r.amountHt, r.vatRate), 0);
  return (
    <>
      <p className="cm-filters-sum">
        {rows.length} facture{rows.length > 1 ? "s" : ""} · {fmtEurCents(rows.reduce((s, r) => s + r.amountHt, 0))} HT
        <br />
        <strong>En attente de paiement : {fmtEurCents(pending)} TTC</strong>
      </p>
      <div className="table-scroll">
        <table className="table table-compact cm-invoices">
          <thead>
            <tr><th>Date</th><th>Prestataire</th><th>N°</th><th>Type</th><th>Opération / KYC au</th><th className="num">HT</th><th className="num">TTC</th><th>Statut</th><th>Commentaire</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.status === "payee" ? "cm-paid" : undefined}>
                <td>{frDate(r.issuedOn)}</td>
                <td>{names.get(r.prestataireId) ?? "—"}</td>
                <td>{r.invoiceNumber ?? "—"}</td>
                <td>{INVOICE_KINDS[r.kind as keyof typeof INVOICE_KINDS] ?? r.kind}</td>
                <td>{r.kind === "op" ? (r.operationName ?? "—") : r.kind === "kyc" && r.kycUntil ? frDate(r.kycUntil) : "—"}</td>
                <td className="num">{fmtEurCents(r.amountHt)}</td>
                <td className="num">{fmtEurCents(ttc(r.amountHt, r.vatRate))}</td>
                <td>{INVOICE_STATUSES[r.status as keyof typeof INVOICE_STATUSES] ?? r.status}</td>
                <td>{r.comment ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
