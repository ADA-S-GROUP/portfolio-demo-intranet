import { NAV } from "./nav";

/**
 * Accès aux vues (Administration › Accès aux vues). Une vue = un onglet d'une rubrique de `NAV` (hors Administration,
 * toujours réservée aux admins). Chaque vue a un rôle minimum, réglable par les admins (table `view_access`) ; sans
 * réglage, le défaut vient de `NAV` (`adminOnly` = admins seulement, sinon tout le monde, invités compris).
 * Les sous-pages d'une vue (KYC › Consignes, Commissions › Suivi…) suivent la règle de leur vue.
 */

/** Niveaux d'accès d'une vue. `founder` = échelon au-dessus d'admin (un founder est aussi admin). */
export type Role = "founder" | "admin" | "member" | "guest";

export const ROLE_RANK: Record<Role, number> = { guest: 0, member: 1, admin: 2, founder: 3 };

export const ROLE_LABELS: Record<Role, string> = { founder: "Founder", admin: "Admin", member: "Membre", guest: "Invité" };

/** Niveaux d'accès proposés, du plus ouvert au plus fermé. */
export const ACCESS_LEVELS: { value: Role; label: string }[] = [
  { value: "guest", label: "Tout le monde (invités compris)" },
  { value: "member", label: "Membres et admins" },
  { value: "admin", label: "Admins seulement" },
  { value: "founder", label: "Founders seulement" },
];

export const isRole = (v: unknown): v is Role => v === "founder" || v === "admin" || v === "member" || v === "guest";

/**
 * Restrictions propres à une vue : une logique développée pour cette vue seulement (elle n'a pas de sens ailleurs
 * sans travail). Cochée, elle s'applique aux non-admins. Ajouter une restriction = une entrée ici + sa logique dans
 * la vue (lue par `requireView(…).scoped`).
 */
export const VIEW_SCOPES: Record<string, { label: string; detail: string }> = {
  "/dashboards/commissions": {
    label: "Les non-admins ne voient que leurs propres commissions.",
    detail:
      "Calculateur et factures limités au prestataire rattaché à leur utilisateur Attio (même adresse email) ; pas d'onglet Coûts ni de saisie. Le garde-fou des souscriptions sans conseiller reste visible.",
  },
};

/**
 * Vues qui écrivent quelque part au-delà de la lecture : un second niveau, « qui peut modifier », réglable dans Accès
 * aux vues (colonne `edit_min_role` de `view_access`, vide = défaut ci-dessous). Il faut aussi voir la vue.
 */
export const VIEW_EDIT: Record<string, { label: string; defaultMinRole: Role }> = {
  "/ressources/documentation": {
    label: "Modifier, renommer, déplacer et créer des pages (écrit dans le dossier Drive).",
    defaultMinRole: "member",
  },
};

export type ViewRule = { minRole: Role; scoped: boolean; editMinRole: Role | null };

export type ViewDef = { href: string; label: string; section: string; defaultMinRole: Role };

/** Toutes les vues réglables, dans l'ordre de la barre du haut. */
export const VIEWS: ViewDef[] = NAV.filter((n) => n.href !== "/admin").flatMap((n) =>
  (n.children ?? []).map((c) => ({
    href: c.href,
    label: c.label,
    section: n.label,
    defaultMinRole: (c.adminOnly || n.adminOnly ? "admin" : "guest") as Role,
  })),
);

export const isView = (href: string) => VIEWS.some((v) => v.href === href);

export const defaultRule = (href: string): ViewRule => ({
  minRole: VIEWS.find((v) => v.href === href)?.defaultMinRole ?? "admin",
  scoped: false,
  editMinRole: VIEW_EDIT[href]?.defaultMinRole ?? null,
});

/** Niveau d'une personne : founder s'il l'est, sinon son rôle. */
export const levelOf = (u: { role: "admin" | "member" | "guest"; founder: boolean }): Role => (u.founder ? "founder" : u.role);

/** Le niveau atteint-il le minimum de la vue ? Un founder voit tout ; un admin tout sauf les vues « founders seulement ». */
export const roleAllows = (level: Role, rule: ViewRule) => ROLE_RANK[level] >= ROLE_RANK[rule.minRole];

/** Peut-il modifier la vue (`VIEW_EDIT`) ? Il faut la voir et atteindre le niveau de modification. */
export const editAllows = (level: Role, rule: ViewRule) =>
  roleAllows(level, rule) && rule.editMinRole !== null && ROLE_RANK[level] >= ROLE_RANK[rule.editMinRole];
