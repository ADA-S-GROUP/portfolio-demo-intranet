"use client";

import { useEffect, useState } from "react";
import {
  ALERT_PCTS,
  DEFAULT_ALERT_PCT,
  cohortAlerts,
  type AlertRef,
  type ChannelCohortRow,
  type CohortAlert,
  type Driver,
  type Metric,
} from "@/lib/cohortAlerts";
import { fmtInt, fmtPct } from "@/lib/format";
import type { CohortRow } from "@/lib/queries/dashboards";

/** Réglages mémorisés dans le navigateur (seuil, référence) : on les règle une fois, ils restent. */
const STORAGE_KEY = "cohort-alerts-v1";
const REFS: { key: AlertRef; label: string }[] = [
  { key: "previous", label: "la cohorte précédente" },
  { key: "average", label: "la moyenne des précédentes" },
];

const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const pctText = (v: number) => fmtPct(v * 1000, 1000);
const changeText = (c: number) => (Number.isFinite(c) ? `${c > 0 ? "+" : "−"}${nf0.format(Math.abs(c) * 100)} %` : "nouveau");
const ptsText = (d: number) => `${d >= 0 ? "+" : "−"}${nf1.format(Math.abs(d) * 100)} pt${Math.abs(d * 100) >= 2 ? "s" : ""}`;

/** Un canal cité dans l'explication : son volume, et pour un taux, son taux d'avant / d'après et sa contribution. */
function driverText(d: Driver, isCount: boolean, unitName: string): string {
  if (isCount) return `${d.channel} : ${fmtInt(d.curLeads)} ${unitName} contre ${fmtInt(d.prevLeads)} (${d.contribution > 0 ? "+" : "−"}${fmtInt(Math.abs(d.contribution))})`;
  const rate = (r: number | null) => (r == null ? "–" : pctText(r));
  return `${d.channel} : ${fmtInt(d.curLeads)} ${unitName} contre ${fmtInt(d.prevLeads)}, taux ${rate(d.curRate)} contre ${rate(d.prevRate)} (${ptsText(d.contribution)} sur le total)`;
}

/**
 * Alertes de la Vue cohortes : la dernière cohorte terminée face à la précédente ou à la moyenne des précédentes, au
 * choix, avec un seuil réglable. Une ligne par étape qui varie de plus du seuil, avec les canaux qui l'expliquent,
 * puis les canaux dont le volume varie de plus du seuil. Calcul dans le navigateur : le réglage s'applique tout de suite.
 */
export function CohortAlerts({
  rows,
  channelRows,
  panels,
  currentStarts,
  unitName,
}: {
  rows: CohortRow[];
  channelRows: ChannelCohortRow[];
  panels: { key: Metric; title: string }[];
  currentStarts: string[];
  unitName: string;
}) {
  const [pct, setPct] = useState(DEFAULT_ALERT_PCT);
  const [ref, setRef] = useState<AlertRef>("previous");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved && ALERT_PCTS.includes(saved.pct)) setPct(saved.pct);
      if (saved && REFS.some((r) => r.key === saved.ref)) setRef(saved.ref);
    } catch {
      /* stockage indisponible : on garde les valeurs par défaut */
    }
  }, []);
  const save = (next: { pct: number; ref: AlertRef }) => {
    setPct(next.pct);
    setRef(next.ref);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* stockage indisponible : le réglage vaut pour la page ouverte */
    }
  };

  const result = cohortAlerts(rows, channelRows, panels, currentStarts, { pct, ref });
  if (!result) return null;
  const { prevLabel, curLabel, alerts } = result;
  const metrics = alerts.filter((a) => a.kind === "metric");
  const channels = alerts.filter((a) => a.kind === "channel");
  const avgNote = ref === "average" ? " en moyenne" : "";

  const line = (a: CohortAlert) => {
    const up = a.cur > a.prev;
    const val = (v: number) => (a.isCount ? fmtInt(v) : pctText(v));
    return (
      <li key={a.key} className={up ? "ct-alert ct-alert-up" : "ct-alert ct-alert-down"}>
        <span className="ct-alert-icon" aria-hidden="true">{up ? "▲" : "▼"}</span>
        <div>
          <div className="ct-alert-head">
            <strong>{a.kind === "channel" ? `Source ${a.title}` : a.title}</strong> {up ? "en hausse" : "en baisse"} :{" "}
            {val(a.prev)}{avgNote} → {val(a.cur)}
            {a.kind === "channel" ? ` ${unitName}` : ""} <span className="ct-alert-change">{changeText(a.change)}</span>
          </div>
          {a.drivers.length > 0 && (
            <ul className="ct-alert-why">
              {a.drivers.map((d) => <li key={d.channel}>{driverText(d, a.isCount, unitName)}{avgNote}</li>)}
            </ul>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="ct-alerts">
      <div className="ct-alerts-head">
        <div className="ct-alerts-title">Alertes · {curLabel} face à {prevLabel}</div>
        <div className="ct-alerts-settings">
          <label>
            Comparer à
            <select value={ref} onChange={(e) => save({ pct, ref: e.target.value as AlertRef })}>
              {REFS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </label>
          <label>
            Seuil
            <select value={pct} onChange={(e) => save({ pct: Number(e.target.value), ref })}>
              {ALERT_PCTS.map((v) => <option key={v} value={v}>± {v} %</option>)}
            </select>
          </label>
        </div>
      </div>
      <p className="ct-alerts-sub">
        Dernière cohorte terminée ({curLabel}), variations de plus de {pct} % ; la cohorte en cours n&apos;est pas
        comptée.
      </p>
      {alerts.length === 0 ? (
        <p className="ct-alerts-none">Aucune variation de plus de {pct} %.</p>
      ) : (
        <ul className="ct-alert-list">
          {metrics.map(line)}
          {channels.length > 0 && <li className="ct-alert-sep">Sources de trafic</li>}
          {channels.map(line)}
        </ul>
      )}
    </div>
  );
}
