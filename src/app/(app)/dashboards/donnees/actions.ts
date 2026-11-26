"use server";

import { requireView } from "@/lib/auth/views";
import { dataCheck } from "@/lib/dataChecks";
import { getCheckRecords, type CheckRecord } from "@/lib/queries/dataChecks";

/** Fiches d'une valeur d'un contrôle de Santé des données, chargées à l'ouverture puis 10 par 10. */
export async function loadCheckRecords(key: string, item: string | null, offset: number): Promise<CheckRecord[]> {
  await requireView("/dashboards/donnees");
  if (!dataCheck(key)?.records) return [];
  if (item !== null && (typeof item !== "string" || item.length > 500)) return [];
  const from = Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0;
  return getCheckRecords(key, item, from);
}
