"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireView } from "@/lib/auth/views";
import { cleanUrl } from "@/lib/links";
import { TEMPLATES, UTM_PARAMS, buildUtmUrl, isValidValue, type UtmValues } from "@/lib/utm";

export type UtmLinkInput = { template?: string | null; destination: string; values: Partial<UtmValues>; note?: string };
export type UtmLinkResult = { error?: string; url?: string };

const PATH = "/dashboards/acquisition/utm";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Garde un lien généré dans l'historique (appelé à la copie). Le lien est reconstruit côté serveur ; un lien
 * identique déjà gardé n'est pas dupliqué. Les valeurs hors nomenclature sont acceptées (simple avertissement à
 * l'écran), seul le format est imposé.
 */
export async function saveUtmLink(input: UtmLinkInput): Promise<UtmLinkResult> {
  const { user } = await requireView("/dashboards/acquisition");
  const destination = cleanUrl(input.destination ?? "");
  if (!destination) return { error: "La destination doit commencer par https://." };
  const values: Partial<UtmValues> = {};
  for (const p of UTM_PARAMS) {
    const v = (input.values?.[p] ?? "").trim().slice(0, 150);
    if (!v) continue;
    if (!isValidValue(v)) return { error: `${p} : minuscules, chiffres, tiret et underscore uniquement.` };
    values[p] = v;
  }
  if (!values.utm_source || !values.utm_medium || !values.utm_campaign) return { error: "Renseignez la source, le medium et la campagne." };
  const template = TEMPLATES.some((t) => t.key === input.template) ? input.template! : null;
  const url = buildUtmUrl(destination, values);
  const l = schema.utmLinks;
  const [existing] = await db.select({ id: l.id }).from(l).where(eq(l.url, url)).limit(1);
  if (existing) return { url };
  await db.insert(l).values({
    template,
    destination,
    utmSource: values.utm_source,
    utmMedium: values.utm_medium,
    utmCampaign: values.utm_campaign,
    utmContent: values.utm_content ?? null,
    utmTerm: values.utm_term ?? null,
    url,
    note: input.note?.trim().slice(0, 300) || null,
    createdBy: user.id,
  });
  revalidatePath(PATH);
  return { url };
}

export async function deleteUtmLink(id: string): Promise<UtmLinkResult> {
  await requireView("/dashboards/acquisition");
  if (!ID.test(id)) return { error: "Lien inconnu." };
  await db.delete(schema.utmLinks).where(eq(schema.utmLinks.id, id));
  revalidatePath(PATH);
  return {};
}
