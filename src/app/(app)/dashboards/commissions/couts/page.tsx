import { redirect } from "next/navigation";
import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { CommissionTabs } from "@/components/commissions/CommissionTabs";
import { CostCharts, cumulate, type CostMonth } from "@/components/commissions/CostCharts";
import { isFixedCost, ttc } from "@/lib/commissions";
import { fmtEur, fmtEurCompact } from "@/lib/format";
import { getInvoices, getMonthlyCollected } from "@/lib/queries/commissions";

export const metadata = { title: "Coûts des prestataires — Portail Démo" };

const BASE = "/dashboards/commissions/couts";

/** Mois AAAA-MM de `from` à `to` inclus. */
function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const pct = (v: number | null | undefined) => (v == null ? "–" : `${(v * 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`);

/**
 * Commissions › Coûts (fermé quand chacun ne voit que ses commissions) : coûts des prestataires (factures HT, au mois de leur émission) face à la collecte
 * (« Collecté »), en cumulé depuis le premier mois, comme le graphique de l'Excel.
 */
export default async function CoutsPage() {
  // Vue globale : fermée quand chacun ne voit que ses commissions
  const { scoped } = await requireView("/dashboards/commissions");
  if (scoped) redirect("/dashboards/commissions");
  const [invoices, collected] = await Promise.all([getInvoices("all"), getMonthlyCollected()]);
  const byMonth = new Map<string, CostMonth>();
  const get = (month: string) => {
    let m = byMonth.get(month);
    if (!m) byMonth.set(month, (m = { month, fixed: 0, variable: 0, collected: 0 }));
    return m;
  };
  for (const i of invoices) {
    const m = get(i.issuedOn.slice(0, 7));
    if (isFixedCost(i.kind)) m.fixed += i.amountHt;
    else m.variable += i.amountHt;
  }
  for (const c of collected) get(c.month).collected += c.amount;
  const keys = [...byMonth.keys()].sort();
  const months = keys.length ? monthRange(keys[0], keys[keys.length - 1]).map((k) => get(k)) : [];
  const last = cumulate(months).at(-1);
  const pendingTtc = invoices.filter((i) => i.status === "envoyee").reduce((s, i) => s + ttc(i.amountHt, i.vatRate), 0);

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Commissions des prestataires.</h1>
      <p className="subtitle">Ce que coûtent les prestataires, rapporté à ce qui a été collecté.</p>
      <DashboardTabs current="/dashboards/commissions" />
      <CommissionTabs current={BASE} />

      <div className="dh-kpis">
        <div className="kpi-card">
          <span className="kpi-label">Coûts depuis le début</span>
          <span className="kpi-value">{fmtEurCompact((last?.fixed ?? 0) + (last?.variable ?? 0))}</span>
          <span className="kpi-sub">HT · fixes {fmtEur(last?.fixed ?? 0)}, variables {fmtEur(last?.variable ?? 0)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Coût / collecte</span>
          <span className="kpi-value">{pct(last?.ratio)}</span>
          <span className="kpi-sub">pour {fmtEurCompact(last?.collected ?? 0)} collectés</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Fixes / collecte</span>
          <span className="kpi-value">{pct(last?.ratioFixed)}</span>
          <span className="kpi-sub">hors commissions</span>
        </div>
        <div className={pendingTtc > 0 ? "kpi-card dh-alert" : "kpi-card"}>
          <span className="kpi-label">Factures en attente</span>
          <span className="kpi-value">{fmtEurCompact(pendingTtc)}</span>
          <span className="kpi-sub">TTC, factures envoyées non payées</span>
        </div>
      </div>

      <h2 className="section-title">Coûts et collecte, mois par mois.</h2>
      <p className="section-text">Coûts = factures HT du suivi, au mois de leur émission. Collecte = souscriptions payées, au mois du paiement.</p>
      <CostCharts months={months} />
    </section>
  );
}
