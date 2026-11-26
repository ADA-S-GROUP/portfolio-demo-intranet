import { fmtInt } from "@/lib/format";
import { KYC_STATES, LATE_DAYS, PENDING_TARGET, type KycState } from "@/lib/kyc";
import type { KycCohort, PendingPoint, SharePoint } from "@/lib/queries/kyc";

const W = 760;
const M = { top: 16, right: 16, bottom: 28, left: 44 };

const frShort = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const frMonth = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`;
const pct = (part: number, total: number) => (total > 0 ? (100 * part) / total : 0);
const fmtP = (v: number) => `${v.toFixed(1).replace(".", ",")} %`;

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => v / p <= s) ?? 10;
  return step * p;
}

/**
 * KYC en attente de notre décision, un point par jour (fin de journée ; aujourd'hui = maintenant). La zone verte = l'objectif
 * (0 à 10) : au-dessus, on est en retard. En pointillé rouge, ceux qui attendent depuis plus de 3 jours.
 */
export function KycPendingChart({ data, width = W }: { data: PendingPoint[]; width?: number }) {
  const w = width;
  if (data.length === 0) return <div className="card-empty">Aucun KYC complété sur la période.</div>;
  const H = 240;
  const max = niceMax(Math.max(PENDING_TARGET * 1.5, ...data.map((p) => p.pending)));
  const iw = w - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const base = M.top + ih;
  const n = data.length;
  const band = iw / n;
  const x = (i: number) => M.left + band * i + band / 2;
  const y = (v: number) => base - (v / max) * ih;
  const path = (k: "pending" | "late") => data.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p[k])}`).join(" ");
  const area = `${path("pending")} L${x(n - 1)},${base} L${x(0)},${base} Z`;
  const every = Math.ceil(n / (w < 700 ? 6 : 10));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max);

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${w} ${H}`} role="img" aria-label="KYC en attente de validation chaque jour" className="chart-svg">
        <rect x={M.left} y={y(PENDING_TARGET)} width={iw} height={base - y(PENDING_TARGET)} className="kyc-zone" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={w - M.right} y1={y(v)} y2={y(v)} className={v === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 8} y={y(v)} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmtInt(v)}</text>
          </g>
        ))}
        <line x1={M.left} x2={w - M.right} y1={y(PENDING_TARGET)} y2={y(PENDING_TARGET)} className="kyc-target" />
        <text x={w - M.right - 4} y={y(PENDING_TARGET) - 5} className="kyc-target-label" textAnchor="end">Objectif : {PENDING_TARGET} au plus</text>
        <path d={area} className="kyc-area" />
        <path d={path("pending")} className="kyc-line" />
        <circle cx={x(n - 1)} cy={y(data[n - 1].pending)} r={3.5} className={data[n - 1].pending > PENDING_TARGET ? "kyc-dot kyc-dot-over" : "kyc-dot"} />
        <text x={x(n - 1) - 6} y={y(data[n - 1].pending) - 8} className="chart-endlabel" textAnchor="end">{fmtInt(data[n - 1].pending)}</text>
        <path d={path("late")} className="kyc-line-late" />
        {data.map((p, i) => (
          <g key={p.day} className="chart-hit">
            <rect x={M.left + band * i} y={M.top} width={band} height={ih} fill="transparent" />
            <title>{`${frShort(p.day)}${i === n - 1 ? " (maintenant)" : " en fin de journée"} : ${fmtInt(p.pending)} en attente · dont ${fmtInt(p.late)} depuis plus de ${LATE_DAYS} jours`}</title>
            {i % every === 0 && <text x={x(i)} y={H - 8} className="chart-tick" textAnchor="middle">{frShort(p.day)}</text>}
          </g>
        ))}
      </svg>
      <figcaption className="chart-legend">
        <span><i className="key key-line" />En attente de notre décision</span>
        <span><i className="key kyc-key-late" />Dont depuis plus de {LATE_DAYS} jours</span>
        <span><i className="key kyc-key-zone" />Objectif : entre 0 et {PENDING_TARGET}</span>
      </figcaption>
    </figure>
  );
}

/**
 * % de KYC validés en cumulé : validés / KYC complétés (trait plein) et, en gris, validés / comptes ouverts (l'indicateur
 * du classeur). Une courbe qui baisse = on valide moins vite que les KYC n'arrivent.
 */
export function KycShareChart({ data, width = W }: { data: SharePoint[]; width?: number }) {
  const w = width;
  if (data.length === 0) return <div className="card-empty">Aucun KYC sur la période.</div>;
  const H = 240;
  const series = [
    { key: "kyc", label: "Validés / KYC complétés", cls: "kyc-line", values: data.map((p) => pct(p.validated, p.completed)) },
    { key: "acc", label: "Validés / comptes ouverts (classeur)", cls: "kyc-line-soft", values: data.map((p) => pct(p.openedValidated, p.opened)) },
  ];
  const iw = w - M.left - M.right - 40;
  const ih = H - M.top - M.bottom;
  const base = M.top + ih;
  const n = data.length;
  const x = (i: number) => M.left + (n === 1 ? iw / 2 : (iw * i) / (n - 1));
  const y = (v: number) => base - (v / 100) * ih;
  const band = n === 1 ? iw : iw / (n - 1);
  const every = Math.max(1, Math.ceil(n / (w < 700 ? 6 : 10)));

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${w} ${H}`} role="img" aria-label="Part des KYC validés, en cumulé" className="chart-svg">
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={M.left} x2={M.left + iw} y1={y(v)} y2={y(v)} className={v === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 8} y={y(v)} className="chart-tick" textAnchor="end" dominantBaseline="middle">{v} %</text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.key}>
            <path d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ")} className={s.cls} />
            <text x={x(n - 1) + 6} y={y(s.values[n - 1])} className={s.key === "kyc" ? "chart-endlabel" : "chart-tick"} dominantBaseline="middle">
              {Math.round(s.values[n - 1])} %
            </text>
          </g>
        ))}
        {data.map((p, i) => (
          <g key={p.day} className="chart-hit">
            <rect x={x(i) - band / 2} y={M.top} width={band} height={ih} fill="transparent" />
            <title>
              {`${frShort(p.day)} : ${fmtP(series[0].values[i])} des KYC complétés validés (${fmtInt(p.validated)} / ${fmtInt(p.completed)})` +
                ` · ${fmtP(series[1].values[i])} des comptes ouverts (${fmtInt(p.openedValidated)} / ${fmtInt(p.opened)})`}
            </title>
            {((i % every === 0 && i <= n - 1 - every / 2) || i === n - 1) && <text x={x(i)} y={H - 8} className="chart-tick" textAnchor="middle">{frShort(p.day)}</text>}
          </g>
        ))}
      </svg>
      <figcaption className="chart-legend">
        {series.map((s) => (
          <span key={s.key}><i className={`key ${s.key === "kyc" ? "key-line" : "kyc-key-soft"}`} />{s.label}</span>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * Une barre par cohorte : la hauteur = les KYC de la cohorte, empilés par état actuel. Les traités (validés, refusés)
 * et ceux qui attendent l'investisseur sont estompés ; les KYC en attente de validation, en haut et en plein, ressortent.
 */
export function KycCohortChart({ data, states, weekly, today }: { data: KycCohort[]; states: KycState[]; weekly: boolean; today: string }) {
  if (data.length === 0) return <div className="card-empty">Aucun KYC sur la période.</div>;
  const H = 260;
  const shown = KYC_STATES.filter((s) => states.includes(s.key));
  const total = (c: KycCohort) => shown.reduce((a, s) => a + c[s.key], 0);
  const max = niceMax(Math.max(1, ...data.map(total)));
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom - 14;
  const base = M.top + 14 + ih;
  const n = data.length;
  const band = iw / n;
  const bw = Math.max(3, Math.min(34, band * 0.72));
  const x = (i: number) => M.left + band * i + band / 2;
  const y = (v: number) => base - (v / max) * ih;
  const every = Math.ceil(n / (weekly ? 13 : 12));
  const label = (c: string) => (weekly ? frShort(c) : frMonth(c));
  const treated = (c: KycCohort) => c.validated + c.refused;
  const completed = (c: KycCohort) => c.validated + c.refused + c.returned + c.pending;
  // Cohorte en cours : la semaine (ou le mois) d'aujourd'hui
  const current = data.length > 0 && data[data.length - 1].cohort <= today && (weekly ? addDays(data[data.length - 1].cohort, 7) > today : data[data.length - 1].cohort.slice(0, 7) === today.slice(0, 7));

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="KYC par cohorte et par état" className="chart-svg">
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <g key={k}>
            <line x1={M.left} x2={W - M.right} y1={y(k * max)} y2={y(k * max)} className={k === 0 ? "chart-base" : "chart-grid"} />
            <text x={M.left - 8} y={y(k * max)} className="chart-tick" textAnchor="end" dominantBaseline="middle">{fmtInt(k * max)}</text>
          </g>
        ))}
        {data.map((c, i) => {
          let acc = 0;
          const isCurrent = current && i === n - 1;
          return (
            <g key={c.cohort} className="chart-hit">
              <rect x={M.left + band * i} y={M.top} width={band} height={ih + 14} fill="transparent" />
              {shown.map((s) => {
                const v = c[s.key];
                if (!v) return null;
                const y0 = y(acc + v);
                const h = y(acc) - y0;
                acc += v;
                return <rect key={s.key} x={x(i) - bw / 2} y={y0} width={bw} height={Math.max(1, h)} fill={s.color} className={s.muted ? "kyc-seg-muted" : "kyc-seg"} />;
              })}
              {states.includes("pending") && c.pending > 0 && (
                <text x={x(i)} y={y(acc) - 4} className="kyc-bar-label" textAnchor="middle">{fmtInt(c.pending)}</text>
              )}
              <title>
                {`${weekly ? "Semaine du " : ""}${weekly ? frShort(c.cohort) : frMonth(c.cohort)}${isCurrent ? " (en cours)" : ""} : ${fmtInt(total(c))} compte(s)` +
                  shown.filter((s) => c[s.key]).map((s) => ` · ${s.label} ${fmtInt(c[s.key])}`).join("") +
                  (completed(c) > 0 ? ` · traités ${fmtP(pct(treated(c), completed(c)))} des KYC complétés` : "")}
              </title>
              {i % every === 0 && <text x={x(i)} y={H - 8} className="chart-tick" textAnchor="middle">{label(c.cohort)}</text>}
            </g>
          );
        })}
      </svg>
      <figcaption className="chart-legend">
        {[...shown].reverse().map((s) => (
          <span key={s.key}><i className="key" style={{ background: s.color, opacity: s.muted ? 0.35 : 1 }} />{s.label}</span>
        ))}
      </figcaption>
    </figure>
  );
}

function addDays(d: string, n: number) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
