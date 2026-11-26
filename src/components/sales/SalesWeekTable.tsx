"use client";

import { Fragment, useState } from "react";
import { fmtEurCompact, fmtInt } from "@/lib/format";

export type WeekKpi = { key: string; label: string; money?: boolean; help: string };
export type WeekGroup = { title: string; note?: string; kpis: WeekKpi[] };
/** Une journée : valeur de chaque indicateur, par clé. */
export type WeekDay = { day: string; values: Record<string, number> };

const fmt = (k: WeekKpi, v: number) => (k.money ? fmtEurCompact(v) : fmtInt(v));
const dayLabel = (d: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const isWeekend = (d: string) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());

/**
 * Les 7 derniers jours (aujourd'hui à droite), indicateurs regroupés (le parcours du lead, puis les appels). Un clic
 * sur une ligne déplie l'évolution de cet indicateur sur toute la période reçue (`days`, 30 jours), en courbe.
 */
export function SalesWeekTable({ groups, days, today }: { groups: WeekGroup[]; days: WeekDay[]; today: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const week = days.slice(-7);
  const cols = week.length + 2;
  return (
    <div className="table-scroll sl-week">
      <table className="table table-compact">
        <thead>
          <tr>
            <th className="sl-sticky">Indicateur</th>
            {week.map((d) => (
              <th key={d.day} className={`num${d.day === today ? " sl-today" : ""}${isWeekend(d.day) ? " sl-weekend" : ""}`}>
                {d.day === today ? "Aujourd'hui" : dayLabel(d.day)}
              </th>
            ))}
            <th className="num sl-total">7 jours</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.title} className="sl-group">
            <tr className="sl-group-head">
              <th colSpan={cols} scope="colgroup">
                {g.title}
                {g.note && <span className="sl-group-note">{g.note}</span>}
              </th>
            </tr>
            {g.kpis.map((k) => {
              const isOpen = open === k.key;
              return (
                <Fragment key={k.key}>
                  <tr className={`sl-row${isOpen ? " sl-row-open" : ""}`} onClick={() => setOpen(isOpen ? null : k.key)} title={k.help}>
                    <th className="sl-sticky" scope="row">
                      <button type="button" className="sl-row-btn" aria-expanded={isOpen}>
                        <span className="sl-caret" aria-hidden>{isOpen ? "▾" : "▸"}</span>
                        {k.label}
                      </button>
                    </th>
                    {week.map((d) => {
                      const v = d.values[k.key] ?? 0;
                      return (
                        <td key={d.day} className={`num${d.day === today ? " sl-today" : ""}${isWeekend(d.day) ? " sl-weekend" : ""}${v === 0 ? " sl-zero" : ""}`}>
                          {v === 0 ? "·" : fmt(k, v)}
                        </td>
                      );
                    })}
                    <td className="num sl-total">{fmt(k, week.reduce((s, d) => s + (d.values[k.key] ?? 0), 0))}</td>
                  </tr>
                  {isOpen && (
                    <tr className="sl-chart-row">
                      <td colSpan={cols}>
                        <KpiLine kpi={k} days={days} today={today} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** Courbe jour par jour d'un indicateur (aire légère, un point par jour, aujourd'hui en noir), moyenne en pointillé. */
function KpiLine({ kpi, days, today }: { kpi: WeekKpi; days: WeekDay[]; today: string }) {
  const W = 720;
  const H = 160;
  const M = { top: 16, right: 16, bottom: 22, left: 52 };
  const vals = days.map((d) => d.values[kpi.key] ?? 0);
  const max = Math.max(1, ...vals);
  const avg = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const n = days.length;
  const x = (i: number) => M.left + (n === 1 ? iw / 2 : (iw * i) / (n - 1));
  const y = (v: number) => M.top + ih - (v / max) * ih;
  const line = vals.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
  const area = `${line} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  return (
    <figure className="chart sl-line">
      <figcaption className="sl-line-title">
        {kpi.label} : {n} derniers jours · moyenne {kpi.money ? fmtEurCompact(avg) : avg.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} par jour
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label={`${kpi.label}, jour par jour`}>
        <line x1={M.left} x2={W - M.right} y1={y(max)} y2={y(max)} className="chart-grid" />
        <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="chart-base" />
        <text x={M.left - 6} y={y(max)} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmt(kpi, max)}</text>
        <text x={M.left - 6} y={y(0)} className="chart-tick" textAnchor="end" dominantBaseline="middle">0</text>
        <path d={area} className="sl-line-area" />
        <line x1={M.left} x2={W - M.right} y1={y(avg)} y2={y(avg)} className="sl-avg" />
        <path d={line} className="sl-line-path" />
        {days.map((d, i) => (
          <g key={d.day}>
            <circle cx={x(i)} cy={y(vals[i])} r={d.day === today ? 4 : 2.5} className={d.day === today ? "sl-dot sl-dot-today" : "sl-dot"}>
              <title>{`${dayLabel(d.day)} ${shortDate(d.day)} : ${fmt(kpi, vals[i])}`}</title>
            </circle>
            {(i % 5 === 0 || d.day === today) && (
              <text x={x(i)} y={H - 6} className="chart-tick" textAnchor={d.day === today ? "end" : "middle"}>{d.day === today ? "auj." : shortDate(d.day)}</text>
            )}
          </g>
        ))}
      </svg>
    </figure>
  );
}
