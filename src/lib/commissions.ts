/**
 * Règles de rémunération des prestataires (Tableaux de bord › Commissions), reprises du calculateur de l'Excel
 * de suivi des commissions. Fonctions pures : les requêtes (src/lib/queries/commissions.ts) fournissent les
 * collectes et les comptes, tout le calcul se fait ici.
 */

/** Commission OP : tranches marginales sur la collecte payée de l'opération attribuée au closer. */
export const OP_TRANCHES: { from: number; to: number; rate: number; label: string }[] = [
  { from: 0, to: 400_000, rate: 0.01, label: "0 à 400 k€" },
  { from: 400_000, to: 700_000, rate: 0.013, label: "400 à 700 k€" },
  { from: 700_000, to: 1_000_000, rate: 0.016, label: "700 k€ à 1 M€" },
  { from: 1_000_000, to: Infinity, rate: 0.02, label: "Plus de 1 M€" },
];

/**
 * Bonus nouveaux clients de l'opération (personnes dont c'est la première opération) : rien sous BONUS_MIN, puis
 * un montant par nouveau client, par tranche marginale (les 15 premiers comptent dès qu'on atteint 15).
 */
export const BONUS_MIN = 15;
export const BONUS_TRANCHES: { from: number; to: number; amount: number; label: string }[] = [
  { from: 0, to: 15, amount: 15, label: "1 à 15" },
  { from: 15, to: 30, amount: 25, label: "16 à 30" },
  { from: 30, to: 50, amount: 35, label: "31 à 50" },
  { from: 50, to: Infinity, amount: 50, label: "51 et plus" },
];

/** Commission KYC : par semaine (lundi → dimanche), payée seulement à partir de KYC_WEEK_MIN KYC dans la semaine. */
export const KYC_AMOUNT = 15;
export const KYC_WEEK_MIN = 2;
/** Première semaine commissionnée (démo : début de l'historique fictif). */
export const KYC_START = "2025-06-02";

export type Tranche = { label: string; rate: string; base: number; amount: number };

const slice = (x: number, from: number, to: number) => Math.min(Math.max(x - from, 0), to - from);
const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (r: number) => `${(r * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;

export function opTranches(collected: number): Tranche[] {
  return OP_TRANCHES.map((t) => ({ label: t.label, rate: pct(t.rate), base: slice(collected, t.from, t.to), amount: slice(collected, t.from, t.to) * t.rate }));
}

export function bonusTranches(newClients: number): Tranche[] {
  return BONUS_TRANCHES.map((t) => {
    const base = newClients < BONUS_MIN ? 0 : slice(newClients, t.from, t.to);
    return { label: t.label, rate: `${t.amount} €`, base, amount: base * t.amount };
  });
}

export type OpCommission = { collected: number; newClients: number; commission: number; bonus: number; total: number };

export function opCommission(collected: number, newClients: number): OpCommission {
  const commission = round2(opTranches(collected).reduce((s, t) => s + t.amount, 0));
  const bonus = bonusTranches(newClients).reduce((s, t) => s + t.amount, 0);
  return { collected, newClients, commission, bonus, total: round2(commission + bonus) };
}

/** Montant KYC d'une semaine à `count` KYC. */
export const kycWeekAmount = (count: number) => (count >= KYC_WEEK_MIN ? count * KYC_AMOUNT : 0);

/** Lundi (AAAA-MM-JJ) de la semaine d'une date. */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Une semaine est arrêtée au `until` si elle est terminée la veille au plus tard (son dimanche < until). */
export const weekClosedBy = (monday: string, until: string) => addDays(monday, 6) < until;

/* ───────────────────────── Factures ───────────────────────── */

export const INVOICE_KINDS = {
  fixe: "Fixe",
  op: "Com. OP",
  kyc: "Com. KYC",
  autre: "Autre",
} as const;
export type InvoiceKind = keyof typeof INVOICE_KINDS;
export const isInvoiceKind = (k: string): k is InvoiceKind => k in INVOICE_KINDS;
/** Coûts fixes du graphique ; tout le reste est variable. */
export const isFixedCost = (k: string) => k === "fixe";

export const INVOICE_STATUSES = { envoyee: "Envoyée", payee: "Payée" } as const;
export type InvoiceStatus = keyof typeof INVOICE_STATUSES;
export const isInvoiceStatus = (s: string): s is InvoiceStatus => s in INVOICE_STATUSES;

export const COMMISSION_ENTITIES = { micro: "Micro-entreprise", societe: "Société" } as const;
export const isEntity = (e: string): e is keyof typeof COMMISSION_ENTITIES => e in COMMISSION_ENTITIES;

/** Écart sous lequel facturé et calculé sont considérés égaux (arrondis). */
export const MATCH_TOLERANCE = 1;

export const ttc = (ht: number, vatRate: number) => round2(ht * (1 + vatRate));

/* ───────────────────────── Rapprochement calculé / facturé ───────────────────────── */

type InvoiceLike = { prestataireId: string; kind: string; operationId: string | null; kycUntil: string | null; amountHt: number; status: string };
type OpRowLike = { operationId: string; operationName: string; status: string | null; lastPayment: string | null; memberId: string | null; collected: number; subscriptions: number; newClients: number };
type PrestataireLike = { id: string; memberId: string | null };

/** Où en est une commission : rien, à facturer, facturée (écart nul), reste à facturer, trop facturé. */
export type MatchState = "none" | "todo" | "ongoing" | "ok" | "under" | "over";

export function matchState(calc: number, invoiced: number, hasInvoice: boolean, ended: boolean): MatchState {
  if (!hasInvoice) return calc > 0 ? (ended ? "todo" : "ongoing") : "none";
  const gap = calc - invoiced;
  if (Math.abs(gap) < MATCH_TOLERANCE) return "ok";
  return gap > 0 ? "under" : "over";
}

export type OpCell = OpCommission & { subscriptions: number; invoiced: number; invoiceCount: number; allPaid: boolean; gap: number; state: MatchState };

export type OpLine = {
  operationId: string;
  operationName: string;
  status: string | null;
  ended: boolean;
  lastPayment: string | null;
  cells: Record<string, OpCell>;
  collected: number;
  /** collecte des closers qui ne sont pas des prestataires commissionnés */
  others: { name: string; collected: number }[];
  noCloser: { collected: number; subscriptions: number };
};

/** Une ligne par opération ayant une collecte d'un prestataire commissionné ou une facture OP. */
export function buildOpLines(rows: OpRowLike[], prestataires: PrestataireLike[], invoices: InvoiceLike[], memberNames: Map<string, string>): OpLine[] {
  const byMember = new Map(prestataires.filter((p) => p.memberId).map((p) => [p.memberId!, p.id]));
  const lines = new Map<string, OpLine>();
  const line = (r: Pick<OpRowLike, "operationId" | "operationName" | "status" | "lastPayment">) => {
    let l = lines.get(r.operationId);
    if (!l) {
      l = { operationId: r.operationId, operationName: r.operationName, status: r.status, ended: r.status === "SUBSCRIPTION_ENDED", lastPayment: r.lastPayment, cells: {}, collected: 0, others: [], noCloser: { collected: 0, subscriptions: 0 } };
      lines.set(r.operationId, l);
    }
    return l;
  };
  for (const r of rows) {
    const l = line(r);
    l.collected += r.collected;
    const pid = r.memberId ? byMember.get(r.memberId) : undefined;
    if (pid) l.cells[pid] = { ...opCommission(r.collected, r.newClients), subscriptions: r.subscriptions, invoiced: 0, invoiceCount: 0, allPaid: true, gap: 0, state: "none" };
    else if (r.memberId) l.others.push({ name: memberNames.get(r.memberId) ?? "(utilisateur inconnu)", collected: r.collected });
    else l.noCloser = { collected: r.collected, subscriptions: r.subscriptions };
  }
  for (const inv of invoices) {
    if (inv.kind !== "op" || !inv.operationId) continue;
    const l = lines.get(inv.operationId);
    if (!l) continue;
    const c = (l.cells[inv.prestataireId] ??= { ...opCommission(0, 0), subscriptions: 0, invoiced: 0, invoiceCount: 0, allPaid: true, gap: 0, state: "none" });
    c.invoiced += inv.amountHt;
    c.invoiceCount += 1;
    c.allPaid &&= inv.status === "payee";
  }
  for (const l of lines.values()) {
    for (const c of Object.values(l.cells)) {
      c.invoiced = round2(c.invoiced);
      c.gap = round2(c.total - c.invoiced);
      c.state = matchState(c.total, c.invoiced, c.invoiceCount > 0, l.ended);
    }
  }
  return [...lines.values()].filter((l) => Object.keys(l.cells).length > 0);
}

export type KycWeek = { week: string; counts: Record<string, number> };

export type KycSummary = {
  prestataireId: string;
  /** dernière date d'arrêt facturée (kycUntil le plus récent), null = jamais facturé */
  lastUntil: string | null;
  calcBilledPeriod: number;
  countBilledPeriod: number;
  invoiced: number;
  allPaid: boolean;
  gap: number;
  state: MatchState;
  /** semaines terminées après lastUntil : à facturer */
  toInvoice: number;
  toInvoiceCount: number;
};

/**
 * Semaines KYC par prestataire (Conseiller) et rapprochement cumulé : calculé sur les semaines arrêtées à la
 * dernière facture (`kycUntil`) face au total facturé, puis ce qui reste à facturer sur les semaines terminées
 * depuis (jusqu'à `today`).
 */
export function buildKyc(rows: { week: string; memberId: string | null; count: number }[], prestataires: PrestataireLike[], invoices: InvoiceLike[], today: string) {
  const byMember = new Map(prestataires.filter((p) => p.memberId).map((p) => [p.memberId!, p.id]));
  const weeks = new Map<string, KycWeek>();
  for (const r of rows) {
    const pid = r.memberId ? byMember.get(r.memberId) : undefined;
    if (!pid) continue;
    const w = weeks.get(r.week) ?? { week: r.week, counts: {} };
    w.counts[pid] = (w.counts[pid] ?? 0) + r.count;
    weeks.set(r.week, w);
  }
  const list = [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week));
  const summaries: KycSummary[] = prestataires.filter((p) => p.memberId).map((p) => {
    const own = invoices.filter((i) => i.kind === "kyc" && i.prestataireId === p.id);
    const lastUntil = own.reduce<string | null>((m, i) => (i.kycUntil && (!m || i.kycUntil > m) ? i.kycUntil : m), null);
    let calcBilledPeriod = 0, countBilledPeriod = 0, toInvoice = 0, toInvoiceCount = 0;
    for (const w of list) {
      const n = w.counts[p.id] ?? 0;
      const amount = kycWeekAmount(n);
      if (lastUntil && weekClosedBy(w.week, lastUntil)) {
        calcBilledPeriod += amount;
        if (amount) countBilledPeriod += n;
      } else if (weekClosedBy(w.week, today)) {
        toInvoice += amount;
        if (amount) toInvoiceCount += n;
      }
    }
    const invoiced = round2(own.reduce((s, i) => s + i.amountHt, 0));
    return {
      prestataireId: p.id,
      lastUntil,
      calcBilledPeriod,
      countBilledPeriod,
      invoiced,
      allPaid: own.every((i) => i.status === "payee"),
      gap: round2(calcBilledPeriod - invoiced),
      state: own.length ? matchState(calcBilledPeriod, invoiced, true, true) : toInvoice > 0 ? "todo" : "none",
      toInvoice,
      toInvoiceCount,
    };
  });
  return { weeks: list, summaries };
}
