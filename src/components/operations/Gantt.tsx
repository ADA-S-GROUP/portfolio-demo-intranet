import { MILESTONES, PHASES } from "@/lib/levees";
import { effectiveMilestones, isLate, type OperationTimeline } from "@/lib/queries/levees";

const W = 1040;
const LABEL = 200;
const RIGHT = 16;
const ROW = 34;
const TOP = 26;
const DAY = 86_400_000;

const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const frDate = (d: string) => d.split("-").reverse().join("/");
const frShort = (ms: number) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(ms));
const frMonth = (ms: number) => new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(ms));

type Bar = {
  op: OperationTimeline;
  ms: ReturnType<typeof effectiveMilestones>;
  start: string | null;
  end: string | null;
  /** Opération pas encore bouclée : sa barre est prolongée jusqu'à aujourd'hui. */
  open: boolean;
};

/** Début / fin affichés d'une opération : premier et dernier jalon, prolongés jusqu'à aujourd'hui si elle est en cours. */
export function barOf(op: OperationTimeline, today: string): Bar {
  const ms = effectiveMilestones(op);
  const dates = ms.filter(Boolean).map((m) => m!.date);
  if (op.firstActivity) dates.push(op.firstActivity);
  if (op.lastActivity) dates.push(op.lastActivity);
  const open = op.status !== "SUBSCRIPTION_ENDED" && !ms[MILESTONES.length - 1]?.done;
  if (dates.length === 0) return { op, ms, start: null, end: null, open };
  dates.sort();
  let end = dates[dates.length - 1];
  if (open && end < today) end = today;
  return { op, ms, start: dates[0], end, open };
}

/** Graduations : chaque lundi sur une fenêtre courte, un lundi sur deux ou chaque mois au-delà. */
function ticks(minT: number, maxT: number): { at: number; label: string }[] {
  const days = (maxT - minT) / DAY;
  const out: { at: number; label: string }[] = [];
  if (days > 150) {
    const d = new Date(minT);
    for (let m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); m < maxT; ) {
      out.push({ at: m, label: frMonth(m) });
      const n = new Date(m);
      m = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
    }
    return out;
  }
  const step = days > 60 ? 14 : 7;
  const d = new Date(minT);
  for (let m = minT + ((8 - d.getUTCDay()) % 7) * DAY; m < maxT; m += step * DAY) out.push({ at: m, label: frShort(m) });
  return out;
}

/**
 * Gantt des opérations sur une fenêtre de dates : une ligne par opération, colorée par phase entre deux jalons.
 * Jalon plein = réalisé ; creux = prévu ; rouge = prévu, dépassé et pas encore réalisé. Partie future estompée.
 * Rendu serveur ; chaque ligne mène au détail de l'opération.
 */
export function Gantt({
  ops,
  today,
  from,
  to,
  selected,
  hrefFor,
}: {
  ops: OperationTimeline[];
  today: string;
  from: string;
  to: string;
  selected: string;
  hrefFor: (id: string) => string;
}) {
  const bars = ops.map((o) => barOf(o, today));
  if (bars.length === 0) return <div className="card-empty">Aucune opération sur cette période.</div>;

  const minT = t(from);
  const maxT = t(to) + DAY;
  const iw = W - LABEL - RIGHT;
  const x = (d: string | number) => LABEL + (((typeof d === "string" ? t(d) : d) - minT) / (maxT - minT)) * iw;
  const clampX = (v: number) => Math.min(Math.max(v, LABEL), W - RIGHT);
  const H = TOP + bars.length * ROW + 24;
  const xToday = x(today);

  return (
    <figure className="chart gantt">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg gantt-svg" role="img" aria-label={`Gantt des opérations du ${frDate(from)} au ${frDate(to)}`}>
        <defs>
          <clipPath id="gantt-area">
            <rect x={LABEL} y={0} width={iw} height={H} />
          </clipPath>
        </defs>
        {ticks(minT, maxT).map((k) => (
          <g key={k.at}>
            <line x1={x(k.at)} x2={x(k.at)} y1={TOP - 6} y2={H - 18} className="chart-grid" />
            <text x={x(k.at) + 4} y={TOP - 10} className="chart-tick">{k.label}</text>
          </g>
        ))}
        {bars.map((b, row) => {
          const y = TOP + row * ROW;
          const mid = y + ROW / 2;
          const known = b.ms.filter(Boolean) as NonNullable<Bar["ms"][number]>[];
          const segs: { from: string; to: string; phase: number; label: string }[] = [];
          const { start, end } = b;
          if (start && end) {
            // Avant le premier jalon connu : phase qui y mène
            if (known.length && start < known[0].date) segs.push({ from: start, to: known[0].date, phase: known[0].index, label: PHASES[known[0].index].label });
            known.forEach((m, i) => {
              const segEnd = known[i + 1]?.date ?? (b.open || end > m.date ? end : null);
              if (!segEnd || segEnd <= m.date || m.index >= MILESTONES.length - 1) return;
              // Jalon(s) intermédiaire(s) inconnu(s) : le segment couvre plusieurs phases
              const last = known[i + 1]?.index ?? m.index + 1;
              const label = last > m.index + 1 ? `${PHASES[m.index + 1].label} → ${PHASES[last].label}` : PHASES[m.index + 1].label;
              segs.push({ from: m.date, to: segEnd, phase: m.index + 1, label });
            });
            if (!known.length) segs.push({ from: start, to: end, phase: 1, label: PHASES[1].label });
          }
          const active = b.op.id === selected;
          return (
            <a key={b.op.id} href={hrefFor(b.op.id)} className={active ? "gantt-row gantt-row-active" : "gantt-row"}>
              <rect x={0} y={y} width={W} height={ROW} className="gantt-row-bg" />
              <text x={8} y={mid} className="gantt-label" dominantBaseline="middle">
                {b.op.name.length > 26 ? `${b.op.name.slice(0, 25)}…` : b.op.name}
              </text>
              {!start && (
                <text x={LABEL + 6} y={mid} className="gantt-empty" dominantBaseline="middle">Dates à planifier →</text>
              )}
              <g clipPath="url(#gantt-area)">
                {segs.map((s, i) => {
                  const x1 = x(s.from);
                  const x2 = Math.max(x(s.to), x1 + 3);
                  return (
                    <g key={i}>
                      <title>{`${s.label} : du ${frDate(s.from)} au ${frDate(s.to)}`}</title>
                      <rect x={x1} y={y + 9} width={x2 - x1} height={ROW - 18} fill={PHASES[s.phase].color} />
                    </g>
                  );
                })}
                {known.map((m) => {
                  const cx = x(m.date);
                  if (cx < LABEL - 6 || cx > W - RIGHT + 6) return null;
                  const r = 5.5;
                  const late = isLate(m, today);
                  const cls = m.done ? "gantt-ms gantt-ms-done" : late ? "gantt-ms gantt-ms-late" : "gantt-ms gantt-ms-planned";
                  return (
                    <g key={m.index}>
                      <title>
                        {`${MILESTONES[m.index].label}${m.done ? ` : réalisé le ${frDate(m.done)}` : late ? " : en retard" : ""}${m.planned ? ` · prévu le ${frDate(m.planned)}` : ""}`}
                      </title>
                      <path d={`M${cx},${mid - r} L${cx + r},${mid} L${cx},${mid + r} L${cx - r},${mid} Z`} className={cls} />
                    </g>
                  );
                })}
              </g>
              {start && end && t(end) < minT && (
                <text x={LABEL + 6} y={mid} className="gantt-empty" dominantBaseline="middle">← terminée le {frDate(end)}</text>
              )}
              {start && t(start) >= maxT && (
                <text x={W - RIGHT - 6} y={mid} className="gantt-empty" textAnchor="end" dominantBaseline="middle">débute le {frDate(start)} →</text>
              )}
            </a>
          );
        })}
        <line x1={clampX(xToday)} x2={clampX(xToday)} y1={TOP - 6} y2={H - 18} className="gantt-today" />
        <text x={clampX(xToday)} y={H - 4} className="gantt-today-label" textAnchor="middle">aujourd&apos;hui</text>
      </svg>
      <div className="chart-legend">
        {PHASES.slice(1).map((p) => (
          <span key={p.label}><span className="key" style={{ background: p.color }} />{p.label}</span>
        ))}
        <span><span className="gantt-key gantt-key-done" />Jalon réalisé</span>
        <span><span className="gantt-key gantt-key-planned" />Jalon prévu</span>
        <span><span className="gantt-key gantt-key-late" />Prévu, dépassé, pas réalisé</span>
      </div>
    </figure>
  );
}
