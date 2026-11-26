import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { CumulativeChart } from "@/components/charts/CumulativeChart";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { Amount } from "@/components/Amount";
import { InfoTip } from "@/components/InfoTip";
import { OperationPicker } from "@/components/OperationPicker";
import { EntryTable, type EntryRow } from "@/components/levees/EntryTable";
import { OpenListLink } from "@/components/levees/OpenListLink";
import { attioRecordUrl } from "@/lib/dataChecks";
import { DEF } from "@/lib/definitions";
import { hubKycUrl } from "@/lib/kyc";
import { parseFilters, type SearchParams } from "@/lib/filters";
import { fmtEur, fmtInt, fmtPct } from "@/lib/format";
import {
  ATTIO_VIEWS,
  DEFAULT_INVESTOR_LIMIT,
  ENTRY_KINDS,
  MILESTONES,
  PHASES,
  operationStatus,
  type EntryKind,
} from "@/lib/levees";
import {
  currentPhase,
  effectiveMilestones,
  getLeveeDaily,
  getLeveeEntries,
  getLeveeSummary,
  getOperationOptions,
  getOperationTimelines,
  getOutOfScopeSubscribers,
  getPaymentGap,
  getSignersKyc,
  isLate,
  todayParis,
  type RecordIds,
  type Stage,
} from "@/lib/queries/levees";
import { getFilterOptions } from "@/lib/queries/dashboards";
import { horsAgrementColumn } from "@/lib/queries/kyc";

export const metadata = { title: "Levées — Portail Démo" };

const BASE = "/dashboards/levees";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const frDate = (d: string) => d.split("-").reverse().join("/");
const frShort = (d: string) => frDate(d).slice(0, 5);

/** Étapes de la jauge, de la plus avancée à la moins avancée ; chaque niveau cumule les suivants. */
const STAGES: { stage: Stage; label: string; cumLabel: string; color: string; def: string }[] = [
  { stage: "valide", label: "Validé", cumLabel: "Validé", color: "#2a9d8f", def: DEF.leveeValide },
  { stage: "paye", label: "Payé", cumLabel: "Payé", color: "#b0893a", def: DEF.leveePaye },
  { stage: "emis", label: "Paiement émis", cumLabel: "Payé ou émis", color: "#86692d", def: DEF.leveeEmis },
  { stage: "signe", label: "Signé", cumLabel: "Signé", color: "#5e4b22", def: DEF.leveeSigne },
  { stage: "pre", label: "Pré-souscrit", cumLabel: "Engagé", color: "#3a352c", def: DEF.leveeEngage },
];

const KYC_LABEL: Record<string, string> = {
  VALIDATED: "Validé",
  COMPLETED: "Complété, à valider",
  IN_COMPLETION: "En cours",
  TO_COMPLETE: "À compléter",
  REFUSED: "Refusé",
  INCONNU: "Inconnu",
};

/**
 * Liens d'une souscription : Attio = fiche People de l'investisseur, à défaut la fiche compte, à défaut la
 * souscription ; Hub = fiche KYC du compte dans le back-office.
 */
function RecordLinks({ personId, accountId, investmentId, hubId }: RecordIds) {
  const attio = personId ? attioRecordUrl("person", personId)
    : accountId ? attioRecordUrl("account", accountId)
    : investmentId ? attioRecordUrl("investment", investmentId)
    : null;
  return (
    <span className="kyc-links">
      {attio && <a href={attio} target="_blank" rel="noreferrer">Attio ↗</a>}
      {hubId && <a href={hubKycUrl(hubId)} target="_blank" rel="noreferrer">Hub ↗</a>}
    </span>
  );
}

/** Lien vers une vue Attio ; le filtre Opération se change en arrivant. */
function AttioViewLink({ href, op }: { href: string; op: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="lv-todo-link" title={`Changez le filtre Opération : ${op}.`}>
      Vue Attio ↗
    </a>
  );
}

/** Tableau de bord Levées : avancement d'une opération, points à traiter et suivi manuel des paiements. */
export default async function LeveesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards/levees");
  const sp = await searchParams;
  const [options, filterOptions] = await Promise.all([getOperationOptions(), getFilterOptions()]);
  if (options.length === 0) {
    return (
      <section>
        <span className="eyebrow">Tableaux de bord</span>
        <h1>Suivi des levées.</h1>
        <DashboardTabs current={BASE} />
        <div className="card-empty">Aucune opération synchronisée depuis Attio.</div>
      </section>
    );
  }
  const op = options.find((o) => o.id === one(sp.op)) ?? options[0];
  // Filtre conseiller : le pipe personnel d'un expert sur l'opération
  const experts = filterOptions.experts;
  const expertId = parseFilters(sp).expert;
  const expert = experts.find((e) => e.value === expertId) ?? null;
  const ex = expert?.value ?? null;

  const hasHorsAgrement = await horsAgrementColumn();
  const [summary, gap, kyc, daily, entries, timelines, hors] = await Promise.all([
    getLeveeSummary(op.id, ex),
    getPaymentGap(op.id, ex),
    getSignersKyc(op.id, ex),
    getLeveeDaily(op.id, ex),
    getLeveeEntries(op.id),
    getOperationTimelines(),
    hasHorsAgrement ? getOutOfScopeSubscribers(op.id, ex) : Promise.resolve([]),
  ]);
  const timeline = timelines.find((t) => t.id === op.id);
  const plan = timeline?.plan ?? null;

  // Jauge : montants par étape exclusive, puis cumul (validé ⊂ payé ⊂ émis ⊂ signé ⊂ engagé)
  const byStage = new Map(summary.stages.map((s) => [s.stage, s]));
  let run = 0;
  const levels = STAGES.map((s) => {
    const amount = byStage.get(s.stage)?.amount ?? 0;
    run += amount;
    return { ...s, amount, cumulated: run };
  });
  const engaged = run;
  const paid = levels[1].cumulated;
  const target = op.target;
  const scale = Math.max(target, engaged) || 1;

  // Places (placement privé)
  const isPrivate = (plan?.kind ?? "privee") === "privee";
  const limit = isPrivate ? (plan?.investorLimit ?? DEFAULT_INVESTOR_LIMIT) : null;
  const remaining = limit != null ? limit - summary.signedAccounts : null;

  // Phase en cours : jalons constatés dans les souscriptions, complétés par le planning saisi
  const today = todayParis();
  const ms = timeline ? effectiveMilestones(timeline) : [];
  const phase = op.status !== "SUBSCRIPTION_ENDED" && ms.some(Boolean) ? currentPhase(ms, today) : null;
  const nextMs = phase != null ? ms[phase] : null;
  const next =
    phase == null ? null
    : !nextMs?.planned ? `Prochain jalon : ${MILESTONES[phase].label.toLowerCase()}, date à planifier`
    : isLate(nextMs, today) ? `En retard : ${MILESTONES[phase].label.toLowerCase()}, prévu le ${frDate(nextMs.planned)}`
    : `Prochain jalon : ${MILESTONES[phase].label.toLowerCase()} le ${frDate(nextMs.planned)}`;

  // Courbe cumulée
  const days = daily.map((d) => d.day);
  const cum = (k: "engaged" | "signed" | "paid") => {
    let t = 0;
    return daily.map((d) => (t += d[k]));
  };

  const rowsOf = (kind: EntryKind): EntryRow[] =>
    entries
      .filter((e) => e.kind === kind)
      .map((e) => ({
        id: e.id,
        account: e.account,
        expectedAmount: e.expectedAmount,
        receivedAmount: e.receivedAmount,
        refundAmount: e.refundAmount,
        flag: e.flag,
        note: e.note,
        updatedAt: e.updatedAt.toISOString(),
      }));
  const errorsOpen = entries.filter((e) => e.kind === "erreur" && !e.flag).length;
  const partialDue = entries
    .filter((e) => e.kind === "partiel")
    .reduce((s, e) => s + Math.max(0, (e.expectedAmount ?? 0) - (e.receivedAmount ?? 0)), 0);
  // Écart signé → payé : non émis (à relancer, retardataires au-delà de 72 h), puis émis pas encore reçu
  const sum = (rows: { amount: number }[]) => rows.reduce((t, r) => t + r.amount, 0);
  const notEmitted = gap.notEmitted;
  const lateRows = notEmitted.filter((r) => r.late);
  const emitted = gap.emitted;
  const kycPending = kyc.breakdown.filter((k) => k.status !== "VALIDATED").reduce((s, k) => s + k.accounts, 0);
  // Hors agrément : sur une opération publique, un compte hors agrément n'a droit qu'à sa première opération
  const horsRepeat = hors.filter((h) => h.prior.length > 0).length;
  // Le chiffre ne compte que ce qui enfreint la règle (jamais rien sur une opération privée)
  const horsIssues = isPrivate ? 0 : horsRepeat;
  const horsAlert = horsIssues > 0;
  const stageLabel = (s: Stage) => STAGES.find((x) => x.stage === s)?.label ?? s;

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Suivi des levées.</h1>
      <p className="subtitle">Avancement d&apos;une opération, points à traiter et suivi manuel des paiements.</p>
      <DashboardTabs current={BASE} />

      <div className="lv-head">
        <OperationPicker action={BASE} options={options} value={op.id} experts={experts} expert={ex} />
        <div className="lv-meta">
          <span className="pill">{operationStatus(op.status)}</span>
          <span className="pill">{isPrivate ? "Privée" : "Publique"}</span>
          {phase != null && <span className="pill pill-gold">Phase : {PHASES[phase].label}</span>}
          {next && <span className={next.startsWith("En retard") ? "lv-meta-text kpi-alert" : "lv-meta-text"}>{next}</span>}
          <Link href={`/operations?op=${op.id}#operation`} className="btn-link">{plan ? "Planning →" : "Planifier l'opération →"}</Link>
        </div>
      </div>

      {expert && (
        <p className="period-banner">
          Filtré sur les investisseurs de <strong>{expert.label}</strong> : montants, investisseurs, paiements en attente, KYC et
          rythme. La cible et les tableaux de suivi manuel restent ceux de toute l&apos;opération.{" "}
          <Link href={`${BASE}?op=${op.id}`}>Voir toute l&apos;opération →</Link>
        </p>
      )}

      <div className="lv-hero">
        <div className="lv-hero-top">
          <div>
            <span className="kpi-label">Payé<InfoTip text={DEF.leveePaye} /></span>
            <div className="lv-hero-value">
              <Amount value={paid} />
              {target > 0 && <span className="lv-hero-target"> / <Amount value={target} /></span>}
            </div>
            <span className="lv-hero-sub">
              {target > 0
                ? paid >= target
                  ? `Cible atteinte (${fmtPct(paid, target)}).`
                  : `${fmtPct(paid, target)} de la cible · reste ${fmtEur(target - paid)} à encaisser.`
                : "Pas de cible renseignée sur l'opération."}
            </span>
          </div>
          <div className="lv-hero-side">
            <span className="kpi-label">Engagé<InfoTip text={DEF.leveeEngage} /></span>
            <span className="lv-hero-side-value"><Amount value={engaged} /></span>
            <span className="lv-hero-sub">{target > 0 ? `${fmtPct(engaged, target)} de la cible` : " "}</span>
          </div>
        </div>

        <div className="lv-gauge" role="img" aria-label={`Montants par étape : ${levels.map((l) => `${l.label} ${fmtEur(l.amount)}`).join(", ")}`}>
          <div className="lv-gauge-track">
            {levels.map((l) =>
              l.amount > 0 ? (
                <span key={l.stage} className="lv-gauge-seg" style={{ width: `${(100 * l.amount) / scale}%`, background: l.color }} title={`${l.label} : ${fmtEur(l.amount)}`} />
              ) : null,
            )}
          </div>
          {target > 0 && (
            <span className="lv-gauge-target" style={{ left: `${(100 * target) / scale}%` }}>
              <span>Cible</span>
            </span>
          )}
        </div>

        <div className="lv-levels">
          {levels.map((l) => (
            <div key={l.stage} className="lv-level">
              <span className="lv-level-label"><span className="key" style={{ background: l.color }} />{l.cumLabel}<InfoTip text={l.def} /></span>
              <span className="lv-level-value"><Amount value={l.cumulated} /></span>
              <span className="lv-level-sub">
                {target > 0 ? `${fmtPct(l.cumulated, target)} · reste ${fmtEur(Math.max(0, target - l.cumulated))}` : "–"}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="lv-cards">
        <div className="kpi-card">
          <span className="kpi-label">Investisseurs signés<InfoTip text={DEF.leveeInvestisseurs} /></span>
          <span className="kpi-value">{fmtInt(summary.signedAccounts)}{!expert && limit != null && <span className="kpi-value-sub"> / {fmtInt(limit)}</span>}</span>
          {expert ? (
            <span className="kpi-sub">comptes suivis par {expert.label} ayant signé.</span>
          ) : remaining != null ? (
            <span className={remaining <= 10 ? "kpi-sub kpi-alert" : "kpi-sub"}>
              {remaining >= 0 ? `${fmtInt(remaining)} places restantes` : `${fmtInt(-remaining)} au-delà de la limite`}
              {summary.preAccounts > 0 && ` · ${fmtInt(summary.preAccounts)} pré-souscripteurs en attente`}
            </span>
          ) : (
            <span className="kpi-sub">Opération publique : pas de limite d&apos;investisseurs.</span>
          )}
          {!expert && remaining != null && summary.preAccounts > 0 && remaining - summary.preAccounts < 0 && (
            <span className="kpi-sub kpi-alert">Si tous les pré-souscripteurs signent, la limite est dépassée de {fmtInt(summary.preAccounts - remaining)}.</span>
          )}
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Ticket signé<InfoTip text={DEF.leveeTicket} /></span>
          <span className="kpi-value">{summary.signedSubscriptions > 0 ? fmtEur(summary.signedAmount / summary.signedSubscriptions) : "–"}</span>
          <span className="kpi-sub">moyen · médian {summary.signedSubscriptions > 0 ? fmtEur(summary.signedMedian) : "–"}</span>
          <span className="kpi-sub">{fmtInt(summary.signedSubscriptions)} souscriptions signées, {fmtEur(summary.signedAmount)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Pré-souscriptions en attente<InfoTip text={DEF.leveePre} /></span>
          <span className="kpi-value"><Amount value={summary.preAmount} /></span>
          <span className="kpi-sub">{fmtInt(summary.preAccounts)} comptes pas encore signés</span>
          {summary.preAccounts > 0 && (
            <span className="kpi-sub">ticket moyen {fmtEur(summary.preAmount / summary.preAccounts)} · médian {fmtEur(summary.preMedian)}</span>
          )}
        </div>
      </div>

      <h2 className="section-title">À traiter.</h2>
      <p className="section-text">
        Les compteurs se recalculent à chaque synchronisation. « Voir la liste » déroule le détail ici ; « Vue Attio »
        ouvre la vue correspondante, où il reste à changer le filtre Opération ({op.name}).
      </p>
      <div className="lv-todo">
        <div className={notEmitted.length > 0 ? "lv-todo-card lv-todo-alert" : "lv-todo-card"}>
          <span className="kpi-label">Signés, paiement non émis<InfoTip text={DEF.leveeNonEmis} /></span>
          <span className="lv-todo-value">{fmtInt(notEmitted.length)}</span>
          <span className="kpi-sub">
            {notEmitted.length > 0 ? `${fmtEur(sum(notEmitted))} signés, paiement non émis` : "Tous les signés ont émis leur paiement."}
          </span>
          {lateRows.length > 0 && (
            <span className="lv-late-line">
              <span className="lv-flag" aria-hidden="true">⚑</span>
              dont {fmtInt(lateRows.length)} retardataire{lateRows.length > 1 ? "s" : ""} (+72 h) · {fmtEur(sum(lateRows))}
            </span>
          )}
          <span className="lv-todo-links">
            {notEmitted.length > 0 && <OpenListLink target="non-emis">Voir la liste ↓</OpenListLink>}
            <AttioViewLink href={ATTIO_VIEWS.nonEmis} op={op.name} />
          </span>
          <span className="lv-todo-split">
            <span className="lv-todo-minor">
              Émis, pas encore reçu : <strong>{fmtInt(emitted.length)}</strong>
              {emitted.length > 0 && ` · ${fmtEur(sum(emitted))}`}
            </span>
            <span className="lv-todo-links">
              {emitted.length > 0 && <OpenListLink target="emis-non-recu">Voir la liste ↓</OpenListLink>}
              <AttioViewLink href={ATTIO_VIEWS.emisNonRecu} op={op.name} />
            </span>
          </span>
        </div>
        <div className={kycPending > 0 ? "lv-todo-card lv-todo-alert" : "lv-todo-card"}>
          <span className="kpi-label">KYC des signataires<InfoTip text={DEF.leveeKyc} /></span>
          <span className="lv-todo-value">{fmtInt(kycPending)}</span>
          <span className="kpi-sub">{kycPending > 0 ? "comptes signés dont le KYC n'est pas validé" : "Tous les signataires sont validés."}</span>
          <span className="lv-chips">
            {kyc.breakdown.map((k) => (
              <span key={k.status} className={k.status === "REFUSED" ? "lv-chip lv-chip-bad" : k.status === "VALIDATED" ? "lv-chip lv-chip-good" : "lv-chip"}>
                {KYC_LABEL[k.status] ?? k.status} {fmtInt(k.accounts)}
              </span>
            ))}
          </span>
          <span className="lv-todo-links">
            {kyc.pending.length > 0 && <OpenListLink target="kyc">Voir la liste ↓</OpenListLink>}
            <AttioViewLink href={ATTIO_VIEWS.kyc} op={op.name} />
          </span>
        </div>
        <div className={horsAlert ? "lv-todo-card lv-todo-alert" : "lv-todo-card"}>
          <span className="kpi-label">Comptes hors agrément<InfoTip text={DEF.leveeHorsAgrement} /></span>
          {!hasHorsAgrement ? (
            <>
              <span className="lv-todo-value">–</span>
              <span className="kpi-sub">La case « Hors agrément » ne remonte pas encore dans la base (colonne obj_accounts.hors_agrement absente).</span>
            </>
          ) : (
            <>
              <span className="lv-todo-value">{fmtInt(horsIssues)}</span>
              <span className="kpi-sub">
                {isPrivate
                  ? "Opération privée : pas de restriction hors agrément."
                  : horsIssues > 0
                    ? `déjà investi${horsIssues > 1 ? "s" : ""} sur une autre opération : à voir avec le prestataire KYC.`
                    : hors.length > 0
                      ? "Tous sont sur leur première opération."
                      : "Aucune souscription hors agrément."}
              </span>
              {hors.length > 0 && (
                <span className="kpi-sub">{fmtInt(hors.length)} souscription{hors.length > 1 ? "s" : ""} hors agrément au total</span>
              )}
              <span className="lv-todo-links">
                {hors.length > 0 && <OpenListLink target="hors-agrement">Voir la liste ↓</OpenListLink>}
                <AttioViewLink href={ATTIO_VIEWS.horsAgrement} op={op.name} />
              </span>
            </>
          )}
        </div>
        <div className={errorsOpen > 0 || partialDue > 0 ? "lv-todo-card lv-todo-alert" : "lv-todo-card"}>
          <span className="kpi-label">Paiements à régulariser</span>
          <span className="lv-todo-value">{fmtInt(errorsOpen)}</span>
          <span className="kpi-sub">{errorsOpen > 1 ? "erreurs de paiement non traitées" : "erreur de paiement non traitée"}</span>
          <span className="kpi-sub">
            Paiements partiels : {partialDue > 0 ? `${fmtEur(partialDue)} restant dus` : "rien en attente"}
          </span>
          <a href="#suivi" className="lv-todo-link">Tableaux de suivi ↓</a>
        </div>
      </div>

      {(notEmitted.length > 0 || emitted.length > 0 || kyc.pending.length > 0 || hors.length > 0) && (
        <div className="kyc-lists lv-lists">
          {notEmitted.length > 0 && (
            <details className="kyc-list" id="non-emis">
              <summary>
                <span className="kyc-list-title">Signés, paiement non émis</span>
                <span className="kyc-list-count">{fmtInt(notEmitted.length)}</span>
                <span className="kyc-list-hint">
                  Signature la plus ancienne d&apos;abord
                  {lateRows.length > 0 &&
                    ` · ${fmtInt(lateRows.length)} retardataire${lateRows.length > 1 ? "s" : ""} (+72 h) marqué${lateRows.length > 1 ? "s" : ""} ⚑, à relancer en priorité`}
                  .
                </span>
              </summary>
              <div className="kyc-list-body">
                <div className="table-scroll">
                  <table className="table table-compact">
                    <thead>
                      <tr><th>Compte</th><th className="num">Montant</th><th>Signé le</th><th>Depuis</th><th>Ouvrir</th></tr>
                    </thead>
                    <tbody>
                      {notEmitted.map((r, i) => (
                        <tr key={`${r.investmentId ?? r.accountId}-${i}`} className={r.late ? "lv-row-late" : undefined}>
                          <td>{r.late && <span className="lv-flag" aria-label="Retardataire">⚑ </span>}{r.name}</td>
                          <td className="num">{fmtEur(r.amount)}</td>
                          <td>{frDate(r.signedAt)}</td>
                          <td>
                            {r.late ? (
                              <span className="lv-chip lv-chip-bad">Retardataire · {fmtInt(r.days)} j</span>
                            ) : (
                              <span className="lv-chip">{r.days <= 0 ? "Aujourd’hui" : `${fmtInt(r.days)} j`}</span>
                            )}
                          </td>
                          <td><RecordLinks {...r} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          )}
          {emitted.length > 0 && (
            <details className="kyc-list" id="emis-non-recu">
              <summary>
                <span className="kyc-list-title">Paiement émis, pas encore reçu</span>
                <span className="kyc-list-count">{fmtInt(emitted.length)}</span>
                <span className="kyc-list-hint">En général sans action : le virement est en route.</span>
              </summary>
              <div className="kyc-list-body">
                <div className="table-scroll">
                  <table className="table table-compact">
                    <thead>
                      <tr><th>Compte</th><th className="num">Montant</th><th>Signé le</th><th>Émis le</th><th>Ouvrir</th></tr>
                    </thead>
                    <tbody>
                      {emitted.map((r, i) => (
                        <tr key={`${r.investmentId ?? r.accountId}-${i}`}>
                          <td>{r.name}</td>
                          <td className="num">{fmtEur(r.amount)}</td>
                          <td>{frDate(r.signedAt)}</td>
                          <td>{r.emittedAt ? frDate(r.emittedAt) : "–"}</td>
                          <td><RecordLinks {...r} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          )}
          {kyc.pending.length > 0 && (
            <details className="kyc-list" id="kyc">
              <summary>
                <span className="kyc-list-title">Signataires au KYC non validé</span>
                <span className="kyc-list-count">{fmtInt(kyc.pending.length)}</span>
                <span className="kyc-list-hint">À débloquer avant la validation des souscriptions ; les comptes refusés en tête.</span>
              </summary>
              <div className="kyc-list-body">
                <div className="table-scroll">
                  <table className="table table-compact">
                    <thead>
                      <tr><th>Compte</th><th>Statut KYC</th><th className="num">Montant</th><th>Signé le</th><th>Payé</th><th>Ouvrir</th></tr>
                    </thead>
                    <tbody>
                      {kyc.pending.map((k, i) => (
                        <tr key={`${k.accountId}-${i}`}>
                          <td>{k.name}</td>
                          <td><span className={k.kyc === "REFUSED" ? "lv-chip lv-chip-bad" : "lv-chip"}>{KYC_LABEL[k.kyc] ?? k.kyc}</span></td>
                          <td className="num">{fmtEur(k.amount)}</td>
                          <td>{frDate(k.signedAt)}</td>
                          <td>{k.paid ? "Oui" : "Non"}</td>
                          <td><RecordLinks {...k} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          )}
          {hors.length > 0 && (
            <details className="kyc-list" id="hors-agrement">
              <summary>
                <span className="kyc-list-title">Souscriptions hors agrément</span>
                <span className="kyc-list-count">{fmtInt(hors.length)}</span>
                <span className="kyc-list-hint">
                  {isPrivate
                    ? "Opération privée : pas de restriction, liste pour information."
                    : `Opération publique : un compte hors agrément n'a droit qu'à sa première opération${horsRepeat > 0 ? ` · ${fmtInt(horsRepeat)} déjà investi${horsRepeat > 1 ? "s" : ""} ailleurs, en tête` : ""}.`}
                </span>
              </summary>
              <div className="kyc-list-body">
                <div className="table-scroll">
                  <table className="table table-compact">
                    <thead>
                      <tr><th>Compte</th><th>Statut KYC</th><th className="num">Montant</th><th>Étape</th><th>Première opération ?</th><th>Ouvrir</th></tr>
                    </thead>
                    <tbody>
                      {hors.map((h, i) => (
                        <tr key={`${h.accountId}-${i}`}>
                          <td>{h.name}</td>
                          <td><span className={h.kyc === "REFUSED" ? "lv-chip lv-chip-bad" : h.kyc === "VALIDATED" ? "lv-chip lv-chip-good" : "lv-chip"}>{KYC_LABEL[h.kyc] ?? h.kyc}</span></td>
                          <td className="num">{fmtEur(h.amount)}</td>
                          <td>{stageLabel(h.stage)}<span className="cell-sub">le {frDate(h.date)}</span></td>
                          <td>
                            {h.prior.length === 0 ? (
                              <span className="lv-chip lv-chip-good">Oui</span>
                            ) : (
                              <>
                                <span className={isPrivate ? "lv-chip" : "lv-chip lv-chip-bad"}>Non : déjà {h.prior.length > 1 ? `${h.prior.length} opérations` : "une opération"}</span>
                                {h.prior.map((p, j) => (
                                  <span key={j} className="cell-sub">{p.operation} · signée le {frDate(p.date)}{p.paid ? ", payée" : ""}</span>
                                ))}
                              </>
                            )}
                          </td>
                          <td><RecordLinks {...h} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="cell-sub">
                  « Première opération » : le compte n&apos;avait signé aucune autre opération avant cette souscription
                  (vérifié sur le compte Hub, pas sur ses autres comptes). Type privée / publique : celui du planning de
                  l&apos;opération.
                </p>
              </div>
            </details>
          )}
        </div>
      )}

      <div className="chart-card lv-chart">
        <h2 className="chart-title">Rythme de la levée.<InfoTip text={DEF.leveeRythme} /></h2>
        <p className="chart-text">
          Montants cumulés jour par jour{days.length > 0 && ` depuis le ${frShort(days[0])}`}. L&apos;écart entre les courbes = ce qui reste
          à signer ou à encaisser.
        </p>
        <CumulativeChart
          days={days}
          target={target}
          label={`Montants cumulés de ${op.name}`}
          series={[
            { key: "engaged", label: "Engagé", color: "#a3a3a3", dash: true, values: cum("engaged") },
            { key: "signed", label: "Signé", color: "#1f7a70", values: cum("signed") },
            { key: "paid", label: "Payé", color: "#10233f", values: cum("paid") },
          ]}
        />
      </div>

      <h2 className="section-title" id="suivi">Suivi manuel.</h2>
      <p className="section-text">
        Ce que Hub ne remonte pas, saisi pendant le rapprochement bancaire. Collez ou tapez dans les cellules :
        tout s&apos;enregistre en quittant le champ. Chaque tableau est propre à l&apos;opération affichée.
      </p>
      {(Object.keys(ENTRY_KINDS) as EntryKind[]).map((kind) => (
        <div key={kind} className="lv-entry">
          <h3 className="lv-entry-title">{ENTRY_KINDS[kind].title}</h3>
          <p className="lv-entry-text">{ENTRY_KINDS[kind].text}</p>
          <EntryTable operationId={op.id} kind={kind} rows={rowsOf(kind)} />
        </div>
      ))}

      <p className="footnote">
        Sources : Hub via Attio (souscriptions relues toutes les heures à 45, après la synchro Hub → Attio de l'heure pile{summary.lastUpdate ? `, dernière modification le ${summary.lastUpdate}` : ""}),
        souscriptions supprimées exclues. Tableaux de suivi et planning : saisis dans l&apos;intranet.
      </p>
    </section>
  );
}

