"use server";

import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { audit } from "@/lib/auth/audit";
import { getViewRules } from "@/lib/auth/views";
import { VIEWS, VIEW_EDIT, VIEW_SCOPES, defaultRule, isRole, type ViewRule } from "@/lib/views";

/**
 * Enregistre l'accès de toutes les vues (un seul formulaire) : `min:<href>` = rôle minimum, `scoped:<href>` = la
 * restriction propre à la vue (seulement pour les vues de VIEW_SCOPES), `edit:<href>` = niveau pour modifier (vues de
 * VIEW_EDIT). Une vue remise à son défaut n'a plus de ligne.
 */
export async function saveViewAccess(fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const before = await getViewRules();
  const changes: Record<string, { from: ViewRule; to: ViewRule }> = {};
  const toDefault: string[] = [];
  const toSet: (ViewRule & { href: string })[] = [];
  for (const v of VIEWS) {
    const min = fd.get(`min:${v.href}`);
    if (!isRole(min)) continue;
    const def = defaultRule(v.href);
    const prev = before.get(v.href) ?? def;
    const edit = fd.get(`edit:${v.href}`);
    const rule: ViewRule = {
      minRole: min,
      scoped: v.href in VIEW_SCOPES && fd.get(`scoped:${v.href}`) === "1",
      editMinRole: v.href in VIEW_EDIT ? (isRole(edit) ? edit : prev.editMinRole) : null,
    };
    // Seul un founder ferme une vue aux founders ou rouvre une vue qui l'est.
    if (!admin.founder && (min === "founder" || prev.minRole === "founder")) continue;
    if (!admin.founder && (rule.editMinRole === "founder" || prev.editMinRole === "founder")) rule.editMinRole = prev.editMinRole;
    const same = (a: ViewRule, b: ViewRule) => a.minRole === b.minRole && a.scoped === b.scoped && a.editMinRole === b.editMinRole;
    if (!same(prev, rule)) changes[v.href] = { from: prev, to: rule };
    if (same(rule, def)) toDefault.push(v.href);
    else toSet.push({ href: v.href, ...rule });
  }
  if (Object.keys(changes).length === 0) return;
  await db.transaction(async (tx) => {
    if (toDefault.length) await tx.delete(schema.viewAccess).where(inArray(schema.viewAccess.href, toDefault));
    for (const r of toSet) {
      const values = { minRole: r.minRole, scoped: r.scoped, editMinRole: r.editMinRole, updatedBy: admin.id, updatedAt: new Date() };
      await tx.insert(schema.viewAccess).values({ href: r.href, ...values }).onConflictDoUpdate({ target: schema.viewAccess.href, set: values });
    }
  });
  await audit("view_access_changed", admin.email, { changes });
  revalidatePath("/", "layout");
}
