/**
 * Arborescence de l'intranet.
 * Level 0 = l'accueil (vue d'ensemble, une tuile par rubrique).
 * Level 1 = une rubrique ; ses `children` sont les vues de détail.
 * Ajouter une rubrique = une entrée ici + un dossier dans src/app/(app)/.
 */
export type NavItem = {
  href: string;
  label: string;
  description: string;
  status: "live" | "soon";
  adminOnly?: boolean;
  /** Vues de la rubrique, dans l'ordre de ses onglets : aussi le menu déroulant au survol de la barre du haut. */
  children?: { href: string; label: string; adminOnly?: boolean }[];
};

export const NAV: NavItem[] = [
  {
    href: "/dashboards",
    label: "Tableaux de bord",
    description: "Collecte, membres, funnel d'acquisition, suivi des levées, traitement des KYC, listes d'appel. Puis marketing, RH.",
    status: "live",
    children: [
      { href: "/dashboards", label: "Vue globale" },
      { href: "/dashboards/cohortes", label: "Vue cohortes" },
      { href: "/dashboards/acquisition", label: "Acquisition" },
      { href: "/dashboards/payant", label: "Acquisition payante" },
      { href: "/dashboards/erreurs", label: "Stack & erreurs" },
      { href: "/dashboards/levees", label: "Levées" },
      { href: "/dashboards/sales", label: "Sales" },
      { href: "/dashboards/kyc", label: "KYC" },
      { href: "/dashboards/calls", label: "Calls" },
      { href: "/dashboards/donnees", label: "Santé des données" },
      { href: "/dashboards/commissions", label: "Commissions", adminOnly: true },
    ],
  },
  {
    href: "/operations",
    label: "Opérations",
    description: "Collectes : Gantt des levées, jalons et qui fait quoi à chaque étape. Ticketing : les questions à l'équipe, priorisées.",
    status: "live",
    children: [
      { href: "/operations", label: "Collectes" },
      { href: "/operations/ticketing", label: "Ticketing" },
      { href: "/operations/journal", label: "Journal des actions" },
    ],
  },
  {
    href: "/ressources",
    label: "Ressources",
    description: "Ce à quoi on se réfère ponctuellement : ressources de vente des opérations, documentation des process, liens des documents, passages dans les médias, pays agréés.",
    status: "live",
    children: [
      { href: "/ressources/vente", label: "Ressources de vente" },
      { href: "/ressources/documentation", label: "Documentation" },
      { href: "/ressources/liens", label: "Liens" },
      { href: "/ressources/medias", label: "Médias" },
      { href: "/ressources/pays", label: "Pays agréés" },
    ],
  },
  {
    href: "/admin",
    label: "Administration",
    description: "Utilisateurs et rôles, invités extérieurs, accès aux vues, options des listes déroulantes, standard des tâches des opérations.",
    status: "live",
    adminOnly: true,
    children: [
      { href: "/admin/utilisateurs", label: "Utilisateurs" },
      { href: "/admin/invites", label: "Invités" },
      { href: "/admin/acces", label: "Accès aux vues" },
      { href: "/admin/listes", label: "Listes d'options" },
      { href: "/admin/taches", label: "Tâches des opérations" },
    ],
  },
];

/**
 * Rubriques et vues visibles : `canSee` = règle d'accès des vues (`src/lib/views.ts`, réglée dans Administration ›
 * Accès aux vues). Une rubrique sans vue visible disparaît ; son lien mène à sa première vue visible.
 */
export function navFor(role: string, canSee: (href: string) => boolean) {
  return NAV.flatMap((n) => {
    if (n.adminOnly && role !== "admin") return [];
    const children = n.href === "/admin" ? n.children : n.children?.filter((c) => canSee(c.href));
    if (n.children && !children?.length) return [];
    const href = !children || children.some((c) => c.href === n.href) ? n.href : children[0].href;
    return [{ ...n, href, key: n.href, children }];
  });
}
