"use client";

import { useEffect, useState } from "react";
import { InfoTip } from "@/components/InfoTip";
import { DEF } from "@/lib/definitions";
import { fmtEurCompact, fmtInt, fmtPct } from "@/lib/format";
import { COHORT_AGE_DAYS } from "@/lib/cohortAge";
import type { CohortAgeRow, CohortBase, CohortRow } from "@/lib/queries/dashboards";

type Step = "r0" | "r1" | "hub" | "kyc" | "clients" | "repeaters";

/** Étapes du funnel, dans l'ordre du parcours (mêmes étapes que le funnel cumulé). */
const ALL_STEPS: { key: Step; name: string; def: string }[] = [
  { key: "r0", name: "R0", def: DEF.r0 },
  { key: "r1", name: "R1", def: DEF.r1 },
  { key: "hub", name: "Hub", def: DEF.hub },
  { key: "kyc", name: "KYC", def: DEF.kyc },
  { key: "clients", name: "Clients", def: DEF.clients },
  { key: "repeaters", name: "Repeaters", def: DEF.repeaters },
];
/** Cohortes Hub : la base est déjà le compte Hub, on suit ce qui vient après. */
const STEPS_FOR: Record<CohortBase, Step[]> = {
  lead: ["r0", "r1", "hub", "kyc", "clients", "repeaters"],
  hub: ["kyc", "clients", "repeaters"],
};

type Group = "count" | "cumul" | "rate" | "age";
const AGE_WEEKS = Math.round(COHORT_AGE_DAYS / 7);
const GROUPS: { key: Group; label: string; help: string }[] = [
  { key: "count", label: "Nombres", help: "Combien de personnes de la cohorte ont atteint chaque étape, et ce qu'elles ont investi." },
  { key: "cumul", label: "Cumul", help: "Cumul depuis la première cohorte affichée." },
  { key: "rate", label: "Taux", help: "Part de la cohorte ayant atteint chaque étape." },
  {
    key: "age",
    label: `À ${AGE_WEEKS} semaines`,
    help: `Part de la cohorte ayant atteint chaque étape dans les ${COHORT_AGE_DAYS} jours après son entrée : toutes les cohortes au même âge, comparables entre elles.`,
  },
];
type Visible = Record<Group, boolean>;
const ALL_VISIBLE: Visible = { count: true, cumul: true, rate: true, age: true };

/** Colonnes affichées, mémorisées dans le navigateur. */
const GROUPS_KEY = "cohort-groups-v1";
/** En dessous de ce nombre de personnes, une cohorte est trop petite pour être colorée. */
const MIN_BASE = 10;

/**
 * Échelle de couleurs : écart d'un taux à la moyenne de sa colonne, en % de cette moyenne. Du rouge (bien en dessous)
 * au vert (au-dessus), puis bleu pour l'exceptionnel ; entre −10 % et +10 %, pas de couleur. Les niveaux forts portent
 * aussi ▾ / ▴, pour ne pas reposer sur la seule couleur.
 */
const HEAT: { level: number; from: number; label: string }[] = [
  { level: 3, from: 0.5, label: "+50 % et plus" },
  { level: 2, from: 0.25, label: "+25 à +50 %" },
  { level: 1, from: 0.1, label: "+10 à +25 %" },
  { level: 0, from: -0.1, label: "± 10 %" },
  { level: -1, from: -0.25, label: "−10 à −25 %" },
  { level: -2, from: -0.5, label: "−25 à −50 %" },
  { level: -3, from: -Infinity, label: "−50 % et moins" },
];
/**
 * En dessous de ce nombre de personnes attendues (moyenne × taille de la cohorte), l'écart tient à une ou deux
 * personnes : pas de couleur (cas fréquent des clients et repeaters).
 */
const MIN_EXPECTED = 3;
/** Niveau de couleur d'un taux face à la moyenne de sa colonne (null = pas de couleur : trop peu de personnes). */
function heatLevel(rate: number, avg: number, base: number): number | null {
  if (base < MIN_BASE || avg <= 0 || avg * base < MIN_EXPECTED) return null;
  const gap = rate / avg - 1;
  return HEAT.find((h) => gap >= h.from)!.level;
}
const heatClass = (level: number | null) => (level == null || level === 0 ? "" : `heat heat-${level > 0 ? "p" : "m"}${Math.abs(level)}`);
const heatMark = (level: number | null) =>
  level != null && level <= -2 ? <span className="heat-mark" aria-label="nettement sous la moyenne">▾ </span>
  : level != null && level >= 2 ? <span className="heat-mark" aria-label="nettement au-dessus de la moyenne">▴ </span>
  : null;

const pct = (v: number) => fmtPct(Math.round(v * 1000), 1000);
const nfCsv = new Intl.NumberFormat("fr-FR", { useGrouping: false, maximumFractionDigits: 4 });

/**
 * Tableau de cohortes : une ligne par semaine / mois (d'entrée du lead ou d'ouverture du compte Hub).
 * Groupes de colonnes qu'on affiche ou masque d'un clic : nombres, cumul, taux, taux à 4 semaines. Chaque taux est
 * coloré selon son écart à la moyenne pondérée de sa colonne (échelle HEAT, du rouge au bleu). Export CSV de toutes
 * les colonnes, quel que soit l'affichage.
 */
export function CohortTable({
  rows,
  granularity,
  base = "lead",
  fileName,
  ageRows = [],
  today,
}: {
  rows: CohortRow[];
  /** Mêmes cohortes, étapes comptées seulement si atteintes dans les COHORT_AGE_DAYS jours après l'entrée. */
  ageRows?: CohortAgeRow[];
  /** Jour courant (AAAA-MM-JJ, heure de Paris) : une cohorte n'est mesurable à l'âge fixé qu'une fois cet âge atteint. */
  today: string;
  granularity: "week" | "month";
  base?: CohortBase;
  fileName: string;
}) {
  const [visible, setVisible] = useState<Visible>(ALL_VISIBLE);

  useEffect(() => {
    try {
      const groups = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "null");
      if (groups && typeof groups === "object") {
        const next = { ...ALL_VISIBLE };
        for (const g of GROUPS) if (typeof groups[g.key] === "boolean") next[g.key] = groups[g.key];
        if (Object.values(next).some(Boolean)) setVisible(next);
      }
    } catch {
      /* stockage indisponible : on garde les valeurs par défaut */
    }
  }, []);

  const save = (key: string, value: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* stockage indisponible : le réglage vaut pour la page ouverte */
    }
  };
  const toggle = (g: Group) => {
    const next = { ...visible, [g]: !visible[g] };
    if (!Object.values(next).some(Boolean)) return; // au moins un groupe reste affiché
    setVisible(next);
    save(GROUPS_KEY, next);
  };

  if (rows.length === 0) return <div className="card-empty">Aucune cohorte pour ces filtres.</div>;

  const steps = ALL_STEPS.filter((s) => STEPS_FOR[base].includes(s.key));
  const baseName = base === "hub" ? "Inscrits Hub" : "Leads";
  const baseDef = base === "hub" ? DEF.cohortHub : DEF.leads;
  const periodName = granularity === "month" ? "mois" : "semaine";

  const tot = rows.reduce(
    (t, r) => ({
      leads: t.leads + r.leads, kyc: t.kyc + r.kyc, r0: t.r0 + r.r0, r1: t.r1 + r.r1,
      hub: t.hub + r.hub, clients: t.clients + r.clients, repeaters: t.repeaters + r.repeaters,
      invested: t.invested + r.invested,
    }),
    { leads: 0, kyc: 0, r0: 0, r1: 0, hub: 0, clients: 0, repeaters: 0, invested: 0 },
  );
  // Moyenne de référence = taux pondéré de la plage affichée (= ligne Total)
  const avg = (s: Step) => (tot.leads > 0 ? tot[s] / tot.leads : 0);

  // À âge fixé : mesurable quand la dernière personne de la cohorte a atteint cet âge
  const ageBy = new Map(ageRows.map((a) => [a.start, a]));
  const measurableOn = (start: string) => {
    const d = new Date(`${start}T00:00:00Z`);
    if (granularity === "month") d.setUTCMonth(d.getUTCMonth() + 1);
    else d.setUTCDate(d.getUTCDate() + 7);
    d.setUTCDate(d.getUTCDate() - 1 + COHORT_AGE_DAYS);
    return d.toISOString().slice(0, 10);
  };
  const ageOf = (r: CohortRow) => (measurableOn(r.start) <= today ? ageBy.get(r.start) ?? null : null);
  const frDay = (d: string) => d.split("-").reverse().join("/");
  // Moyenne à âge fixé : sur les seules cohortes mesurables
  const ageTot = rows.reduce(
    (t, r) => {
      const a = ageOf(r);
      if (!a) return t;
      t.leads += r.leads;
      for (const s of ALL_STEPS) t[s.key] += a[s.key];
      return t;
    },
    { leads: 0, r0: 0, r1: 0, hub: 0, kyc: 0, clients: 0, repeaters: 0 } as Record<"leads" | Step, number>,
  );

  // Cumuls ligne à ligne (réutilisés pour l'affichage et l'export)
  let cumBase = 0;
  let cumKyc = 0;
  const lines = rows.map((r) => {
    cumBase += r.leads;
    cumKyc += r.kyc;
    return { r, cumBase, cumKyc };
  });

  const countCols = 2 + steps.length;
  const cumulCols = 3;
  /** Première colonne visible d'un groupe : trait de séparation à gauche. */
  const sep = (g: Group) => (g === "count" ? "" : "col-sep");

  const body = lines.map(({ r, cumBase: cb, cumKyc: ck }) => (
    <tr key={r.start}>
      <td>{r.label}</td>
      {visible.count && (
        <>
          <td className="num">{fmtInt(r.leads)}</td>
          {steps.map((s) => <td key={s.key} className="num">{fmtInt(r[s.key])}</td>)}
          <td className="num">{r.invested > 0 ? fmtEurCompact(r.invested) : "·"}</td>
        </>
      )}
      {visible.cumul && (
        <>
          <td className={`num ${sep("cumul")}`}>{fmtInt(cb)}</td>
          <td className="num">{fmtInt(ck)}</td>
          <td className="num">{fmtPct(ck, cb)}</td>
        </>
      )}
      {visible.rate &&
        steps.map((s, i) => {
          const level = heatLevel(r.leads > 0 ? r[s.key] / r.leads : 0, avg(s.key), r.leads);
          return (
            <td
              key={s.key}
              className={["num", i === 0 ? sep("rate") : "", heatClass(level)].filter(Boolean).join(" ")}
              title={`${fmtPct(r[s.key], r.leads)} contre ${pct(avg(s.key))} en moyenne`}
            >
              {heatMark(level)}
              {fmtPct(r[s.key], r.leads)}
            </td>
          );
        })}
      {visible.age &&
        steps.map((s, i) => {
          const a = ageOf(r);
          const ageAvg = ageTot.leads > 0 ? ageTot[s.key] / ageTot.leads : 0;
          const level = a ? heatLevel(r.leads > 0 ? a[s.key] / r.leads : 0, ageAvg, r.leads) : null;
          return (
            <td
              key={s.key}
              className={["num", i === 0 ? sep("age") : "", a ? heatClass(level) : "cell-muted"].filter(Boolean).join(" ")}
              title={
                a
                  ? `${fmtInt(a[s.key])} sur ${fmtInt(r.leads)} en ${COHORT_AGE_DAYS} jours (${pct(ageAvg)} en moyenne)`
                  : `Mesurable à partir du ${frDay(measurableOn(r.start))}`
              }
            >
              {a && heatMark(level)}
              {a ? fmtPct(a[s.key], r.leads) : "…"}
            </td>
          );
        })}
    </tr>
  ));

  const exportCsv = () => {
    const header = [
      `Cohorte (${periodName})`, "Début", baseName, ...steps.map((s) => s.name), "Investi (€)",
      `Cumul ${base === "hub" ? "inscrits Hub" : "leads"}`, "Cumul KYC", "Cumul % KYC", ...steps.map((s) => `% ${s.name}`),
      ...steps.map((s) => `% ${s.name} à ${AGE_WEEKS} semaines`),
    ];
    const ratio = (a: number, b: number) => (b > 0 ? nfCsv.format((100 * a) / b) : "");
    const data = lines.map(({ r, cumBase: cb, cumKyc: ck }) => [
      r.label, r.start, r.leads, ...steps.map((s) => r[s.key]), nfCsv.format(Math.round(r.invested)), cb, ck, ratio(ck, cb), ...steps.map((s) => ratio(r[s.key], r.leads)),
      ...steps.map((s) => {
        const a = ageOf(r);
        return a ? ratio(a[s.key], r.leads) : "";
      }),
    ]);
    const cell = (v: string | number) => {
      const t = String(v);
      return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    // Séparateur « ; » et virgule décimale : s'ouvre tel quel dans Excel en français
    const csv = "﻿" + [header, ...data].map((l) => l.map(cell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="cohort-toolbar">
        <div className="cohort-groups" role="group" aria-label="Groupes de colonnes affichés">
          <span className="cohort-groups-label">Colonnes :</span>
          {GROUPS.map((g) => (
            <button
              key={g.key}
              type="button"
              className={visible[g.key] ? "chip chip-on" : "chip"}
              aria-pressed={visible[g.key]}
              title={g.help}
              onClick={() => toggle(g.key)}
            >
              {visible[g.key] ? "✓ " : ""}
              {g.label}
            </button>
          ))}
        </div>
        <div className="cohort-actions">
          <button type="button" className="btn-secondary btn-small" onClick={exportCsv}>
            Exporter en CSV
          </button>
        </div>
      </div>
      <div className="table-scroll table-freeze">
        <table className="table table-compact cohort-table">
          <thead>
            <tr className="cohort-group-row">
              <th aria-hidden="true" />
              {visible.count && <th colSpan={countCols} className="cohort-group">Nombres</th>}
              {visible.cumul && <th colSpan={cumulCols} className={`cohort-group ${sep("cumul")}`}>Cumul</th>}
              {visible.rate && (
                <th colSpan={steps.length} className={`cohort-group ${sep("rate")}`}>
                  Taux · % de la cohorte
                </th>
              )}
              {visible.age && (
                <th colSpan={steps.length} className={`cohort-group ${sep("age")}`}>
                  Taux à {AGE_WEEKS} semaines
                  <InfoTip text={GROUPS.find((g) => g.key === "age")!.help} />
                </th>
              )}
            </tr>
            <tr>
              <th>Cohorte ({periodName})</th>
              {visible.count && (
                <>
                  <th className="num">{baseName}<InfoTip text={baseDef} /></th>
                  {steps.map((s) => (
                    <th key={s.key} className="num">{s.name}<InfoTip text={s.def} /></th>
                  ))}
                  <th className="num">Investi<InfoTip text={DEF.investi} /></th>
                </>
              )}
              {visible.cumul && (
                <>
                  <th className={`num ${sep("cumul")}`}>Cumul {base === "hub" ? "inscrits Hub" : "leads"}</th>
                  <th className="num">Cumul KYC</th>
                  <th className="num">Cumul % KYC</th>
                </>
              )}
              {visible.rate &&
                steps.map((s, i) => (
                  <th key={s.key} className={i === 0 ? `num ${sep("rate")}` : "num"}>
                    % {s.name}
                    {!visible.count && <InfoTip text={s.def} />}
                  </th>
                ))}
              {visible.age &&
                steps.map((s, i) => (
                  <th key={s.key} className={i === 0 ? `num ${sep("age")}` : "num"}>% {s.name}</th>
                ))}
            </tr>
          </thead>
          <tbody>{body}</tbody>
          <tfoot>
            <tr>
              <td>Total · moyenne</td>
              {visible.count && (
                <>
                  <td className="num">{fmtInt(tot.leads)}</td>
                  {steps.map((s) => <td key={s.key} className="num">{fmtInt(tot[s.key])}</td>)}
                  <td className="num">{fmtEurCompact(tot.invested)}</td>
                </>
              )}
              {visible.cumul && <td className={`num ${sep("cumul")}`} colSpan={cumulCols} />}
              {visible.rate &&
                steps.map((s, i) => (
                  <td key={s.key} className={i === 0 ? `num ${sep("rate")}` : "num"}>{fmtPct(tot[s.key], tot.leads)}</td>
                ))}
              {visible.age &&
                steps.map((s, i) => (
                  <td key={s.key} className={i === 0 ? `num ${sep("age")}` : "num"}>{fmtPct(ageTot[s.key], ageTot.leads)}</td>
                ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {(visible.rate || visible.age) && (
        <div className="section-note heat-legend">
          <span>Écart à la moyenne de la colonne :</span>
          <ul aria-label="Légende des couleurs">
            {[...HEAT].reverse().map((h) => (
              <li key={h.level} className={heatClass(h.level) || "heat-none"}>
                {heatMark(h.level)}
                {h.label}
              </li>
            ))}
          </ul>
          <span>
            Chaque taux est comparé à la moyenne de sa colonne (ligne Total). Pas de couleur pour une cohorte de moins de {MIN_BASE}{" "}
            personnes, ni quand la moyenne y prévoit moins de {MIN_EXPECTED} personnes (souvent clients et repeaters) :
            l&apos;écart tiendrait à une ou deux personnes. Dans « Taux », les cohortes récentes n&apos;ont pas encore eu le temps de
            convertir : leur rouge est attendu ; « À {AGE_WEEKS} semaines » les compare au même âge.
          </span>
        </div>
      )}
      {visible.age && (
        <p className="section-note">
          <strong>Taux à {AGE_WEEKS} semaines</strong> : part de la cohorte qui a atteint l&apos;étape dans les{" "}
          {COHORT_AGE_DAYS} jours suivant son entrée, d&apos;après la date de chaque étape. Toutes les cohortes sont
          ainsi lues au même âge : c&apos;est la colonne à regarder pour savoir si une cohorte fait mieux que les
          précédentes. « … » = pas encore mesurable (sa dernière personne n&apos;a pas {AGE_WEEKS} semaines) ; une étape
          sans date n&apos;est pas comptée. Moyenne (ligne Total) sur les seules cohortes mesurables.
        </p>
      )}
    </>
  );
}
