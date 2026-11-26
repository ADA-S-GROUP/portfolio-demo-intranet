"use server";

import { requireView } from "@/lib/auth/views";
import { isSegment, isStage } from "@/lib/cohortTargets";
import { parseFilters, type SearchParams } from "@/lib/filters";
import { getTargetPeople, type TargetPerson } from "@/lib/queries/dashboards";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Noms des leads d'un segment du ciblage (mêmes filtres que la page), pour aller les voir dans Attio. */
export async function loadTargetPeople(
  sp: SearchParams,
  stage: string,
  segment: string,
  cohort: string | null,
  sub: string | null = null,
): Promise<TargetPerson[]> {
  await requireView("/dashboards/cohortes");
  if (!isStage(stage) || !isSegment(segment) || (sub && !isStage(sub))) return [];
  return getTargetPeople(parseFilters(sp), stage, segment, cohort && DATE.test(cohort) ? cohort : null, sub && isStage(sub) ? sub : null);
}
