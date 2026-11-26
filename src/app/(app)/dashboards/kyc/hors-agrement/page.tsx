import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { KycTabs } from "@/components/kyc/KycTabs";
import { attioPersonUrl } from "@/lib/cohortTargets";
import { fmtEur, fmtInt } from "@/lib/format";
import { KYC_STATES, kycState, hubKycUrl } from "@/lib/kyc";
import { getOutOfScopeAccounts, horsAgrementColumn, type OutOfScopeSubscription } from "@/lib/queries/kyc";

export const metadata = { title: "Hors agrément — Portail Démo" };

const frDate = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const STAGE: Record<OutOfScopeSubscription["stage"], string> = {
  paye: "payée",
  emis: "paiement émis",
  signe: "signée",
  pre: "pré-souscrite",
};
const sum = (l: OutOfScopeSubscription[]) => l.reduce((t, s) => t + s.amount, 0);

/** Une souscription : opération, montant, étape et date. */
function Sub({ s }: { s: OutOfScopeSubscription }) {
  const detail = s.stage === "paye" ? (s.validated ? "validée" : "payée") : STAGE[s.stage];
  return (
    <span className="ha-sub">
      <strong>{s.operation}</strong> · {fmtEur(s.amount)}
      <span className="cell-sub">{detail}{s.date ? ` le ${frDate(s.date)}` : ""}</span>
    </span>
  );
}

/**
 * Tableaux de bord › KYC › Hors agrément : les comptes Hub cochés « Hors agrément » (domiciliation hors des pays
 * agréés), leur état KYC, ce qu'ils ont déjà investi et leurs souscriptions ouvertes sur une opération en cours.
 */
export default async function KycOutOfScopePage() {
  await requireView("/dashboards/kyc");
  const hasColumn = await horsAgrementColumn();
  const accounts = hasColumn ? await getOutOfScopeAccounts() : [];

  const withOpen = accounts.filter((a) => a.open.length > 0);
  const invested = accounts.filter((a) => a.paid.length > 0);
  const investedAmount = accounts.reduce((t, a) => t + sum(a.paid), 0);
  const openAmount = withOpen.reduce((t, a) => t + sum(a.open), 0);
  const byState = KYC_STATES.map((s) => ({ ...s, n: accounts.filter((a) => a.state === s.key).length })).filter((s) => s.n > 0);

  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>KYC.</h1>
      <p className="subtitle">Les comptes domiciliés hors des pays agréés : leur KYC, ce qu&apos;ils ont investi, ce qui est encore ouvert.</p>
      <DashboardTabs current="/dashboards/kyc" />
      <KycTabs current="/dashboards/kyc/hors-agrement" />

      {!hasColumn ? (
        <div className="card-empty">
          La case « Hors agrément » ne remonte pas encore dans la base : la colonne obj_accounts.hors_agrement n&apos;existe
          pas. Elle arrive avec la synchro Hub → Attio → base (script scripts/sql/2026-11-02-hors-agrement.sql, puis le
          champ dans l&apos;ETL n8n).
        </div>
      ) : accounts.length === 0 ? (
        <div className="card-empty">
          Aucun compte coché « Hors agrément ». La case se coche dans Hub (propriété du compte d&apos;investissement) ;
          elle remonte dans Attio puis ici à la synchro suivante.
        </div>
      ) : (
        <>
          <div className="dh-kpis">
            <div className="kpi-card">
              <span className="kpi-label">Comptes hors agrément</span>
              <span className="kpi-value">{fmtInt(accounts.length)}</span>
              <span className="kpi-sub">
                {byState.map((s, i) => (
                  <span key={s.key}>{i > 0 && " · "}{fmtInt(s.n)} {s.short.toLowerCase()}</span>
                ))}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Ont déjà investi</span>
              <span className="kpi-value">{fmtInt(invested.length)}</span>
              <span className="kpi-sub">{fmtEur(investedAmount)} payés au total</span>
            </div>
            <div className={withOpen.length > 0 ? "kpi-card dh-alert" : "kpi-card"}>
              <span className="kpi-label">Souscription ouverte</span>
              <span className="kpi-value">{fmtInt(withOpen.length)}</span>
              <span className="kpi-sub">{withOpen.length > 0 ? `${fmtEur(openAmount)} sur des opérations en cours` : "sur une opération en cours"}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">KYC en attente</span>
              <span className="kpi-value">{fmtInt(accounts.filter((a) => a.state === "pending").length)}</span>
              <span className="kpi-sub">à valider ou refuser</span>
            </div>
          </div>

          <h2 className="section-title">Les comptes.</h2>
          <p className="section-text">
            Les comptes avec une souscription ouverte d&apos;abord, puis les KYC en attente, puis les autres par nom.
            « Investi » = souscriptions payées du compte ; « Ouvert » = souscriptions pas encore payées sur une opération en
            pré-souscription ou en souscription (celles d&apos;une opération terminée ne sont pas montrées).
          </p>
          <div className="table-scroll">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Compte</th>
                  <th>État KYC</th>
                  <th>Investi</th>
                  <th>Ouvert</th>
                  <th>Ouvrir</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td>
                      {a.name ?? "Compte sans nom"}
                      {a.opened && <span className="cell-sub">ouvert le {frDate(a.opened)}</span>}
                    </td>
                    <td>
                      <span className="kyc-state"><i className="key" style={{ background: kycState(a.state).color }} />{kycState(a.state).short}</span>
                      <span className="cell-sub">
                        {a.state === "validated" || a.state === "refused"
                          ? a.decidedAt ? `le ${frDate(a.decidedAt)}` : a.status
                          : a.completedAt ? `complété le ${frDate(a.completedAt)}` : a.status}
                      </span>
                    </td>
                    <td>
                      {a.paid.length === 0 ? <span className="cell-sub">Jamais investi</span> : (
                        <div className="ha-subs">
                          {a.paid.map((s, i) => <Sub key={i} s={s} />)}
                          {a.paid.length > 1 && <span className="cell-sub">Total {fmtEur(sum(a.paid))}</span>}
                        </div>
                      )}
                    </td>
                    <td className={a.open.length > 0 ? "ha-open" : undefined}>
                      {a.open.length === 0 ? <span className="cell-sub">–</span> : (
                        <div className="ha-subs">{a.open.map((s, i) => <Sub key={i} s={s} />)}</div>
                      )}
                    </td>
                    <td>
                      <span className="kyc-links">
                        {a.hubId && <a href={hubKycUrl(a.hubId)} target="_blank" rel="noreferrer">Hub ↗</a>}
                        {a.personId && <a href={attioPersonUrl(a.personId)} target="_blank" rel="noreferrer">Attio ↗</a>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="footnote">
        Source : case « Hors agrément » du compte d&apos;investissement, cochée dans Hub, synchronisée dans Attio
        (accounts › hors_agrement) puis dans la base (obj_accounts). État KYC = statut actuel du compte, comme dans le
        suivi. Souscriptions du compte lui-même (mart_investments, supprimées exclues) : un autre compte de la même
        personne (nom propre, société) n&apos;est pas compté.
      </p>
    </section>
  );
}
