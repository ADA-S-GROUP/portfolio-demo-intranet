import type { CohortRow } from "@/lib/queries/dashboards";

/**
 * Alertes de la Vue cohortes : la dernière cohorte terminée face à une référence (la cohorte précédente, ou la
 * moyenne des cohortes terminées d'avant). Une étape (taille de la cohorte ou taux d'une étape) qui varie de plus du
 * seuil déclenche une alerte, expliquée par canal d'acquisition (version agrégée). Un canal dont le volume de leads
 * varie de plus du seuil déclenche aussi la sienne.
 */
export const DEFAULT_ALERT_PCT = 20;
export const ALERT_PCTS = [10, 15, 20, 25, 30, 50];
export type AlertRef = "previous" | "average";
/** En dessous de ce nombre de personnes, une cohorte (ou un canal) est trop petite pour déclencher une alerte. */
const MIN_BASE = 10;
/** Un canal ne remonte en alerte de volume qu'à partir de cet écart en nombre de leads. */
const MIN_CHANNEL_DELTA = 5;
/** Canaux cités dans l'explication d'une alerte, au plus. */
const MAX_DRIVERS = 3;

export type Metric = "leads" | "r0" | "r1" | "hub" | "kyc" | "clients" | "repeaters";
export type ChannelCohortRow = CohortRow & { channel: string };

export type Driver = {
  channel: string;
  prevLeads: number;
  curLeads: number;
  /** Taux de l'étape dans le canal (null pour l'alerte de volume). */
  prevRate: number | null;
  curRate: number | null;
  /** Part de la variation totale due au canal : en leads (volume) ou en points de taux. */
  contribution: number;
};

export type CohortAlert = {
  key: string;
  kind: "metric" | "channel";
  title: string;
  /** Valeurs comparées : nombre de leads, ou taux (0 à 1). */
  prev: number;
  cur: number;
  isCount: boolean;
  /** Variation relative (−0,43 = −43 %). */
  change: number;
  drivers: Driver[];
};

export type AlertResult = { prevLabel: string; curLabel: string; alerts: CohortAlert[] } | null;

const STEPS = ["leads", "r0", "r1", "hub", "kyc", "clients", "repeaters", "invested"] as const;

/**
 * Moyenne de plusieurs cohortes : chaque compteur divisé par `n` (par défaut leur nombre) ; les taux qui en découlent
 * restent pondérés par la taille des cohortes.
 */
function average<T extends CohortRow>(rows: T[], extra: Omit<T, keyof CohortRow>, label: string, n = rows.length): T {
  const out = { start: "", label, ...extra } as T;
  for (const k of STEPS) (out as CohortRow)[k] = rows.reduce((t, r) => t + r[k], 0) / Math.max(1, n);
  return out;
}

const rel = (prev: number, cur: number) => (prev > 0 ? (cur - prev) / prev : cur > 0 ? Infinity : 0);

/**
 * Compare `cur` à `prev` (deux cohortes) pour chaque étape suivie, et chaque canal pour son volume.
 * Explication d'un taux : taux global = Σ part du canal × taux du canal ; la contribution d'un canal est l'écart de
 * ce produit entre les deux cohortes (la somme des contributions = l'écart de taux global). Elle mêle donc l'effet
 * volume (un canal pèse plus ou moins) et l'effet qualité (il convertit mieux ou moins bien) : les deux sont affichés.
 */
export function cohortAlerts(
  rows: CohortRow[],
  channelRows: ChannelCohortRow[],
  panels: { key: Metric; title: string }[],
  currentStarts: string[],
  opts: { pct: number; ref: AlertRef },
): AlertResult {
  const done = rows.filter((r) => !currentStarts.includes(r.start));
  if (done.length < 2) return null;
  const cur = done[done.length - 1];
  const refRows = opts.ref === "average" ? done.slice(0, -1) : done.slice(-2, -1);
  const prev = opts.ref === "average"
    ? average(refRows, {}, `la moyenne des ${refRows.length} cohortes précédentes`)
    : refRows[0];
  const byChannel = (starts: string[]) => {
    const m = new Map<string, ChannelCohortRow>();
    for (const ch of new Set(channelRows.filter((c) => starts.includes(c.start)).map((c) => c.channel))) {
      const its = channelRows.filter((c) => c.channel === ch && starts.includes(c.start));
      // Moyenne sur toutes les cohortes de référence, y compris celles où le canal n'a amené personne.
      m.set(ch, average(its, { channel: ch }, ch, starts.length));
    }
    return m;
  };
  const pc = byChannel(refRows.map((r) => r.start));
  const cc = byChannel([cur.start]);
  const limit = opts.pct / 100;
  const channels = [...new Set([...pc.keys(), ...cc.keys()])];
  const alerts: CohortAlert[] = [];
  const bigEnough = prev.leads >= MIN_BASE && cur.leads >= MIN_BASE;

  for (const p of bigEnough ? panels : []) {
    const isCount = p.key === "leads";
    const pv = isCount ? prev.leads : prev[p.key] / prev.leads;
    const cv = isCount ? cur.leads : cur[p.key] / cur.leads;
    const change = rel(pv, cv);
    if (Math.abs(change) <= limit || (pv === 0 && cv === 0)) continue;
    const drivers = channels
      .map((ch): Driver => {
        const a = pc.get(ch);
        const b = cc.get(ch);
        const pl = a?.leads ?? 0;
        const cl = b?.leads ?? 0;
        const pr = !isCount && a && pl > 0 ? a[p.key] / pl : null;
        const cr = !isCount && b && cl > 0 ? b[p.key] / cl : null;
        const contribution = isCount
          ? cl - pl
          : (b ? b[p.key] / cur.leads : 0) - (a ? a[p.key] / prev.leads : 0);
        return { channel: ch, prevLeads: pl, curLeads: cl, prevRate: pr, curRate: cr, contribution };
      })
      // On cite les canaux qui vont dans le sens de la variation, du plus au moins influent.
      .filter((d) => Math.sign(d.contribution) === Math.sign(cv - pv) && d.contribution !== 0)
      .sort((x, y) => Math.abs(y.contribution) - Math.abs(x.contribution))
      .slice(0, MAX_DRIVERS);
    alerts.push({ key: p.key, kind: "metric", title: p.title, prev: pv, cur: cv, isCount, change, drivers });
  }

  for (const ch of channels) {
    const pl = pc.get(ch)?.leads ?? 0;
    const cl = cc.get(ch)?.leads ?? 0;
    const change = rel(pl, cl);
    if (Math.max(pl, cl) < MIN_BASE || Math.abs(cl - pl) < MIN_CHANNEL_DELTA || Math.abs(change) <= limit) continue;
    alerts.push({ key: `ch:${ch}`, kind: "channel", title: ch, prev: pl, cur: cl, isCount: true, change, drivers: [] });
  }
  return { prevLabel: prev.label, curLabel: cur.label, alerts };
}
