import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { InfoTip } from "@/components/InfoTip";
import { KycWeekCard } from "@/components/sales/KycWeekCard";
import { Progress } from "@/components/sales/Progress";
import { SalesTabs } from "@/components/sales/SalesTabs";
import { SalesWeekTable, type WeekGroup } from "@/components/sales/SalesWeekTable";
import { ScopeSelect } from "@/components/sales/ScopeSelect";
import { addDays, BONUS_MIN, mondayOf, OP_TRANCHES, opCommission } from "@/lib/commissions";
import { todayParisDate, type SearchParams } from "@/lib/filters";
import { fmtEur, fmtEurCompact, fmtInt } from "@/lib/format";
import { getCloserLines, getKycWeekByExpert, getSalesDays, type CloserLine } from "@/lib/queries/sales";
import { salesScope } from "./scope";

export const metadata = { title: "Sales — Portail Démo" };

const BASE = "/dashboards/sales";
/** Jours lus : 7 dans le tableau, 30 dans le graphique d'un indicateur. */
const DAYS = 30;
const frDate = (d: string) => d.split("-").reverse().join("/");
const pct = (r: number) => `${(r * 100).toLocaleString("fr-FR")} %`;
/** Commission indicative de la carte Collecte : le premier palier du barème, appliqué à toute la collecte payée. */
const INDICATIVE_RATE = OP_TRANCHES[0].rate;

/** Le tableau des 7 jours : le parcours du lead (ce qui fait avancer un dossier), puis les appels. */
const GROUPS: WeekGroup[] = [
  {
    title: "Le parcours de vos leads",
    kpis: [
      { key: "r0", label: "R0", help: "Leads dont la date de R0 tombe ce jour-là (Conseiller de la fiche, à défaut l'assigné)." },
      { key: "r1", label: "R1", help: "Leads dont la date de R1 tombe ce jour-là (Conseiller de la fiche, à défaut l'assigné)." },
      { key: "kyc", label: "KYC complétés", help: "Comptes Hub complétés pour la première fois ce jour-là (Conseiller de la fiche People)." },
      { key: "signed", label: "Signé", money: true, help: "Montant des souscriptions signées ce jour-là, où vous êtes closer." },
    ],
  },
  {
    title: "Vos appels",
    note: "Sonik seulement : les appels passés avec Allo n'apparaissent pas.",
    kpis: [
      { key: "calls", label: "Appels passés", help: "Appels sortants Sonik passés (hors appels jamais partis et annulés)." },
      { key: "reached", label: "Contacts joints", help: "Numéros joints au moins une fois dans la journée (issue « connected » ou « meeting booked »)." },
      { key: "talkMinutes", label: "Minutes en ligne", help: "Durée cumulée des appels Sonik connectés." },
    ],
  },
];

/**
 * Tableaux de bord › Sales › Mes chiffres : ce qui fait la commission d'un conseiller (sur une opération, sur une
 * semaine), puis ses 7 derniers jours. La comparaison avec l'équipe est dans l'onglet « L'équipe ».
 */
export default async function SalesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requireView(BASE);
  const sp = await searchParams;
  const today = todayParisDate();
  const s = await salesScope(sp, user.email, today);
  const { expertId, expert, op } = s;

  const [days, closers, kycWeek] = await Promise.all([
    getSalesDays(expertId, addDays(today, -(DAYS - 1)), today),
    op ? getCloserLines(op.id, today) : Promise.resolve([] as CloserLine[]),
    getKycWeekByExpert(s.week, s.weekEnd),
  ]);

  // Sur l'opération : la ligne du conseiller (ou la somme de l'équipe)
  const line: CloserLine = expertId
    ? (closers.find((c) => c.memberId === expertId) ?? { memberId: expertId, name: expert?.label ?? "", paid: 0, paidToday: 0, signed: 0, paidSubscriptions: 0, newClients: 0 })
    : closers.reduce<CloserLine>(
        (a, c) => ({ ...a, paid: a.paid + c.paid, paidToday: a.paidToday + c.paidToday, signed: a.signed + c.signed, paidSubscriptions: a.paidSubscriptions + c.paidSubscriptions, newClients: a.newClients + c.newClients }),
        { memberId: null, name: "Équipe", paid: 0, paidToday: 0, signed: 0, paidSubscriptions: 0, newClients: 0 },
      );
  const com = opCommission(line.paid, line.newClients);

  // Sur la semaine : KYC du conseiller (ou de l'équipe) ; la carte se recalcule seule ensuite (KycWeekCard)
  const mineKyc = expertId ? kycWeek.filter((k) => k.memberId === expertId) : kycWeek;
  const kycTotals = { eligible: mineKyc.reduce((n, k) => n + k.eligible, 0), kyc: mineKyc.reduce((n, k) => n + k.kyc, 0) };
  const kycToday = days[days.length - 1].kyc;

  const hidden = s.params;
  const you = expert ? "vous" : "l'équipe";

  return (
    <section className="pv">
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Sales.</h1>
      <p className="subtitle">Ce qui fait votre commission, et vos 7 derniers jours.</p>
      <DashboardTabs current={BASE} />
      <SalesTabs current={BASE} query={s.query} />

      <div className="sl-who">
        <ScopeSelect action={BASE} name="expert" label="Conseiller" options={s.expertOptions} value={expertId ?? ""} hidden={{ ...hidden, expert: null }} />
        <p className="cell-sub">
          {expert ? <>Les chiffres de <strong>{expert.label}</strong>.</> : <>Les chiffres de <strong>toute l&apos;équipe</strong>.</>}
          {" "}Mis à jour toutes les heures (synchro Attio à 45).
          {!expert && s.mine.length === 0 && " Choisissez un conseiller pour voir ses chiffres et sa commission."}
        </p>
      </div>

      <h2 className="section-title">Ce qui fait {expert ? "votre" : "la"} commission.</h2>
      <p className="section-text">
        Deux cartes se lisent sur une opération, la troisième sur une semaine : chaque filtre est posé au-dessus de ce
        qu&apos;il change. Montants indicatifs, au barème de l&apos;onglet Commissions.
      </p>
      <div className="sl-scopes">
        <div className="sl-scope-box sl-scope-op">
          <div className="sl-scope-head">
            {op ? (
              <ScopeSelect action={BASE} name="op" label="Sur l'opération" options={s.operationOptions} value={op.id} hidden={{ ...hidden, op: null }} />
            ) : (
              <span className="cell-sub">Aucune opération synchronisée depuis Attio.</span>
            )}
          </div>
          <div className="sl-scope-cards">
            <div className="kpi-card">
              <span className="kpi-label">Collecte payée<InfoTip text={`Souscriptions payées de l'opération dont le conseiller est le closer (Conseiller 1 de la souscription). Commission indicative : ${pct(INDICATIVE_RATE)} de la collecte payée (premier palier du barème ; le calcul exact est dans l'onglet Commissions).`} /></span>
              <span className="kpi-value">{fmtEurCompact(line.paid)}</span>
              {expert ? (
                <span className="kpi-sub sl-gain">≈ {fmtEur(line.paid * INDICATIVE_RATE)} de commission</span>
              ) : (
                <span className="kpi-sub">{fmtInt(line.paidSubscriptions)} souscriptions payées · {fmtEurCompact(line.signed)} signés</span>
              )}
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Nouveaux clients<InfoTip text={`Personnes dont c'est la première opération (souscription payée, closer = le conseiller). Bonus à partir de ${BONUS_MIN} : 20 € par nouveau client jusqu'à 30, 30 € de 31 à 40, 40 € au-delà ; les ${BONUS_MIN} premiers comptent dès que le palier est atteint.`} /></span>
              <span className="kpi-value">{fmtInt(line.newClients)}{expert && <span className="kpi-value-sub"> / {BONUS_MIN}</span>}</span>
              {expert ? (
                <>
                  <Progress value={line.newClients} max={BONUS_MIN} />
                  <span className={line.newClients >= BONUS_MIN ? "kpi-sub sl-gain" : "kpi-sub"}>
                    {line.newClients >= BONUS_MIN ? `Palier atteint : ≈ ${fmtEur(com.bonus)} de bonus` : `Encore ${fmtInt(BONUS_MIN - line.newClients)} pour débloquer le bonus`}
                  </span>
                </>
              ) : (
                <span className="kpi-sub">sur l&apos;opération, tous closers confondus</span>
              )}
            </div>
          </div>
        </div>
        <KycWeekCard
          key={`${expertId ?? "equipe"}-${s.week}`}
          expertId={expertId}
          showGoal={!!expert}
          weeks={s.weeks}
          week={s.week}
          currentWeek={mondayOf(today)}
          totals={kycTotals}
          todayKyc={kycToday}
        />
      </div>

      <h2 className="section-title">{expert ? "Vos" : "Les"} 7 derniers jours.</h2>
      <p className="section-text">
        Toutes opérations confondues, aujourd&apos;hui à droite. Cliquez une ligne pour voir son évolution sur {DAYS} jours.
      </p>
      <SalesWeekTable groups={GROUPS} days={days.map(({ day, ...v }) => ({ day, values: v }))} today={today} />

      <p className="footnote">
        Sources : Attio (leads, R0, R1, conseiller, assigné), Hub via Attio (comptes, KYC, souscriptions), Sonik
        (appels, rattachés par le nom du sales ; pas les appels Allo). Rafraîchi toutes les heures. Les montants de
        commission sont indicatifs : le calcul qui fait foi est celui de l&apos;onglet Commissions (semaine du{" "}
        {frDate(s.week)} pour les KYC).
      </p>
    </section>
  );
}
