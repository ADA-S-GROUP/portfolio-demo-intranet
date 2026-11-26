/**
 * Référentiel du tableau de bord KYC (/dashboards/kyc). Reprise du classeur « BI - KYC » : KYC en attente de
 * validation jour par jour, % de KYC validés, traitement par cohorte.
 *
 * Un compte Hub (obj_accounts) = un KYC. Son état est lu sur son statut Attio actuel (`type_7`) :
 *  - COMPLETED = complété par l'investisseur, en attente de notre validation : c'est le travail à faire ;
 *  - VALIDATED / REFUSED = traité ;
 *  - IN_COMPLETION / TO_COMPLETE après une première complétion = renvoyé à l'investisseur (documents à reprendre) ;
 *  - jamais complété = pas encore de KYC (base « compte ouvert » seulement).
 * Rien n'est historisé : tout est recoupé à partir d'attributs datés du compte (première complétion, première
 * validation, et quand ils existent : premier refus, dernière complétion).
 */

export type KycState = "pending" | "validated" | "refused" | "returned" | "todo";

/** Ordre d'empilement des barres (de bas en haut) : l'attente en dernier, en haut, pour qu'elle saute aux yeux. */
export const KYC_STATES: { key: KycState; label: string; short: string; color: string; muted: boolean; help: string }[] = [
  { key: "validated", label: "Validés", short: "Validé", color: "#1d7a55", muted: true, help: "Statut VALIDATED aujourd'hui : traité, rien à faire." },
  { key: "refused", label: "Refusés", short: "Refusé", color: "#b42318", muted: true, help: "Statut REFUSED aujourd'hui : nous avons refusé le KYC et l'investisseur n'a pas encore repris son dossier. Action à faire : le relancer (cliquez sur « Refusés » pour voir combien sont vraiment à relancer)." },
  {
    key: "returned",
    label: "Renvoyés à l'investisseur",
    short: "Renvoyé",
    color: "#3f6fa8",
    muted: true,
    help: "Complété au moins une fois, puis revenu en complétion (IN_COMPLETION ou TO_COMPLETE) : un dossier qui a déjà fait un aller-retour (souvent après un refus ou une demande de pièces) et que l'investisseur est en train de reprendre. Rien à faire de notre côté tant qu'il ne l'a pas recomplété.",
  },
  { key: "todo", label: "Pas encore complétés", short: "À compléter", color: "#a3a3a3", muted: true, help: "Compte ouvert, KYC jamais complété." },
  { key: "pending", label: "En attente de validation", short: "En attente", color: "#2a9d8f", muted: false, help: "Statut COMPLETED aujourd'hui : complété (ou recomplété) par l'investisseur, ni validé ni refusé. Action à faire : le valider ou le refuser. Ici, parmi les KYC complétés de la période ; le grand chiffre du haut compte tous ceux en attente maintenant." },
];

export const KYC_STATE_KEYS = KYC_STATES.map((s) => s.key);
export const isKycState = (v: string): v is KycState => (KYC_STATE_KEYS as string[]).includes(v);
export const kycState = (k: KycState) => KYC_STATES.find((s) => s.key === k)!;

/** Objectif : entre 0 et 10 KYC en attente. Au-delà, on est en retard. */
export const PENDING_TARGET = 10;
/** Un KYC en attente depuis plus de ce nombre de jours est en retard (le classeur suivait 2+ et 3+ jours). */
export const LATE_DAYS = 3;
/** Fiche KYC d'un compte dans le back-office Hub (c'est là qu'on valide ou refuse), par son hub_id. */
export const HUB_ADMIN_URL = "https://app.demo.example/admin";
export const hubKycUrl = (hubId: number | string) => `${HUB_ADMIN_URL}/account/${hubId}/kyc`;

/** Base des cohortes : date de complétion du KYC (défaut) ou date d'ouverture du compte (classeur). */
export type KycBase = "kyc" | "compte";
export const KYC_BASES: { key: KycBase; label: string }[] = [
  { key: "kyc", label: "Date de complétion du KYC" },
  { key: "compte", label: "Date d'ouverture du compte" },
];

/** Vue Attio des comptes au KYC refusé (objet accounts), pour les relancer depuis Attio. */
export const ATTIO_REFUSED_VIEW_URL = "https://app.attio.com/demo/custom/accounts/view/00000000-0000-4000-8000-000000000001";

/**
 * Répartition des KYC refusés : faut-il vraiment relancer ? Un compte refusé tombe dans le premier segment qui
 * s'applique, dans cet ordre (une personne = son profil Hub, qui peut avoir plusieurs comptes) :
 *  1. elsewhere : la personne a un autre compte au KYC validé (elle investit avec celui-là) ;
 *  2. lost      : Lost Reason renseignée sur son profil Hub (pas intéressé, ne pas rappeler…) ;
 *  3. planned   : une prochaine interaction est prévue sur sa fiche People, aujourd'hui ou plus tard
 *                 (« rappelez-moi au 2e trimestre 2027 », rappel déjà planifié) ;
 *  4. chase     : le reste, à relancer.
 * Le nombre de refusés du bandeau n'est pas modifié : c'est une lecture du chiffre, pas un autre chiffre.
 */
export type RefusedSegment = "elsewhere" | "lost" | "planned" | "chase";
export const REFUSED_SEGMENTS: { key: RefusedSegment; label: string; short: string; color: string; help: string }[] = [
  { key: "chase", label: "À relancer", short: "À relancer", color: "#b42318", help: "Aucune des raisons suivantes : le dossier est à aller chercher." },
  { key: "planned", label: "Interaction prévue", short: "Rappel prévu", color: "#3f6fa8", help: "Prochaine interaction de la fiche People aujourd'hui ou plus tard : rappel déjà planifié (ex. « rappelez-moi en 2027 »)." },
  { key: "lost", label: "Lost", short: "Lost", color: "#7a7a7a", help: "Lost Reason renseignée sur le profil Hub : pas intéressé, ne veut pas être recontacté…" },
  { key: "elsewhere", label: "Déjà un compte validé", short: "Validé ailleurs", color: "#1d7a55", help: "La même personne (même profil Hub) a un autre compte au KYC validé : elle investit avec celui-là." },
];
export const refusedSegment = (k: RefusedSegment) => REFUSED_SEGMENTS.find((s) => s.key === k)!;
