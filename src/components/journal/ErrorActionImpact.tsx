"use client";

import { useTip } from "@/components/charts/ChartZoom";
import { fmtInt } from "@/lib/format";
import type { ErrorImpact } from "@/lib/queries/errors";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDay = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));
const STAMP = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const fmtStamp = (s: string) => STAMP.format(new Date(`${s}:00Z`));
const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/**
 * Effet d'une action « Stack & erreurs » : erreurs par jour avant l'action (fenêtre de référence) face à depuis
 * l'action (jusqu'à hier), écart en %, dernière occurrence, et les barres par jour avec l'action en repère.
 */
export function ErrorActionImpact({ impact, startedOn }: { impact: ErrorImpact; startedOn: string }) {
  const { before, after } = impact;
  const perDay = (w: { days: number; total: number }) => (w.days > 0 ? w.total / w.days : null);
  const b = perDay(before);
  const a = perDay(after);
  const change = b != null && a != null && b > 0 ? (a - b) / b : null;
  const quietSince = impact.lastSeen && impact.lastSeen.slice(0, 10) < startedOn;

  return (
    <div className="al-errors">
      <div className="al-panel">
        <div className="al-figures">
          <div className="al-fig">
            <span className="al-fig-label">Avant · {before.days} j</span>
            <span className="al-fig-value">{b == null ? "–" : `${nf1.format(b)} / j`}</span>
            <span className="al-fig-sub">{fmtInt(before.total)} erreurs</span>
          </div>
          <span className="mt-arrow" aria-hidden>→</span>
          <div className="al-fig">
            <span className="al-fig-label">Depuis l&apos;action · {after.days} j</span>
            <span className="al-fig-value">{a == null ? "–" : `${nf1.format(a)} / j`}</span>
            <span className="al-fig-sub">{a == null ? "lisible dès demain" : `${fmtInt(after.total)} erreurs`}</span>
          </div>
          <div className="al-fig">
            <span className="al-fig-label">Effet</span>
            {change != null ? (
              <span className={change < -0.005 ? "mt-delta mt-up" : change > 0.005 ? "mt-delta mt-down" : "mt-delta al-flat"}>
                {change > 0 ? "+" : change < 0 ? "−" : "±"}{nf1.format(Math.abs(change) * 100)} %
              </span>
            ) : (
              <span className="al-fig-sub">{a == null ? "trop tôt" : b === 0 ? "aucune erreur avant" : "–"}</span>
            )}
          </div>
          <div className="al-fig">
            <span className="al-fig-label">Dernière erreur</span>
            <span className="al-fig-value al-fig-muted">{impact.lastSeen ? fmtStamp(impact.lastSeen) : "jamais"}</span>
            {quietSince && <span className="al-fig-sub">plus revue depuis l&apos;action</span>}
          </div>
        </div>
        {after.days > 0 && after.days < 7 && <p className="al-panel-note">Moins d&apos;une semaine de recul : une erreur isolée fait bouger la moyenne.</p>}
        <ErrorBars impact={impact} startedOn={startedOn} />
      </div>
    </div>
  );
}

const W = 520;
const H = 150;
const M = { top: 12, right: 8, bottom: 22, left: 34 };

/** Erreurs par jour ; l'action en repère, le jour en cours en clair (pas fini). */
function ErrorBars({ impact, startedOn }: { impact: ErrorImpact; startedOn: string }) {
  const tip = useTip();
  const days = impact.days;
  if (days.length < 2) return null;
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const baseY = M.top + ih;
  const max = Math.max(1, ...days.map((d) => d.n));
  const slot = iw / days.length;
  const x = (i: number) => M.left + i * slot;
  const actionAt = days.findIndex((d) => d.day >= startedOn);
  const step = days.length > 45 ? 14 : 7;

  return (
    <div className="al-chart" onMouseMove={tip.onMouseMove} onMouseLeave={tip.onMouseLeave}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label="Erreurs par jour, avant et depuis l'action">
        {[0, 0.5, 1].map((k) => (
          <g key={k}>
            <line x1={M.left} x2={W - M.right} y1={baseY - k * ih} y2={baseY - k * ih} className={k === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 6} y={baseY - k * ih} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmtInt(k * max)}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const h = (d.n / max) * ih;
          const last = i === days.length - 1;
          return (
            <g key={d.day}>
              <rect x={x(i) + slot * 0.15} y={baseY - h} width={slot * 0.7} height={h} className={d.day < startedOn ? "al-bar al-bar-before" : last ? "al-bar al-bar-today" : "al-bar"} />
              <rect x={x(i)} y={M.top} width={slot} height={ih} fill="transparent" data-tip={`${fmtDay(d.day)}${last ? " (en cours)" : ""}\n${fmtInt(d.n)} erreur${d.n > 1 ? "s" : ""}`} />
              {(i % step === 0 || last) && <text x={x(i) + slot / 2} y={H - 6} className="chart-tick" textAnchor="middle">{fmtDay(d.day)}</text>}
            </g>
          );
        })}
        {actionAt >= 0 && (
          <>
            <line x1={x(actionAt)} x2={x(actionAt)} y1={M.top} y2={baseY} className="mt-marker mt-marker-on" />
            <text x={x(actionAt) + 4} y={M.top + 8} className="al-action-label">action</text>
          </>
        )}
      </svg>
      {tip.bubble}
    </div>
  );
}
