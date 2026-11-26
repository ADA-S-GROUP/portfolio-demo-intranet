"use server";

import { requireView } from "@/lib/auth/views";
import type { Range } from "@/lib/filters";
import { isKycState } from "@/lib/kyc";
import { getKycAccounts, getRefusedBreakdown, type KycAccount, type RefusedBreakdown } from "@/lib/queries/kyc";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const range = (from: string | null, to: string | null): Range => ({
  from: from && DATE.test(from) ? from : null,
  to: to && DATE.test(to) ? to : null,
});

/** Comptes d'une liste repliée du suivi KYC, chargés à l'ouverture (états choisis, période de la page). */
export async function loadKycAccounts(states: string[], from: string | null, to: string | null): Promise<KycAccount[]> {
  await requireView("/dashboards/kyc");
  const list = [...new Set(states)].filter(isKycState);
  return getKycAccounts(list, range(from, to));
}

/** Répartition des KYC refusés de la période : à relancer, interaction prévue, lost, déjà un compte validé. */
export async function loadRefusedBreakdown(from: string | null, to: string | null): Promise<RefusedBreakdown> {
  await requireView("/dashboards/kyc");
  return getRefusedBreakdown(range(from, to));
}
