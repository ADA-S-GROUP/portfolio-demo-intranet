"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteAction } from "@/app/(app)/operations/journal/actions";
import { useTip } from "@/components/charts/ChartZoom";
import { fmtInt } from "@/lib/format";
import { ACTION_KINDS, KIND_LABEL, KPI_LABEL, KPIS, cohortLabel, type ActionItem, type CohortImpact, type Kpi } from "@/lib/actionLog";
import type { ActionImpact, FixedAgeVerdict } from "@/lib/queries/actionLog";
import type { ErrorImpact } from "@/lib/queries/errors";
import { systemLabel } from "@/lib/stack";
import { ActionDialog } from "./ActionDialog";
import { ErrorActionImpact } from "./ErrorActionImpact";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtDay = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));
const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const pct = (v: number) => `${nf1.format(v * 100)} %`;
const pts = (d: number) => {
  const v = Math.round(d * 1000) / 10;
  return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${nf1.format(Math.abs(v))} pt${Math.abs(v) >= 2 ? "s" : ""}`;
};
const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Opérations › Journal des actions : chaque action décidée, et juste en dessous son effet, mesuré selon son type.
 * Cohortes & KPI, cohortes précises : la cohorte face à sa « normale » (les cohortes précédentes au même âge), effet
 * estimé = ce qu'elle a gagné depuis l'action moins ce que la normale gagne sur la même période ; toutes les cohortes
 * à partir d'une date : les cohortes d'avant face à celles d'après, au même âge. Stack & erreurs : erreurs par jour
 * avant / depuis l'action (`ErrorActionImpact`).
 */
export function ActionJournal({
  actions,
  impacts,
  errorImpacts,
  today,
  firstDay,
}: {
  actions: ActionItem[];
  impacts: Record<string, ActionImpact>;
  errorImpacts: Record<string, ErrorImpact>;
  today: string;
  firstDay: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ActionItem | null>(null);
  // Filtre : « » = tout, un type d'action (« kind:errors ») ou un KPI des actions Cohortes & KPI.
  const [filter, setFilter] = useState("");
  const shown = actions.filter((a) => !filter || (filter.startsWith("kind:") ? a.kind === filter.slice(5) : a.kpis.includes(filter as Kpi)));
  const choices = [
    ...ACTION_KINDS.filter((k) => k.key !== "cohort" && actions.some((a) => a.kind === k.key)).map((k) => ({ key: `kind:${k.key}`, label: k.label })),
    ...KPIS.filter((k) => actions.some((a) => a.kpis.includes(k.key))),
  ];

  return (
    <div className="al">
      <div className="md-top">
        <button type="button" className="btn-primary btn-small" onClick={() => setAdding(true)}>Noter une action →</button>
        {choices.length > 1 && (
          <div className="switch" role="radiogroup" aria-label="Filtrer les actions">
            {[{ key: "", label: "Toutes" }, ...choices].map((k) => (
              <button key={k.key} type="button" role="radio" aria-checked={filter === k.key} className={filter === k.key ? "switch-opt switch-on" : "switch-opt"} onClick={() => setFilter(k.key)}>
                {k.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {actions.length === 0 && (
        <div className="card-empty">
          Aucune action pour l&apos;instant. Depuis un tableau de bord, quand vous repérez un problème, cliquez sur le crayon
          en bas à droite pour noter l&apos;action décidée : son impact s&apos;affichera ici, au fil des jours.
        </div>
      )}
      {shown.map((a) => (
        <ActionCard key={a.id} item={a} impact={impacts[a.id]} errorImpact={errorImpacts[a.id]} onEdit={() => setEditing(a)} onDeleted={() => router.refresh()} />
      ))}

      <ActionDialog open={adding} onClose={() => setAdding(false)} onSaved={() => router.refresh()} today={today} firstDay={firstDay} />
      <ActionDialog key={editing?.id ?? "none"} open={!!editing} item={editing ?? undefined} onClose={() => setEditing(null)} onSaved={() => router.refresh()} today={today} firstDay={firstDay} />
    </div>
  );
}

function ActionCard({ item, impact, errorImpact, onEdit, onDeleted }: { item: ActionItem; impact?: ActionImpact; errorImpact?: ErrorImpact; onEdit: () => void; onDeleted: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const target =
    item.kind === "errors"
      ? item.errors && item.errors.codes.length > 0
        ? `Codes ${item.errors.codes.join(", ")}`
        : "Toutes les erreurs"
      : item.scope === "from_date"
        ? `Toutes les cohortes entrées à partir du ${fmtDay(item.startedOn)}`
        : item.cohorts.map((c) => cohortLabel(c, item.granularity)).join(", ");
  const tags = item.kind === "errors" ? (item.errors?.systems ?? []).map(systemLabel) : item.kpis.map((k) => KPI_LABEL[k]);

  return (
    <article className="al-card">
      <header className="al-head">
        <div className="al-head-main">
          <span className="al-date">{fmtDay(item.startedOn)}{item.author ? ` · ${item.author}` : ""}</span>
          <h2 className="al-title">{item.title}</h2>
          <div className="al-meta">
            <span className="al-kind">{KIND_LABEL[item.kind]}</span>
            {tags.map((t) => <span key={t} className="op-who">{t}</span>)}
            <span className="al-target">{target}</span>
          </div>
          {item.note && <p className="al-note">{item.note}</p>}
        </div>
        <span className="lk-actions">
          <button type="button" className="btn-link" onClick={onEdit}>Modifier</button>
          <button
            type="button"
            className="entry-trash"
            title="Supprimer l'action"
            aria-label={`Supprimer l'action ${item.title}`}
            disabled={pending}
            onClick={() =>
              confirm(`Supprimer l'action « ${item.title} » du journal ?`) &&
              start(async () => {
                const r = await deleteAction(item.id);
                if (r.error) setError(r.error);
                else onDeleted();
              })
            }
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </span>
      </header>
      {error && <p className="msg msg-error" role="alert">{error}</p>}
      {impact && impact.cohorts.length > 0 && (
        <div className="al-kpis">
          {item.kpis.map((k) => {
            const rows = impact.cohorts.filter((c) => c.kpi === k);
            return rows.length > 0 ? <KpiLine key={k} kpi={k} rows={rows} /> : null;
          })}
        </div>
      )}
      {impact && impact.fixedAge.length > 0 && <FixedAgeTable rows={impact.fixedAge} granularity={item.granularity} />}
      {item.kind === "errors" && (errorImpact ? <ErrorActionImpact impact={errorImpact} startedOn={item.startedOn} /> : <p className="al-panel-note">Journal des erreurs indisponible : l&apos;effet ne peut pas être mesuré.</p>)}
    </article>
  );
}

/** Au-delà, le détail d'un KPI se lit en tableau (une ligne par cohorte) et non en un graphique par cohorte. */
const PANELS_MAX = 4;

const deltaClass = (e: number) => (e > 0.0005 ? "mt-delta mt-up" : e < -0.0005 ? "mt-delta mt-down" : "mt-delta al-flat");

/**
 * Chiffres d'un KPI sur toutes les cohortes de l'action, pondérés par la taille des cohortes. L'effet et la normale
 * ne portent que sur les cohortes dont la normale est calculable.
 */
function summarize(rows: CohortImpact[]) {
  const size = rows.reduce((t, c) => t + c.size, 0);
  const w = (f: (c: CohortImpact) => number, list = rows) => {
    const n = list.reduce((t, c) => t + c.size, 0);
    return n > 0 ? list.reduce((t, c) => t + f(c) * c.size, 0) / n : 0;
  };
  const withNormal = rows.filter((c) => c.normalGain != null && c.today > c.actionDay && c.size > 0);
  return {
    size,
    atAction: w((c) => c.atAction),
    now: w((c) => c.now),
    withNormal: withNormal.length,
    normal: withNormal.length ? w((c) => c.normalGain ?? 0, withNormal) : null,
    effect: withNormal.length ? w((c) => c.now - c.atAction - (c.normalGain ?? 0), withNormal) : null,
    tooEarly: rows.every((c) => c.today <= c.actionDay),
  };
}

/**
 * Un KPI d'une action sur une seule ligne : de combien il a bougé depuis l'action, la normale et l'effet estimé.
 * Le détail par cohorte (chiffres et courbe face à la normale) est replié ; un clic sur la ligne le déroule.
 */
function KpiLine({ kpi, rows }: { kpi: Kpi; rows: CohortImpact[] }) {
  const [open, setOpen] = useState(false);
  const s = summarize(rows);

  return (
    <div className={open ? "al-kpi al-kpi-open" : "al-kpi"}>
      <button type="button" className="al-kpi-line" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={open ? "Replier le détail" : "Voir le détail par cohorte"}>
        <span className="al-kpi-caret" aria-hidden>▸</span>
        <span className="al-kpi-name">
          {KPI_LABEL[kpi]}
          <span className="al-kpi-scope">{rows.length} cohorte{rows.length > 1 ? "s" : ""} · {fmtInt(s.size)} leads</span>
        </span>
        {s.size === 0 ? (
          <span className="al-kpi-none">Aucun lead dans {rows.length > 1 ? "ces cohortes" : "cette cohorte"}</span>
        ) : (
          <>
            <span className="al-kpi-cell">
              <span className="al-kpi-label">Évolution</span>
              <span className="al-kpi-value">{pct(s.atAction)} → {pct(s.now)} <span className="al-fig-sub">{pts(s.now - s.atAction)}</span></span>
            </span>
            <span className="al-kpi-cell">
              <span className="al-kpi-label">Normale</span>
              <span className="al-kpi-value al-fig-muted">{s.normal == null ? "–" : pts(s.normal)}</span>
            </span>
            <span className="al-kpi-cell">
              <span className="al-kpi-label">Effet estimé</span>
              {s.effect != null ? (
                <span className={deltaClass(s.effect)}>{pts(s.effect)}</span>
              ) : (
                <span className="al-fig-sub">{s.tooEarly ? "trop tôt" : "pas de normale"}</span>
              )}
            </span>
          </>
        )}
      </button>
      {open && (rows.length <= PANELS_MAX ? (
        <div className="al-impacts">
          {rows.map((c) => <CohortPanel key={`${c.start}-${c.kpi}`} c={c} />)}
        </div>
      ) : (
        <CohortsTable kpi={kpi} rows={rows} withNormal={s.withNormal} />
      ))}
    </div>
  );
}

/** Une ligne par cohorte ; un clic sur une ligne ouvre sa courbe. */
function CohortsTable({ kpi, rows, withNormal }: { kpi: Kpi; rows: CohortImpact[]; withNormal: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = rows.find((c) => c.start === open);

  return (
    <div className="al-panel al-many">
      {withNormal < rows.length && (
        <p className="al-panel-note">Normale et effet estimé : {withNormal} cohorte{withNormal > 1 ? "s" : ""} sur {rows.length} (les autres manquent de recul).</p>
      )}
      <table className="al-table">
        <thead>
          <tr><th>Cohorte</th><th>Leads</th><th>À l&apos;action</th><th>Aujourd&apos;hui</th><th>Normale</th><th>Effet estimé</th></tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((c) => {
            const e = c.normalGain == null || c.today <= c.actionDay ? null : c.now - c.atAction - c.normalGain;
            return (
              <tr key={c.start} className={open === c.start ? "al-row al-row-on" : "al-row"} onClick={() => setOpen(open === c.start ? null : c.start)} title="Voir la courbe">
                <td><button type="button" className="btn-link al-row-btn" aria-expanded={open === c.start}>{c.label}</button></td>
                <td>{fmtInt(c.size)}</td>
                <td>{c.size ? pct(c.atAction) : "–"}</td>
                <td>{c.size ? pct(c.now) : "–"}</td>
                <td>{c.normalGain == null ? "–" : pts(c.normalGain)}</td>
                <td>{e == null ? "–" : <span className={e > 0.0005 ? "mt-delta mt-up" : e < -0.0005 ? "mt-delta mt-down" : "mt-delta al-flat"}>{pts(e)}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {shown && shown.size > 0 && (
        <div className="al-many-curve">
          <p className="al-panel-title">{KPI_LABEL[kpi]} · {shown.label}</p>
          <CurveChart c={shown} />
        </div>
      )}
    </div>
  );
}

/** Une cohorte × un KPI : chiffres de l'impact, puis la courbe face à la normale. */
function CohortPanel({ c }: { c: CohortImpact }) {
  const gain = c.now - c.atAction;
  const effect = c.normalGain == null ? null : gain - c.normalGain;
  const tooEarly = c.today <= c.actionDay;
  return (
    <div className="al-panel">
      <p className="al-panel-title">
        {KPI_LABEL[c.kpi]} · {c.label} <span className="al-panel-size">{fmtInt(c.size)} leads</span>
      </p>
      {c.size === 0 ? (
        <p className="al-panel-note">Aucun lead dans cette cohorte.</p>
      ) : (
        <>
          <div className="al-figures">
            <div className="al-fig">
              <span className="al-fig-label">Le jour de l&apos;action</span>
              <span className="al-fig-value">{pct(c.atAction)}</span>
            </div>
            <span className="mt-arrow" aria-hidden>→</span>
            <div className="al-fig">
              <span className="al-fig-label">Aujourd&apos;hui</span>
              <span className="al-fig-value">{pct(c.now)}</span>
              <span className="al-fig-sub">{pts(gain)}</span>
            </div>
            {!tooEarly && (
              <div className="al-fig">
                <span className="al-fig-label">Normale</span>
                <span className="al-fig-value al-fig-muted">{c.normalGain == null ? "–" : pts(c.normalGain)}</span>
                <span className="al-fig-sub">{c.baselineCohorts} cohorte{c.baselineCohorts > 1 ? "s" : ""} précédente{c.baselineCohorts > 1 ? "s" : ""}</span>
              </div>
            )}
            {!tooEarly && effect != null && (
              <div className="al-fig">
                <span className="al-fig-label">Effet estimé</span>
                <span className={effect > 0.0005 ? "mt-delta mt-up" : effect < -0.0005 ? "mt-delta mt-down" : "mt-delta al-flat"}>{pts(effect)}</span>
              </div>
            )}
          </div>
          {tooEarly ? (
            <p className="al-panel-note">L&apos;action démarre aujourd&apos;hui : son effet se lira dans les prochains jours.</p>
          ) : c.normalGain == null ? (
            <p className="al-panel-note">Pas assez de recul sur les cohortes précédentes pour calculer la normale.</p>
          ) : (
            c.size < 30 && <p className="al-panel-note">Petite cohorte : un ou deux leads font bouger le taux de plusieurs points.</p>
          )}
          <CurveChart c={c} />
        </>
      )}
    </div>
  );
}

const W = 520;
const H = 190;
const M = { top: 14, right: 12, bottom: 22, left: 40 };

function niceMax(v: number): number {
  if (v <= 0) return 0.04;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => v / p <= s) ?? 10) * p;
}

/** La cohorte (trait plein) et sa normale (pointillés), jour par jour depuis le début de la cohorte ; l'action en repère. */
function CurveChart({ c }: { c: CohortImpact }) {
  const tip = useTip();
  const days = Math.max(c.curve.length, c.baseline?.length ?? 0) - 1;
  if (days < 1) return null;
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const baseY = M.top + ih;
  const max = niceMax(Math.max(...c.curve, ...(c.baseline ?? [0])));
  const x = (d: number) => M.left + (d / days) * iw;
  const y = (v: number) => baseY - (v / max) * ih;
  const line = (r: number[]) => r.map((v, d) => `${x(d)},${y(v)}`).join(" ");
  const step = days > 60 ? 30 : days > 20 ? 7 : days > 8 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor(days / step) + 1 }, (_, i) => i * step);
  const dayTip = (d: number) =>
    `Jour ${d} · ${fmtDay(addDays(c.start, d))}${d === c.actionDay ? " (action)" : ""}\n${c.label} : ${d < c.curve.length ? pct(c.curve[d]) : "–"}${c.baseline && d < c.baseline.length ? `\nNormale : ${pct(c.baseline[d])}` : ""}`;

  return (
    <div className="al-chart" onMouseMove={tip.onMouseMove} onMouseLeave={tip.onMouseLeave}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label={`${KPI_LABEL[c.kpi]} de ${c.label} face à la normale, jour par jour`}>
        {[0, 0.5, 1].map((k) => (
          <g key={k}>
            <line x1={M.left} x2={W - M.right} y1={baseY - k * ih} y2={baseY - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 6} y={baseY - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">{nf1.format(k * max * 100)} %</text>
          </g>
        ))}
        {ticks.map((d) => (
          <text key={d} x={x(d)} y={H - 6} className="chart-tick" textAnchor="middle">J{d}</text>
        ))}
        <line x1={x(c.actionDay)} x2={x(c.actionDay)} y1={M.top} y2={baseY} className="mt-marker mt-marker-on" />
        <text x={x(c.actionDay) + 4} y={M.top + 8} className="al-action-label">action</text>
        {c.baseline && <polyline points={line(c.baseline)} className="al-line-base" />}
        <polyline points={line(c.curve)} className="al-line" />
        <circle cx={x(c.curve.length - 1)} cy={y(c.curve.at(-1) ?? 0)} r={3.5} className="chart-dot" />
        {Array.from({ length: days + 1 }, (_, d) => (
          <rect key={d} x={x(d) - iw / days / 2} y={M.top} width={iw / days} height={ih} fill="transparent" data-tip={dayTip(d)} />
        ))}
      </svg>
      <div className="chart-legend">
        <span><i className="al-key al-key-line" /> {c.label}</span>
        {c.baseline && <span><i className="al-key al-key-base" /> normale (cohortes précédentes au même âge)</span>}
      </div>
      {tip.bubble}
    </div>
  );
}

/** Action « toutes les cohortes à partir de la date » : cohortes d'avant face à celles d'après, au même âge. */
function FixedAgeTable({ rows, granularity }: { rows: FixedAgeVerdict[]; granularity: "week" | "month" }) {
  return (
    <div className="al-fixed">
      <p className="al-panel-note">
        Cohortes entrées avant l&apos;action face à celles entrées après, comparées au même âge (jusqu&apos;à 4 {granularity === "month" ? "mois" : "semaines"} de
        chaque côté ; celles à cheval sur la date sont écartées).
      </p>
      <table className="al-table">
        <thead>
          <tr><th>KPI</th><th>Âge</th><th>Avant</th><th>Après</th><th>Écart</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.kpi}-${r.age}`}>
              <td>{KPI_LABEL[r.kpi]}</td>
              <td>J+{r.age}</td>
              <td>{r.before ? <>{pct(r.before.rate)} <span className="al-fig-sub">{fmtInt(r.before.n)} leads</span></> : "–"}</td>
              <td>
                {r.after ? <>{pct(r.after.rate)} <span className="al-fig-sub">{fmtInt(r.after.n)} leads</span></> : <span className="al-fig-sub">{r.nextReadable ? `lisible le ${fmtDay(r.nextReadable)}` : "–"}</span>}
              </td>
              <td>{r.before && r.after ? <span className={r.after.rate >= r.before.rate ? "mt-delta mt-up" : "mt-delta mt-down"}>{pts(r.after.rate - r.before.rate)}</span> : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
