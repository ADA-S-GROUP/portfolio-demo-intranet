import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { CommissionTabs } from "@/components/commissions/CommissionTabs";
import { OperationPicker } from "@/components/OperationPicker";
import { attioPersonUrl } from "@/lib/cohortTargets";
import {
  BONUS_MIN,
  KYC_AMOUNT,
  KYC_START,
  KYC_WEEK_MIN,
  bonusTranches,
  buildKyc,
  buildOpLines,
  kycWeekAmount,
  mondayOf,
  opTranches,
  ttc,
  weekClosedBy,
  type MatchState,
} from "@/lib/commissions";
import type { SearchParams } from "@/lib/filters";
import { fmtEur, fmtEurCents, fmtEurCompact, fmtInt } from "@/lib/format";
import { todayParis } from "@/lib/queries/levees";
import {
  getCommissionScope,
  getInvoices,
  getKycWeeks,
  getNoCloserSubscriptions,
  getOpCloserRows,
  getPrestataires,
  getWorkspaceMembers,
} from "@/lib/queries/commissions";

export const metadata = { title: "Commissions — Portail Démo" };

const BASE = "/dashboards/commissions";
const SUIVI = "/dashboards/commissions/suivi";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const frDate = (d: string) => d.split("-").reverse().join("/");
const frShort = (d: string) => frDate(d).slice(0, 5);
const plain = (n: number) => (Math.round(n * 100) / 100).toString().replace(".", ",");

/** Numéro de semaine ISO d'un lundi (celui de l'année de son jeudi). */
function isoWeek(monday: string): number {
  const thursday = new Date(`${monday}T00:00:00Z`);
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.ceil(((thursday.getTime() - jan1) / 86400000 + 1) / 7);
}

/** Pastille d'état d'une commission face au suivi des factures. */
function StateChip({ state, gap, allPaid }: { state: MatchState; gap: number; allPaid: boolean }) {
  switch (state) {
    case "ok":
      return <span className="lv-chip lv-chip-good">{allPaid ? "Payé" : "Facturé, à payer"}</span>;
    case "under":
      return <span className="lv-chip dh-chip-warn" title="Le calcul d'aujourd'hui dépasse le montant facturé">Reste {fmtEurCents(gap)}</span>;
    case "over":
      return <span className="lv-chip lv-chip-bad" title="Le montant facturé dépasse le calcul d'aujourd'hui">Trop facturé {fmtEurCents(-gap)}</span>;
    case "todo":
      return <span className="lv-chip dh-chip-warn">À facturer</span>;
    case "ongoing":
      return <span className="lv-chip">Opération en cours</span>;
    default:
      return <span className="cm-muted">—</span>;
  }
}

const prefillUrl = (p: Record<string, string>) => `${SUIVI}?${new URLSearchParams({ nouvelle: "1", ...p }).toString()}#nouvelle`;

/**
 * Tableaux de bord › Commissions › Calculateur : les rémunérations des prestataires recalculées à chaque affichage
 * depuis les souscriptions et les KYC, rapprochées du suivi des factures. Restriction cochée (Accès aux vues) : un
 * non-admin ne voit que son prestataire (`CommissionScope`), sans saisie de facture ni closers des autres.
 */
export default async function CommissionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, scoped } = await requireView(BASE);
  const admin = user.role === "admin";
  const scope = await getCommissionScope(user.email, scoped);
  const sp = await searchParams;
  const [prestataires, invoices, opRows, noCloser, kycRows, members] = await Promise.all([
    getPrestataires(scope),
    getInvoices(scope),
    getOpCloserRows(scope),
    getNoCloserSubscriptions(),
    getKycWeeks(scope),
    getWorkspaceMembers(),
  ]);
  const commissioned = prestataires.filter((p) => p.memberId && p.active);
  const memberNames = new Map(members.map((m) => [m.value, m.label]));
  const lines = buildOpLines(opRows, commissioned, invoices, memberNames);
  const today = todayParis();
  const kyc = buildKyc(kycRows, commissioned, invoices, today);
  const thisMonday = mondayOf(today);

  const header = (
    <>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>{scoped ? "Vos commissions." : "Commissions des prestataires."}</h1>
      <p className="subtitle">Calculées à chaque affichage depuis les souscriptions et les KYC, rapprochées des factures du suivi.</p>
      <DashboardTabs current={BASE} />
      <CommissionTabs current={BASE} scoped={scoped} />
    </>
  );
  if (commissioned.length === 0) {
    return (
      <section>
        {header}
        <div className="card-empty">
          {scoped ? (
            <>
              Aucun prestataire n&apos;est rattaché à votre compte : un admin doit relier votre prestataire à votre utilisateur
              Attio (même adresse email que votre connexion).
            </>
          ) : (
            <>Aucun prestataire commissionné : rattachez un prestataire à son utilisateur Attio dans le <Link href={SUIVI}>suivi des factures</Link>.</>
          )}
        </div>
      </section>
    );
  }

  const op = lines.find((l) => l.operationId === one(sp.op)) ?? lines[0];
  const years = [...new Set(kyc.weeks.map((w) => isoYear(w.week)))].sort();
  const year = years.includes(one(sp.annee)) ? one(sp.annee) : (years.at(-1) ?? today.slice(0, 4));
  const yearWeeks = kyc.weeks.filter((w) => isoYear(w.week) === year);
  const noCloserTotal = noCloser.reduce((s, r) => s + r.amount, 0);
  const noCloserByOp = new Map<string, typeof noCloser>();
  for (const r of noCloser) noCloserByOp.set(r.operationName, [...(noCloserByOp.get(r.operationName) ?? []), r]);

  return (
    <section>
      {header}

      <h2 className="section-title">Où en est-on.</h2>
      <p className="section-text">
        Chaque commission calculée aujourd&apos;hui face au total facturé dans le suivi. Un écart apparaît dès qu&apos;une
        souscription est payée, retirée ou réattribuée après la facture.
      </p>

      {noCloser.length > 0 && (
        <details className="kpi-card dh-alert cm-guard">
          <summary>
            <span className="kpi-label">Garde-fou</span>
            <span className="cm-guard-value">
              {fmtInt(noCloser.length)} souscription{noCloser.length > 1 ? "s" : ""} payée{noCloser.length > 1 ? "s" : ""} sans conseiller
            </span>
            <span className="kpi-sub">{fmtEur(noCloserTotal)} que personne ne touche. Renseignez le conseiller de la souscription dans Attio. Voir la liste ↓</span>
          </summary>
          <div className="table-scroll">
            <table className="table table-compact">
              <thead>
                <tr><th>Opération</th><th>Investisseur</th><th className="num">Montant</th><th>Payée le</th></tr>
              </thead>
              <tbody>
                {[...noCloserByOp].flatMap(([, rs]) =>
                  rs.map((r) => (
                    <tr key={r.id}>
                      <td>{r.operationName}</td>
                      <td>{r.personId ? <a href={attioPersonUrl(r.personId)} target="_blank" rel="noreferrer">{r.investor} ↗</a> : r.investor}</td>
                      <td className="num">{fmtEur(r.amount)}</td>
                      <td>{frDate(r.paymentDate)}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <div className="table-scroll">
        <table className="table table-compact cm-overview">
          <thead>
            <tr>
              <th>Commission</th>
              {commissioned.map((p) => <th key={p.id} className="num">{p.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.operationId} className={l.operationId === op?.operationId ? "cm-current" : undefined}>
                <td>
                  <Link href={`${BASE}?op=${l.operationId}#operation`}>{l.operationName}</Link>
                  <span className="cm-muted"> · {l.ended ? "terminée" : "en cours"}</span>
                </td>
                {commissioned.map((p) => {
                  const c = l.cells[p.id];
                  return (
                    <td key={p.id} className="num">
                      {c ? (
                        <>
                          <span className="cm-amount">{fmtEurCents(c.total)}</span>
                          <StateChip state={c.state} gap={c.gap} allPaid={c.allPaid} />
                        </>
                      ) : (
                        <span className="cm-muted">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td><a href="#kyc">KYC</a><span className="cm-muted"> · semaines terminées</span></td>
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                return (
                  <td key={p.id} className="num">
                    <span className="cm-amount">{fmtEurCents(s.calcBilledPeriod + s.toInvoice)}</span>
                    <StateChip state={s.state} gap={s.gap} allPaid={s.allPaid} />
                    {s.lastUntil && s.toInvoice > 0 && <span className="lv-chip dh-chip-warn">+ {fmtEur(s.toInvoice)} à facturer</span>}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {op && (
        <>
          <h2 className="section-title" id="operation">Commission d&apos;une opération.</h2>
          <p className="section-text">
            Collecte payée attribuée au closer de la souscription (Conseiller saisi sur la souscription), en tranches
            marginales. Bonus à partir de {BONUS_MIN} nouveaux clients : personnes dont c&apos;est la première opération.
          </p>
          <OperationPicker action={`${BASE}#operation`} options={lines.map((l) => ({ id: l.operationId, name: l.operationName, status: l.status }))} value={op.operationId} />
          <div className="table-scroll">
            <table className="table table-compact cm-calc">
              <thead>
                <tr>
                  <th />
                  <th />
                  {commissioned.map((p) => <th key={p.id} className="num">{p.name}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr className="cm-strong">
                  <td>Total collecté</td>
                  <td />
                  {commissioned.map((p) => {
                    const c = op.cells[p.id];
                    return <td key={p.id} className="num">{c ? `${fmtEur(c.collected)}` : "—"}<span className="cm-muted">{c ? ` · ${c.subscriptions} souscr.` : ""}</span></td>;
                  })}
                </tr>
                {opTranches(0).map((t, k) => (
                  <tr key={t.label} className="cm-detail">
                    <td>{t.label}</td>
                    <td className="num cm-muted">{t.rate}</td>
                    {commissioned.map((p) => <td key={p.id} className="num">{fmtEurCents(opTranches(op.cells[p.id]?.collected ?? 0)[k].amount)}</td>)}
                  </tr>
                ))}
                <tr className="cm-strong">
                  <td>Commission</td>
                  <td />
                  {commissioned.map((p) => <td key={p.id} className="num">{fmtEurCents(op.cells[p.id]?.commission ?? 0)}</td>)}
                </tr>
                <tr>
                  <td>Nouveaux clients</td>
                  <td />
                  {commissioned.map((p) => <td key={p.id} className="num">{fmtInt(op.cells[p.id]?.newClients ?? 0)}</td>)}
                </tr>
                {bonusTranches(0).map((t, k) => (
                  <tr key={t.label} className="cm-detail">
                    <td>{t.label}</td>
                    <td className="num cm-muted">{t.rate}</td>
                    {commissioned.map((p) => <td key={p.id} className="num">{fmtEurCents(bonusTranches(op.cells[p.id]?.newClients ?? 0)[k].amount)}</td>)}
                  </tr>
                ))}
                <tr className="cm-strong">
                  <td>Bonus</td>
                  <td />
                  {commissioned.map((p) => <td key={p.id} className="num">{fmtEurCents(op.cells[p.id]?.bonus ?? 0)}</td>)}
                </tr>
                <tr className="cm-total">
                  <td>Total HT</td>
                  <td />
                  {commissioned.map((p) => <td key={p.id} className="num">{fmtEurCents(op.cells[p.id]?.total ?? 0)}</td>)}
                </tr>
                <tr>
                  <td>Total TTC</td>
                  <td />
                  {commissioned.map((p) => (
                    <td key={p.id} className="num">
                      {fmtEurCents(ttc(op.cells[p.id]?.total ?? 0, p.vatRate))}
                      <span className="cm-muted"> · TVA {(p.vatRate * 100).toLocaleString("fr-FR")} %</span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Déjà facturé HT</td>
                  <td />
                  {commissioned.map((p) => {
                    const c = op.cells[p.id];
                    return (
                      <td key={p.id} className="num">
                        {c && c.invoiceCount > 0 ? (
                          <Link href={SUIVI}>{fmtEurCents(c.invoiced)} · {c.invoiceCount} facture{c.invoiceCount > 1 ? "s" : ""}</Link>
                        ) : (
                          <span className="cm-muted">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td>Où en est-on</td>
                  <td />
                  {commissioned.map((p) => {
                    const c = op.cells[p.id];
                    return <td key={p.id} className="num">{c ? <StateChip state={c.state} gap={c.gap} allPaid={c.allPaid} /> : <span className="cm-muted">—</span>}</td>;
                  })}
                </tr>
                <tr>
                  <td />
                  <td />
                  {commissioned.map((p) => {
                    const c = op.cells[p.id];
                    const amount = c ? (c.invoiceCount > 0 ? c.gap : c.total) : 0;
                    return (
                      <td key={p.id} className="num">
                        {admin && c && Math.abs(amount) >= 1 && (
                          <Link
                            className="btn-secondary btn-small cm-cta"
                            href={prefillUrl({
                              p: p.id,
                              type: "op",
                              op: op.operationId,
                              ht: plain(amount),
                              tva: plain(p.vatRate * 100),
                              base: plain(c.collected),
                              com: c.invoiceCount > 0 ? `${op.operationName} : régularisation au ${frDate(today)}` : `${op.operationName} au ${frDate(today)}`,
                            })}
                          >
                            Enregistrer la facture →
                          </Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
          {!scoped && (
            <p className="section-text cm-recon">
              Collecte payée de l&apos;opération : <strong>{fmtEur(op.collected)}</strong> = prestataires{" "}
              {fmtEur(Object.values(op.cells).reduce((s, c) => s + c.collected, 0))}
              {op.others.length > 0 && <> + autres closers ({op.others.map((o) => `${o.name} ${fmtEurCompact(o.collected)}`).join(", ")})</>}
              {op.noCloser.subscriptions > 0 && (
                <>
                  {" "}+ <strong className="cm-warn">sans conseiller {fmtEur(op.noCloser.collected)} ({op.noCloser.subscriptions} souscription{op.noCloser.subscriptions > 1 ? "s" : ""})</strong>
                </>
              )}
              .
            </p>
          )}
        </>
      )}

      <h2 className="section-title" id="kyc">Commission KYC.</h2>
      <p className="section-text">
        KYC complétés par semaine (lundi → dimanche), attribués au conseiller de la fiche People. Un KYC compte si un R1
        a été saisi le jour de l&apos;ouverture du compte ou après ; les KYC refusés comptent. {KYC_AMOUNT} € par KYC, à
        partir de {KYC_WEEK_MIN} KYC dans la semaine. Depuis le {frDate(KYC_START)}.
      </p>
      <div className="table-scroll">
        <table className="table table-compact cm-calc">
          <thead>
            <tr>
              <th />
              {commissioned.map((p) => <th key={p.id} className="num">{p.name}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Facturé jusqu&apos;au</td>
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                return <td key={p.id} className="num">{s.lastUntil ? frDate(s.lastUntil) : <span className="cm-muted">jamais</span>}</td>;
              })}
            </tr>
            <tr>
              <td>Calculé sur cette période</td>
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                return <td key={p.id} className="num">{s.lastUntil ? `${fmtEurCents(s.calcBilledPeriod)} · ${s.countBilledPeriod} KYC` : "—"}</td>;
              })}
            </tr>
            <tr>
              <td>Facturé HT</td>
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                return <td key={p.id} className="num">{s.lastUntil ? fmtEurCents(s.invoiced) : "—"}</td>;
              })}
            </tr>
            <tr>
              <td>Où en est-on</td>
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                return <td key={p.id} className="num">{s.lastUntil ? <StateChip state={s.state} gap={s.gap} allPaid={s.allPaid} /> : <span className="cm-muted">—</span>}</td>;
              })}
            </tr>
            <tr className="cm-total">
              <td>À facturer (semaines terminées depuis)</td>
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                return <td key={p.id} className="num">{fmtEurCents(s.toInvoice)}<span className="cm-muted"> · {s.toInvoiceCount} KYC</span></td>;
              })}
            </tr>
            <tr>
              <td />
              {commissioned.map((p) => {
                const s = kyc.summaries.find((x) => x.prestataireId === p.id)!;
                // Une facture = les semaines terminées depuis la dernière ; un écart passé se régularise à part
                const amount = s.toInvoice;
                return (
                  <td key={p.id} className="num">
                    {admin && amount >= 1 && (
                      <Link
                        className="btn-secondary btn-small cm-cta"
                        href={prefillUrl({
                          p: p.id,
                          type: "kyc",
                          au: thisMonday,
                          ht: plain(amount),
                          tva: plain(p.vatRate * 100),
                          base: String(s.toInvoiceCount),
                          com: `KYC au ${frDate(thisMonday)}`,
                        })}
                      >
                        Enregistrer la facture →
                      </Link>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="cm-year">
        <h3 className="lv-entry-title">Semaine par semaine.</h3>
        {years.length > 1 && (
          <nav className="cm-years" aria-label="Année">
            {years.map((y) => (
              <Link key={y} href={`${BASE}?${new URLSearchParams({ ...(op ? { op: op.operationId } : {}), annee: y })}#kyc`} className={y === year ? "cm-subtab cm-subtab-active" : "cm-subtab"}>
                {y}
              </Link>
            ))}
          </nav>
        )}
      </div>
      {yearWeeks.length === 0 ? (
        <div className="card-empty">Aucun KYC commissionnable cette année.</div>
      ) : (
        <div className="table-scroll">
          <table className="table table-compact cm-weeks">
            <thead>
              <tr>
                <th>Semaine</th>
                {commissioned.map((p) => <th key={p.id} className="num">{p.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {yearWeeks.map((w) => (
                <tr key={w.week} className={w.week === thisMonday ? "cm-current" : undefined}>
                  <td>
                    S{isoWeek(w.week)} <span className="cm-muted">· du {frShort(w.week)}{w.week === thisMonday ? " (en cours)" : ""}</span>
                  </td>
                  {commissioned.map((p) => {
                    const n = w.counts[p.id] ?? 0;
                    const until = kyc.summaries.find((x) => x.prestataireId === p.id)?.lastUntil;
                    const billed = until ? weekClosedBy(w.week, until) : false;
                    const amount = kycWeekAmount(n);
                    return (
                      <td key={p.id} className={amount ? "num" : "num cm-muted"} title={billed ? "Semaine couverte par une facture KYC" : undefined}>
                        {n ? `${n} KYC · ${fmtEur(amount)}` : "—"}
                        {billed && amount > 0 && <span className="cm-billed">facturée</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total {year}</td>
                {commissioned.map((p) => (
                  <td key={p.id} className="num">{fmtEur(yearWeeks.reduce((s, w) => s + kycWeekAmount(w.counts[p.id] ?? 0), 0))}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

/** Année ISO d'un lundi (la semaine du 29/12/2025 appartient à 2026). */
function isoYear(monday: string): string {
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3);
  return String(d.getUTCFullYear());
}
