import { getCurrentUser } from "@/lib/auth/session";
import { canSeeView } from "@/lib/auth/views";
import { parseFilters, todayParisDate, type SearchParams } from "@/lib/filters";
import { getQualifyExport, type QualifyCase, type QualifyLead } from "@/lib/queries/acquisition";
import type { SourceDim } from "@/lib/queries/dashboards";

export const dynamic = "force-dynamic";

const COLUMNS: (keyof QualifyLead)[] = [
  "record_id", "nom", "entre_le", "etape",
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
  "source_declaree_l1", "source_declaree_l2", "lead_source", "lead_support",
  "source_trackee_l1", "source_trackee_l2", "lead_channel",
];

/**
 * Export CSV des leads « à qualifier » de l'onglet Acquisition (mêmes paramètres que la page : période, segment,
 * `vide` = source concernée, `cas` = vide / à définir), pour les faire analyser par Claude. Personne connectée seulement.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Connexion requise.", { status: 401 });
  if (!(await canSeeView(user, "/dashboards/acquisition"))) return new Response("Accès refusé.", { status: 403 });

  const url = new URL(req.url);
  const sp: SearchParams = Object.fromEntries(url.searchParams.entries());
  const filters = parseFilters(sp);
  const dim = (["l1", "l2", "channel"] as const).find((d) => d === sp.vide) as SourceDim | undefined;
  if (!dim) return new Response("Paramètre « vide » manquant.", { status: 400 });
  const cas: QualifyCase = sp.cas === "vide" || sp.cas === "adefinir" ? sp.cas : null;

  const rows = await getQualifyExport(filters, dim, cas);
  const cell = (v: string | null) => {
    const t = v ?? "";
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  // Séparateur « ; » et BOM : s'ouvre tel quel dans Excel en français, et se lit sans peine par Claude.
  const csv = "﻿" + [COLUMNS.join(";"), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(";"))].join("\r\n");
  const name = `a-qualifier-${dim}-${cas ?? "tous"}-${todayParisDate()}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
