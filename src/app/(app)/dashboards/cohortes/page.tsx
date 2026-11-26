import Link from "next/link";
import { requireView } from "@/lib/auth/views";
import { CohortTrends, type TrendPanel } from "@/components/charts/CohortTrends";
import { CohortSnapshotTable, PhotoSwitch } from "@/components/dashboards/CohortSnapshot";
import { CohortTable } from "@/components/dashboards/CohortTable";
import { CohortTargets } from "@/components/dashboards/CohortTargets";
import { DashboardTabs } from "@/components/dashboards/DashboardTabs";
import { FiltersForm } from "@/components/dashboards/FiltersForm";
import { InfoTip } from "@/components/InfoTip";
import { parsePhoto, type SnapRow } from "@/lib/cohortSnapshot";
import { DEF } from "@/lib/definitions";
import { parseFilters, todayParisDate, type SearchParams } from "@/lib/filters";
import { fmtInt } from "@/lib/format";
import { getCohortChannels } from "@/lib/queries/acquisition";
import { getCohortSnapshots } from "@/lib/queries/maturity";
import { getCohorts, getCohortsAtAge, getCohortFlags, getFilterOptions, getUndatedHub, hubSignupColumn, type CohortBase } from "@/lib/queries/dashboards";
import { getOperationOptions } from "@/lib/queries/levees";

export const metadata = { title: "Vue cohortes — Portail Démo" };

const BASE = "/dashboards/cohortes";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Petits graphiques de l'évolution : taille des cohortes, puis taux de chaque étape suivie. */
const LEAD_PANELS: TrendPanel[] = [
  { key: "leads", title: "Leads" },
  { key: "r0", title: "% R0" },
  { key: "r1", title: "% R1" },
  { key: "hub", title: "% Compte Hub" },
  { key: "kyc", title: "% KYC" },
  { key: "clients", title: "% Clients" },
  { key: "repeaters", title: "% Repeaters" },
];
const HUB_PANELS: TrendPanel[] = [
  { key: "leads", title: "Inscrits Hub" },
  { key: "kyc", title: "% KYC" },
  { key: "clients", title: "% Clients" },
  { key: "repeaters", title: "% Repeaters" },
];

const BASES: { key: CohortBase; label: string; text: string }[] = [
  {
    key: "lead",
    label: "Date d'entrée du lead",
    text: "Leads investisseurs regroupés par semaine ou mois d'entrée, et ce qu'ils sont devenus depuis.",
  },
  {
    key: "hub",
    label: "Date d'inscription sur Hub",
    text: "Personnes inscrites sur Hub, regroupées par semaine ou mois d'inscription, et ce qu'elles sont devenues depuis (KYC, clients, repeaters). Une personne compte une fois : avec deux comptes (nom propre et société), elle entre dans la cohorte de sa première inscription.",
  },
];

/**
 * Tableaux de bord · Vue cohortes : on suit une génération (leads entrés, ou comptes Hub ouverts, la même semaine
 * ou le même mois) et on regarde jusqu'où elle est allée. Les % se lisent sur la cohorte.
 */
export default async function CohortsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireView("/dashboards/cohortes");
  const sp = await searchParams;
  const filters = parseFilters(sp);
  const base: CohortBase = one(sp.base) === "hub" ? "hub" : "lead";
  const today = todayParisDate();
  const photo = parsePhoto(sp, today);
  const [leadRows, hubRows, leadChannels, hubChannels, ageRows, options, undated, signupColumn, targets, snaps, operations] = await Promise.all([
    getCohorts(filters, "lead"),
    getCohorts(filters, "hub"),
    getCohortChannels(filters, "lead"),
    getCohortChannels(filters, "hub"),
    getCohortsAtAge(filters, base),
    getFilterOptions(),
    base === "hub" ? getUndatedHub(filters) : Promise.resolve(0),
    hubSignupColumn(),
    base === "lead" ? getCohortFlags(filters) : Promise.resolve(null),
    photo ? getCohortSnapshots(filters, base, [photo.date, today]) : Promise.resolve(null),
    getOperationOptions(),
  ]);
  const rows = base === "hub" ? hubRows : leadRows;
  // Mode « Comparer à une photo passée » : chaque cohorte d'aujourd'hui face à elle-même à la date de la photo
  const snapRows: SnapRow[] = [];
  if (photo && snaps) {
    const then = new Map((snaps.rows.get(photo.date) ?? []).map((r) => [r.start, r]));
    for (const { start, label, ...now } of snaps.rows.get(today) ?? []) {
      const t = then.get(start);
      snapRows.push({ start, label, now, then: t ? { leads: t.leads, r0: t.r0, r1: t.r1, hub: t.hub, kyc: t.kyc, clients: t.clients, repeaters: t.repeaters } : null });
    }
  }

  /** Lien vers l'autre base en gardant les filtres. */
  const baseHref = (b: CohortBase) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (k !== "base" && one(v)) u.set(k, one(v));
    if (b === "hub") u.set("base", "hub");
    const q = u.toString();
    return `${BASE}${q ? `?${q}` : ""}`;
  };
  const current = BASES.find((b) => b.key === base)!;
  const fileName = `cohortes-${base === "hub" ? "comptes-hub" : "leads"}-${filters.granularity === "month" ? "mois" : "semaine"}-${today}.csv`;

  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Vue cohortes.</h1>
      <p className="subtitle">Ce que devient une génération de leads, semaine après semaine ou mois après mois.</p>
      <DashboardTabs current={BASE} />

      <p className="section-text view-intro">
        <strong>Lecture par cohorte.</strong> Une ligne = les personnes arrivées la même semaine ou le même mois ; les
        colonnes disent jusqu&apos;où elles sont allées depuis, quelle que soit la date de chaque étape. La cohorte de
        septembre peut compléter ses KYC en septembre, puis en octobre. Pour compter ce qui s&apos;est passé sur une
        période, passez par la <Link href="/dashboards">Vue globale →</Link>
      </p>

      <div className="cohort-base" role="radiogroup" aria-label="Date qui définit la cohorte">
        <span className="cohort-base-label">
          Cohorte par
          <InfoTip text={base === "hub" ? DEF.cohortHub : DEF.leads} />
        </span>
        <div className="switch">
          {BASES.map((b) => (
            <Link
              key={b.key}
              href={baseHref(b.key)}
              role="radio"
              aria-checked={b.key === base}
              className={b.key === base ? "switch-opt switch-on" : "switch-opt"}
            >
              {b.label}
            </Link>
          ))}
        </div>
      </div>
      <p className="section-text">
        {current.text} Les % se lisent sur la cohorte ; le cumul repart du début de la plage choisie
        {base === "hub" ? " (la plage porte sur la date d'inscription)" : ""}.
      </p>

      <FiltersForm
        action={BASE}
        filters={filters}
        options={options}
        hidden={{ ...(base === "hub" ? { base: "hub" } : {}), ...(photo ? { photo: photo.key } : {}) }}
        operations={operations}
      />
      {targets && (
        <>
          <h2 className="section-title">Ce qu&apos;il reste à traiter.</h2>
          <p className="section-text">
            Repérez une cohorte faible dans le tableau, puis choisissez-la ici avec l&apos;étape concernée : la barre se
            remplit de ce qui ne relève plus d&apos;un appel ; sa partie vide, c&apos;est ce qu&apos;il reste à aller chercher.
          </p>
          <CohortTargets rows={targets.rows} hasLost={targets.hasLost} hasPlanned={targets.hasPlanned} sp={sp} />
        </>
      )}
      <h2 className="section-title">L&apos;évolution des cohortes.</h2>
      <p className="section-text">
        Une barre par cohorte, un graphique par étape avec sa propre échelle : la taille de chaque cohorte, puis la part
        qui a atteint l&apos;étape. Le pointillé est la moyenne de la plage (ligne Total du tableau) ; la cohorte en
        cours, encore partielle, est en clair. Survolez une barre pour le détail, cliquez sur un graphique pour l&apos;agrandir.
      </p>
      <h3 className="ct-heading">Par date d&apos;entrée du lead.</h3>
      <CohortTrends rows={leadRows} panels={LEAD_PANELS} granularity={filters.granularity} today={today} channelRows={leadChannels} baseName="Leads" scope="par date d'entrée du lead" />
      <h3 className="ct-heading">Par date d&apos;inscription sur Hub.</h3>
      <CohortTrends rows={hubRows} panels={HUB_PANELS} granularity={filters.granularity} today={today} channelRows={hubChannels} baseName="Inscrits Hub" scope="par date d'inscription sur Hub" />
      <h2 className="section-title" id="tableau">Toutes les cohortes.</h2>
      <p className="section-text">
        Pour savoir si la situation s&apos;améliore, comparez le tableau du jour à sa photo d&apos;il y a une semaine ou
        un mois : chaque cohorte face à elle-même, étape par étape, avec l&apos;écart en points.
      </p>
      <PhotoSwitch action={`${BASE}#tableau`} sp={sp} photo={photo} today={today} />
      {photo && snaps ? (
        <CohortSnapshotTable rows={snapRows} base={base} granularity={filters.granularity} photo={photo} undated={snaps.undated} />
      ) : (
        <CohortTable rows={rows} ageRows={ageRows} today={today} granularity={filters.granularity} base={base} fileName={fileName} />
      )}
      {base === "hub" && (
        <p className="section-note">
          {signupColumn
            ? `Date d'inscription : colonne ${signupColumn} du profil Hub ; à défaut, création du plus ancien compte, puis premier KYC.`
            : "Date d'inscription Hub pas encore synchronisée : création du plus ancien compte, à défaut premier KYC."}
          {undated > 0 && ` ${fmtInt(undated)} personnes inscrites n'ont aucune de ces dates : elles ne figurent dans aucune cohorte.`}
        </p>
      )}

      <p className="footnote">
        Sources : Attio, synchronisé toutes les heures. La cohorte en cours est partielle. Le détail de chaque calcul
        s&apos;affiche au survol du « i ».
      </p>
    </section>
  );
}
