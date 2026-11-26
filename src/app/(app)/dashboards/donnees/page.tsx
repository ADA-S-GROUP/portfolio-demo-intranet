import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { fmtEurCompact, fmtInt, fmtPct } from "@/lib/format";
import { DataChecks } from "@/components/dashboards/DataChecks";
import { SEVERITIES, dataCheck, type Severity } from "@/lib/dataChecks";
import { getInvestedReconciliation } from "@/lib/queries/acquisition";
import { getCheckSummaries, getHubMirror } from "@/lib/queries/dataChecks";
import { getFillChecks, getRetired } from "@/lib/queries/donnees";

export const metadata = { title: "Santé des données — Portail Démo" };

const BASE = "/dashboards/donnees";

/** Sous ce taux de remplissage, un champ est signalé. */
const FILL_ALERT = 0.9;

/** Les règles de saisie qui conditionnent la justesse de tous les tableaux de bord. */
const RULES: { title: string; text: string }[] = [
  {
    title: "Une personne = une fiche People, reliée à son profil Hub.",
    text: "C'est la colonne vertébrale : souscription → compte → profil Hub → fiche People. Un maillon manquant et l'argent ne remonte ni à un canal, ni à un conseiller, ni au funnel. Pas de doublon de fiche : fusionner plutôt que recréer.",
  },
  {
    title: "Des UTM propres sur chaque lien.",
    text: "utm_source dans la liste de référence (meta_ads, google_ads, linkedin…), utm_medium = paid ou organic, utm_campaign = identifiant de campagne, utm_content = identifiant de publicité. Sans UTM, renseigner la source trackée dans Attio.",
  },
  {
    title: "Les dates de R0 et de R1 saisies le jour même.",
    text: "Ce sont les seules preuves d'un rendez-vous : le funnel, les coûts par rendez-vous et les cohortes en dépendent. Un lead qui ouvre un compte sans date de R1 est presque toujours un oubli.",
  },
  {
    title: "Un conseiller et un « Assigné à » sur chaque lead suivi.",
    text: "Dès le R0 pour l'assigné, dès le compte Hub pour le conseiller : c'est ce qui permet à chacun de suivre son pipe (Vue globale, Levées).",
  },
  {
    title: "Le bon type de personne.",
    text: "Seules les fiches de type Investor entrent dans le funnel et la répartition par canal : un investisseur saisi avec un autre type disparaît des chiffres, sa collecte comprise.",
  },
];

/** Tableau de bord Santé des données : ce qui fausse les chiffres, à corriger dans Attio (ou Hub). */
export default async function DataHealthPage() {
  await requireView("/dashboards/donnees");
  const mirror = await getHubMirror();
  const [recon, fills, summaries, retired] = await Promise.all([
    getInvestedReconciliation(),
    getFillChecks(),
    getCheckSummaries(mirror),
    getRetired(),
  ]);

  const unattributed = recon.collected - recon.attributed;
  const lowFills = fills.filter((f) => f.total > 0 && f.filled / f.total < FILL_ALERT).length;
  const bySeverity = (s: Severity) => {
    const list = summaries.filter((c) => c.total > 0 && dataCheck(c.key)?.severity === s);
    return { checks: list.length, cases: list.reduce((n, c) => n + c.total, 0) };
  };
  const critical = bySeverity("critical");
  const warning = bySeverity("warning");
  const plural = (n: number, word: string) => `${fmtInt(n)} ${word}${n > 1 ? "s" : ""}`;
  // Miroir Hub (ETL toutes les heures à 45) vieux de plus de 6 heures : la ligne Hub de l'ETL ne tourne plus.
  const mirrorStale = mirror.ageMinutes !== null && mirror.ageMinutes > 6 * 60;

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Santé des données.</h1>
      <p className="subtitle">Ce qui manque ou cloche dans Attio et Hub, et fausse les tableaux de bord. À corriger à la source.</p>
      <DashboardTabs current={BASE} />

      <div className="dh-kpis">
        <div className={unattributed > 0 ? "kpi-card dh-alert" : "kpi-card"}>
          <span className="kpi-label">Collecte non rattachée</span>
          <span className="kpi-value">{fmtEurCompact(unattributed)}</span>
          <span className="kpi-sub">{fmtPct(unattributed, recon.collected)} des {fmtEurCompact(recon.collected)} collectés ne remontent à aucun lead investisseur</span>
        </div>
        <div className={critical.cases > 0 ? "kpi-card dh-alert" : "kpi-card"}>
          <span className="kpi-label">Anomalies critiques</span>
          <span className="kpi-value">{fmtInt(critical.cases)}</span>
          <span className="kpi-sub">{critical.checks > 0 ? `sur ${plural(critical.checks, "contrôle")}` : "aucun contrôle critique en défaut"}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">À corriger</span>
          <span className="kpi-value">{fmtInt(warning.cases)}</span>
          <span className="kpi-sub">{warning.checks > 0 ? `sur ${plural(warning.checks, "contrôle")}` : "rien à corriger"}</span>
        </div>
        <div className={lowFills > 0 ? "kpi-card dh-alert" : "kpi-card"}>
          <span className="kpi-label">Champs sous {Math.round(FILL_ALERT * 100)} %</span>
          <span className="kpi-value">{fmtInt(lowFills)}</span>
          <span className="kpi-sub">sur {fills.length} champs clés suivis</span>
        </div>
      </div>
      {unattributed > 0 && (
        <p className="section-text dh-recon">
          Collecte non rattachée :{" "}
          {[
            recon.noProfile > 0 && `${fmtEurCompact(recon.noProfile)} sur des comptes sans profil Hub`,
            recon.noPerson > 0 && `${fmtEurCompact(recon.noPerson)} sur des profils sans fiche People`,
            recon.notInvestor > 0 && `${fmtEurCompact(recon.notInvestor)} sur des fiches qui ne sont pas de type Investor`,
          ]
            .filter(Boolean)
            .join(" ; ")}
          . Absente de la somme investie par canal (<Link href="/dashboards/acquisition">Acquisition</Link>) et des filtres par expert.
        </p>
      )}

      <h2 className="section-title">Contrôles.</h2>
      <p className="section-text">
        Les plus graves d&apos;abord, puis les plus nombreux. Ouvrez un contrôle pour voir ce qui est vérifié et ses
        valeurs, puis une valeur pour la liste des fiches avec leurs liens Attio et Hub (10 par 10). Ce qui a été supprimé de Hub est écarté des contrôles et regroupé à part. Gravité :{" "}
        {(Object.keys(SEVERITIES) as Severity[]).map((k, i) => (
          <span key={k}>
            {i > 0 && " · "}
            <strong>{SEVERITIES[k].label}</strong> = {SEVERITIES[k].help}
          </span>
        ))}
        .
      </p>
      {!mirror.ready ? (
        <p className="section-text dh-note">
          Contrôles conseiller ↔ segment Hub en attente : le miroir Hub (tables hub_users / hub_segments) n&apos;existe
          pas encore. Il est écrit par la ligne « Hub → SQL » de l&apos;ETL n8n (toutes les heures à 45).
        </p>
      ) : (
        mirrorStale && (
          <p className="section-text dh-note">
            Miroir Hub synchronisé le {mirror.syncedAt!.slice(8, 10)}/{mirror.syncedAt!.slice(5, 7)} à {mirror.syncedAt!.slice(11, 16)} :
            vérifiez la ligne « Hub → SQL » de l&apos;ETL n8n.
          </p>
        )
      )}
      <DataChecks summaries={summaries} />

      <h2 className="section-title">Remplissage du CRM.</h2>
      <p className="section-text">
        Chaque champ est mesuré sur la population où il devrait être rempli. En rouge : moins de{" "}
        {Math.round(FILL_ALERT * 100)} % de remplissage.
      </p>
      <div className="dh-fills">
        {fills.map((f) => {
          const rate = f.total > 0 ? f.filled / f.total : 1;
          const low = f.total > 0 && rate < FILL_ALERT;
          return (
            <div key={f.key} className={low ? "dh-fill dh-fill-low" : "dh-fill"}>
              <div className="dh-fill-head">
                <span className="dh-fill-label">{f.label}</span>
                <strong>{f.total > 0 ? fmtPct(f.filled, f.total) : "–"}</strong>
              </div>
              <span className="dh-bar" aria-hidden="true"><span style={{ width: `${rate * 100}%` }} /></span>
              <span className="cell-sub">
                {fmtInt(f.total - f.filled)} manquants sur {fmtInt(f.total)} {f.population}
              </span>
              <span className="dh-help">{f.help}</span>
            </div>
          );
        })}
      </div>

      <h2 className="section-title">Les 5 règles pour des chiffres justes.</h2>
      <ol className="dh-rules">
        {RULES.map((r) => (
          <li key={r.title}>
            <strong>{r.title}</strong>
            <span>{r.text}</span>
          </li>
        ))}
      </ol>

      <p className="footnote">
        {retired.people > 0 && (
          <>
            Fiches People retirées d&apos;Attio (supprimées, fusionnées ou plus « Investor ») : {fmtInt(retired.people)}, exclues
            partout
            {retired.profilesOnlyDeleted > 0 &&
              ` ; ${fmtInt(retired.profilesOnlyDeleted)} profil(s) Hub ne sont plus pointés que par une fiche retirée, à relier à la fiche restante`}
            .{retired.others && ` Également retirés et exclus : ${retired.others}.`}{" "}
          </>
        )}
        Sources : tables Attio synchronisées (obj_people, obj_profile_hub, obj_accounts), mart_investments,
        mart_investor_funnel, mart_paid_lead_campaign, obj_ad_spend_daily et le miroir Hub (hub_users,
        hub_segments, hub_accounts{mirror.ready && mirror.syncedAt ? `, synchronisé le ${mirror.syncedAt.slice(8, 10)}/${mirror.syncedAt.slice(5, 7)} à ${mirror.syncedAt.slice(11, 16)}` : ""}).
        Les corrections se font dans Attio ou Hub ; les chiffres suivent à la synchronisation suivante.
      </p>
    </section>
  );
}
