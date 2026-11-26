import "server-only";
import type { ScopeOption } from "@/components/sales/ScopeSelect";
import { addDays, KYC_START, mondayOf } from "@/lib/commissions";
import type { SearchParams } from "@/lib/filters";
import { operationStatusLabel } from "@/lib/levees";
import { getFilterOptions } from "@/lib/queries/dashboards";
import { getOperationOptions } from "@/lib/queries/levees";
import { getMyMemberIds } from "@/lib/queries/sales";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const frShort = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Semaines proposées pour les KYC : la semaine en cours et les précédentes, sans remonter avant la première semaine commissionnée. */
const WEEKS = 12;

/**
 * Ce que les deux onglets Sales lisent dans l'URL : le conseiller (`expert` absent = la personne connectée si elle
 * est conseiller ; vide = toute l'équipe), l'opération (`op`, défaut : la première, ouvertes d'abord) et la semaine
 * des KYC (`semaine` = un lundi, défaut : la semaine en cours).
 */
export async function salesScope(sp: SearchParams, email: string, today: string) {
  const [options, operations, mine] = await Promise.all([getFilterOptions(), getOperationOptions(), getMyMemberIds(email)]);
  const experts = options.experts;
  const asked = one(sp.expert);
  const expertId =
    asked === undefined ? (experts.find((e) => mine.includes(e.value))?.value ?? null)
    : UUID.test(asked) && experts.some((e) => e.value === asked.toLowerCase()) ? asked.toLowerCase()
    : null;
  const expert = experts.find((e) => e.value === expertId) ?? null;
  const op = operations.find((o) => o.id === one(sp.op)) ?? operations[0] ?? null;

  const current = mondayOf(today);
  const weeks: ScopeOption[] = [];
  for (let m = current, i = 0; i < WEEKS && m >= KYC_START; m = addDays(m, -7), i++) {
    weeks.push({ value: m, label: m === current ? `Cette semaine (depuis le lundi ${frShort(m)})` : `Semaine du ${frShort(m)} au ${frShort(addDays(m, 6))}` });
  }
  const askedWeek = one(sp.semaine) ?? "";
  const week = DATE.test(askedWeek) && weeks.some((w) => w.value === askedWeek) ? askedWeek : current;

  /** Paramètres à garder d'un filtre à l'autre (null = absent de l'URL). */
  const params = { expert: asked === undefined ? null : (expertId ?? ""), op: op?.id ?? null, semaine: week === current ? null : week };
  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== null)).toString();

  return {
    experts,
    expertOptions: [{ value: "", label: "Toute l'équipe" }, ...experts] as ScopeOption[],
    mine,
    expertId,
    expert,
    operations,
    operationOptions: operations.map((o) => ({ value: o.id, label: o.name, group: operationStatusLabel(o.status) })) as ScopeOption[],
    op,
    weeks,
    week,
    weekEnd: week === current ? today : addDays(week, 6),
    currentWeek: week === current,
    params,
    query,
  };
}
