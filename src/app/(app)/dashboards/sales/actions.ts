"use server";

import { requireView } from "@/lib/auth/views";
import { addDays, KYC_START, mondayOf } from "@/lib/commissions";
import { todayParisDate } from "@/lib/filters";
import { getKycWeekByExpert } from "@/lib/queries/sales";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type KycWeekTotals = { eligible: number; kyc: number };

/**
 * KYC d'une semaine (un lundi, de KYC_START à la semaine en cours) pour un conseiller, ou toute l'équipe (`expert`
 * null) : la carte « KYC de la semaine » se recalcule seule quand on change de semaine.
 */
export async function loadKycWeek(expert: string | null, monday: string): Promise<KycWeekTotals | null> {
  await requireView("/dashboards/sales");
  const today = todayParisDate();
  if (typeof monday !== "string" || !DATE.test(monday) || mondayOf(monday) !== monday || monday < KYC_START || monday > mondayOf(today)) return null;
  if (expert !== null && (typeof expert !== "string" || !UUID.test(expert))) return null;
  const end = monday === mondayOf(today) ? today : addDays(monday, 6);
  const lines = await getKycWeekByExpert(monday, end);
  const mine = expert ? lines.filter((l) => l.memberId === expert.toLowerCase()) : lines;
  return { eligible: mine.reduce((n, l) => n + l.eligible, 0), kyc: mine.reduce((n, l) => n + l.kyc, 0) };
}
