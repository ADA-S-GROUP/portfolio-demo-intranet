import { requireView } from "@/lib/auth/views";
import { CumulativeChart } from "@/components/charts/CumulativeChart";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { Progress } from "@/components/sales/Progress";
import { SalesTabs } from "@/components/sales/SalesTabs";
import { ScopeSelect } from "@/components/sales/ScopeSelect";
import { addDays, BONUS_MIN, KYC_AMOUNT, KYC_WEEK_MIN } from "@/lib/commissions";
import { todayParisDate, type SearchParams } from "@/lib/filters";
import { fmtEur, fmtInt } from "@/lib/format";
import { getCloserLines, getCloserPaidDays, getKycWeekByExpert } from "@/lib/queries/sales";
import { salesScope } from "../scope";

export const metadata = { title: "Sales · L'équipe — Portail Démo" };

const BASE = "/dashboards/sales";
const HERE = "/dashboards/sales/equipe";
const COLORS = ["#10233f", "#2a9d8f", "#3f7cac", "#b4532a", "#5e8c61", "#8a5a9e", "#a3a3a3", "#c27b9a"];

/**
 * Tableaux de bord › Sales › L'équipe : se comparer aux autres. Les closers d'une opération (classement et courbes de
 * la collecte payée) et le challenge KYC d'une semaine. Le conseiller choisi dans « Mes chiffres » est surligné.
 */
export default async function SalesTeamPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireView(BASE);
  const sp = await searchParams;
  const today = todayParisDate();
  const s = await salesScope(sp, user.email, today);
  const { expertId, op } = s;

  const [closers, paidDays, kycWeek] = await Promise.all([
    op ? getCloserLines(op.id, today) : Promise.resolve([]),
    op ? getCloserPaidDays(op.id) : Promise.resolve([]),
    getKycWeekByExpert(s.week, s.weekEnd),
  ]);

  // Courbes cumulées de la collecte payée, une par closer ; le conseiller choisi en rouge
  const chartDays: string[] = [];
  if (paidDays.length > 0) for (let d = paidDays[0].day; d <= today; d = addDays(d, 1)) chartDays.push(d);
  const series = closers
    .filter((c) => c.paid > 0)
    .map((c, i) => {
      const byDay = new Map(paidDays.filter((p) => p.memberId === c.memberId).map((p) => [p.day, Number(p.paid)]));
      let run = 0;
      return {
        key: c.memberId ?? "none",
        label: c.name.split(" ")[0],
        color: c.memberId && c.memberId === expertId ? "#b42318" : COLORS[i % COLORS.length],
        dash: c.memberId === null,
        values: chartDays.map((d) => (run += byDay.get(d) ?? 0)),
      };
    });
  const hidden = s.params;

  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Sales.</h1>
      <p className="subtitle">L&apos;équipe : qui en est où sur l&apos;opération, et le challenge KYC de la semaine.</p>
      <DashboardTabs current={BASE} />
      <SalesTabs current={HERE} query={s.query} />

      <h2 className="section-title">Sur l&apos;opération.</h2>
      <div className="sl-scope-head">
        {op ? (
          <ScopeSelect action={HERE} name="op" label="Opération" options={s.operationOptions} value={op.id} hidden={{ ...hidden, op: null }} />
        ) : (
          <span className="cell-sub">Aucune opération synchronisée depuis Attio.</span>
        )}
      </div>
      <p className="section-text">
        Chaque closer : collecte payée (la base de la commission), payé aujourd&apos;hui, signé, nouveaux clients (bonus dès{" "}
        {BONUS_MIN}). Un conseiller qui n&apos;a encore rien signé sur l&apos;opération n&apos;apparaît pas.
      </p>
      {closers.length === 0 ? (
        <div className="card-empty">Aucune souscription signée sur cette opération pour l&apos;instant.</div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Closer</th>
                  <th className="num">Payé</th>
                  <th className="num">Payé aujourd&apos;hui</th>
                  <th className="num">Signé</th>
                  <th className="num">Nouveaux clients</th>
                </tr>
              </thead>
              <tbody>
                {closers.map((c) => (
                  <tr key={c.memberId ?? "none"} className={c.memberId && c.memberId === expertId ? "sl-me" : undefined}>
                    <td>{c.name}</td>
                    <td className="num">{fmtEur(c.paid)}</td>
                    <td className="num">{c.paidToday > 0 ? `+${fmtEur(c.paidToday)}` : "–"}</td>
                    <td className="num">{fmtEur(c.signed)}</td>
                    <td className="num">{fmtInt(c.newClients)}{c.memberId && c.newClients >= BONUS_MIN ? " ✓" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {series.length > 0 && op && (
            <div className="chart-card lv-chart">
              <h3 className="chart-title">La collecte payée, closer par closer.</h3>
              <p className="chart-text">Cumul jour par jour depuis le premier paiement de l&apos;opération{s.expert ? ` ; ${s.expert.label.split(" ")[0]} en rouge` : ""}.</p>
              <CumulativeChart days={chartDays} series={series} target={0} label={`Collecte payée cumulée par closer sur ${op.name}`} />
            </div>
          )}
        </>
      )}

      <h2 className="section-title">Le challenge KYC.</h2>
      <div className="sl-scope-head">
        <ScopeSelect action={HERE} name="semaine" label="Semaine" options={s.weeks} value={s.week} hidden={{ ...hidden, semaine: null }} />
      </div>
      <p className="section-text">
        KYC complétés par conseiller. La barre compte ceux qui entrent dans la commission ({KYC_AMOUNT} € chacun dès{" "}
        {KYC_WEEK_MIN} dans la semaine : R1 saisi le jour de l&apos;ouverture du compte ou après).
      </p>
      {kycWeek.length === 0 ? (
        <div className="card-empty">Aucun KYC complété sur cette semaine.</div>
      ) : (
        <div className="sl-board">
          {kycWeek.map((k) => (
            <div key={k.memberId} className={`sl-board-row${k.memberId === expertId ? " sl-me" : ""}`}>
              <span className="sl-board-name">{k.name}</span>
              <Progress value={k.eligible} max={KYC_WEEK_MIN} />
              <span className="sl-board-num">
                <strong>{fmtInt(k.eligible)}</strong> / {KYC_WEEK_MIN}
                {k.kyc > k.eligible && <span className="cell-sub">{fmtInt(k.kyc)} complétés</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      <p className="footnote">
        Sources : Hub via Attio (souscriptions, comptes, KYC), Attio (Conseiller). Rafraîchi toutes les heures. Mêmes
        règles que l&apos;onglet Commissions, qui fait foi.
      </p>
    </section>
  );
}
