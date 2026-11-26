import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { getCurrentUser, requireUser, type CurrentUser } from "./session";
import { VIEW_EDIT, VIEW_SCOPES, defaultRule, editAllows, isView, levelOf, roleAllows, type ViewRule } from "@/lib/views";

/** Règles des vues : réglages de la table `view_access` sur les défauts du code. Lu une fois par requête. */
export const getViewRules = cache(async (): Promise<Map<string, ViewRule>> => {
  const rows = await db.select().from(schema.viewAccess);
  return new Map(
    rows
      .filter((r) => isView(r.href))
      .map((r) => [r.href, { minRole: r.minRole, scoped: r.scoped, editMinRole: r.href in VIEW_EDIT ? (r.editMinRole ?? defaultRule(r.href).editMinRole) : null }]),
  );
});

const ruleOf = (rules: Map<string, ViewRule>, href: string): ViewRule => {
  if (!isView(href)) throw new Error(`Vue inconnue : ${href} (absente de NAV, src/lib/nav.ts)`);
  return rules.get(href) ?? defaultRule(href);
};

/** `canSee(href)` pour l'utilisateur : barre du haut, accueil, onglets. */
export async function viewFilter(user: CurrentUser): Promise<(href: string) => boolean> {
  const rules = await getViewRules();
  return (href) => !isView(href) || roleAllows(levelOf(user), ruleOf(rules, href));
}

/** Pour une route API : l'utilisateur voit-il la vue ? */
export async function canSeeView(user: CurrentUser, href: string): Promise<boolean> {
  return roleAllows(levelOf(user), ruleOf(await getViewRules(), href));
}

/**
 * À appeler en tête de chaque page et Server Action d'une vue (à la place de `requireUser`) : session valide et rôle
 * suffisant, sinon retour à l'accueil. `scoped` = la restriction propre à la vue (`VIEW_SCOPES`) s'applique à cet
 * utilisateur (cochée, et il n'est pas admin).
 */
export async function requireView(href: string): Promise<{ user: CurrentUser; scoped: boolean }> {
  const user = await requireUser();
  const rule = ruleOf(await getViewRules(), href);
  if (!roleAllows(levelOf(user), rule)) redirect("/");
  return { user, scoped: rule.scoped && href in VIEW_SCOPES && user.role !== "admin" };
}

/** Variante sans redirection (composants partagés : crayon du journal, pastille du ticketing). */
export async function currentCanSee(href: string): Promise<boolean> {
  const user = await getCurrentUser();
  return !!user && (await canSeeView(user, href));
}

/** Peut-il modifier cette vue (`VIEW_EDIT`) ? Boutons d'édition et Server Actions qui écrivent. */
export async function canEditView(user: CurrentUser, href: string): Promise<boolean> {
  return editAllows(levelOf(user), ruleOf(await getViewRules(), href));
}

/** À appeler en tête de chaque page ou Server Action qui modifie une vue de `VIEW_EDIT`. */
export async function requireViewEdit(href: string): Promise<CurrentUser> {
  const { user } = await requireView(href);
  if (!(await canEditView(user, href))) throw new Error("Modification réservée : votre rôle ne permet pas de modifier cette vue.");
  return user;
}
