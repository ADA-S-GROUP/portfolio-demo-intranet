import type { ListDay, ListPerf } from "@/lib/queries/calls";

const W = 1040;
const LABEL = 300;
const RIGHT = 70;
const ROW = 28;
const TOP = 26;
const DAY = 86_400_000;

const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const frShort = (d: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
/** Coupe au milieu : le début (sales, type) et la fin (critère, semaine) distinguent les listes. */
const shorten = (s: string, max = 46) => (s.length > max ? `${s.slice(0, 18)}…${s.slice(-(max - 19))}` : s);

/** Couleur de la barre selon le taux de connexion de la liste, comparé à la moyenne (au-dessus = or, en dessous = gris). */
function tone(rate: number, avg: number): string {
  if (avg <= 0) return "#b8913d";
  const r = rate / avg;
  return r >= 1.2 ? "#1f7a70" : r >= 0.8 ? "#2a9d8f" : "#c9c3b6";
}

/**
 * Gantt des listes d'appel : une ligne par liste, du premier au dernier appel ; chaque jour d'appel est une
 * graduation dont la hauteur suit le nombre d'appels. Rendu serveur, info-bulles natives.
 */
export function ListGantt({ lists, days, avgRate, today }: { lists: ListPerf[]; days: ListDay[]; avgRate: number; today: string }) {
  if (lists.length === 0) return <div className="card-empty">Aucun appel sur cette période.</div>;

  const minT = Math.min(...lists.map((l) => t(l.firstCall))) - 2 * DAY;
  const maxT = Math.max(t(today), ...lists.map((l) => t(l.lastCall))) + 2 * DAY;
  const iw = W - LABEL - RIGHT;
  const x = (ms: number) => LABEL + ((ms - minT) / (maxT - minT)) * iw;
  const dayW = Math.max(2, (iw * DAY) / (maxT - minT));
  const H = TOP + lists.length * ROW + 22;
  const byList = new Map<string, ListDay[]>();
  for (const d of days) byList.set(d.list, [...(byList.get(d.list) ?? []), d]);
  const maxDay = Math.max(1, ...days.map((d) => d.calls));

  // Graduations : un lundi sur un ou deux selon la largeur de la fenêtre
  const weeks: number[] = [];
  const start = new Date(minT);
  let m = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + ((8 - start.getUTCDay()) % 7));
  const step = (maxT - minT) / DAY > 90 ? 14 : 7;
  for (; m < maxT; m += step * DAY) weeks.push(m);

  return (
    <figure className="chart gantt">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg gantt-svg" role="img" aria-label="Période d'utilisation des listes d'appel">
        {weeks.map((w) => (
          <g key={w}>
            <line x1={x(w)} x2={x(w)} y1={TOP - 6} y2={H - 18} className="chart-grid" />
            <text x={x(w) + 3} y={TOP - 10} className="chart-tick">{frShort(new Date(w).toISOString().slice(0, 10))}</text>
          </g>
        ))}
        {lists.map((l, row) => {
          const y = TOP + row * ROW;
          const x1 = x(t(l.firstCall));
          const x2 = x(t(l.lastCall) + DAY);
          const rate = l.contacts ? l.connected / l.contacts : 0;
          const color = tone(rate, avgRate);
          return (
            <a key={l.list} href={`#liste-${row}`} className="gantt-row">
              <rect x={0} y={y} width={W} height={ROW} className="gantt-row-bg" />
              <text x={8} y={y + ROW / 2} className="gantt-label" dominantBaseline="middle">
                {shorten(l.list)}
              </text>
              <g>
                <title>
                  {`${l.list}\n${l.sales}\nDu ${frShort(l.firstCall)} au ${frShort(l.lastCall)} · ${l.activeDays} jour${l.activeDays > 1 ? "s" : ""} d'appel · ${l.calls} appels · ${l.contacts} contacts · ${nf1.format(100 * rate)} % connectés`}
                </title>
                <rect x={x1} y={y + 7} width={Math.max(3, x2 - x1)} height={ROW - 14} rx={3} fill={color} opacity={0.35} />
                {(byList.get(l.list) ?? []).map((d) => {
                  const h = 4 + ((ROW - 12) * d.calls) / maxDay;
                  return <rect key={d.day} x={x(t(d.day))} y={y + ROW / 2 - h / 2} width={dayW} height={h} rx={1} fill={color} />;
                })}
              </g>
              <text x={W - RIGHT + 8} y={y + ROW / 2} className="gantt-rate" dominantBaseline="middle">{nf1.format(100 * rate)} %</text>
            </a>
          );
        })}
        <line x1={x(t(today))} x2={x(t(today))} y1={TOP - 6} y2={H - 18} className="gantt-today" />
        <text x={x(t(today))} y={H - 4} className="gantt-today-label" textAnchor="middle">aujourd&apos;hui</text>
        <text x={W - RIGHT + 8} y={TOP - 10} className="chart-tick">Connexion</text>
      </svg>
      <div className="chart-legend">
        <span><span className="key" style={{ background: "#1f7a70" }} />Connexion nettement au-dessus de la moyenne</span>
        <span><span className="key" style={{ background: "#2a9d8f" }} />Dans la moyenne (± 20 %)</span>
        <span><span className="key" style={{ background: "#c9c3b6" }} />En dessous</span>
        <span>Hauteur des graduations = appels du jour</span>
      </div>
    </figure>
  );
}
