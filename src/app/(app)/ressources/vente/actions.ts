"use server";

import { revalidatePath } from "next/cache";
import { db, schema } from "@/lib/db";
import { requireFounder } from "@/lib/auth/session";
import { requireView } from "@/lib/auth/views";
import { audit } from "@/lib/auth/audit";
import { docOf, getSalesKit, isAudience, isDocKey } from "@/lib/vente";

/** Qui voit un document d'un kit de vente : tous, ou les founders seulement. Réservé aux founders. */
export async function setDocAudience(fd: FormData): Promise<void> {
  await requireView("/ressources/vente");
  const me = await requireFounder();
  const kit = getSalesKit(String(fd.get("kit") ?? ""));
  const doc = fd.get("doc");
  const audience = fd.get("audience");
  if (!kit || !isDocKey(doc) || !isAudience(audience)) return;
  const values = { audience, updatedBy: me.id, updatedAt: new Date() };
  await db
    .insert(schema.salesResourceAccess)
    .values({ kit: kit.slug, doc, ...values })
    .onConflictDoUpdate({ target: [schema.salesResourceAccess.kit, schema.salesResourceAccess.doc], set: values });
  await audit("sales_resource_access_changed", me.email, { kit: kit.slug, doc, label: docOf(doc).label, audience });
  revalidatePath("/ressources/vente", "layout");
}

/** Variante d'opération affichée d'un kit (ex. 570 ou 717 actions). Réservé aux founders. */
export async function setKitScenario(fd: FormData): Promise<void> {
  await requireView("/ressources/vente");
  const me = await requireFounder();
  const kit = getSalesKit(String(fd.get("kit") ?? ""));
  const value = String(fd.get("scenario") ?? "");
  if (!kit?.scenarios || !kit.scenarios.options.some((o) => o.value === value)) return;
  const values = { value, updatedBy: me.id, updatedAt: new Date() };
  await db
    .insert(schema.salesKitSettings)
    .values({ kit: kit.slug, key: "scenario", ...values })
    .onConflictDoUpdate({ target: [schema.salesKitSettings.kit, schema.salesKitSettings.key], set: values });
  await audit("sales_kit_scenario_changed", me.email, { kit: kit.slug, scenario: value });
  revalidatePath("/ressources/vente", "layout");
}
