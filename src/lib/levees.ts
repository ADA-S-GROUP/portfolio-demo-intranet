/**
 * Référentiel des levées : jalons d'une opération, phases entre deux jalons, tâches standard et tableaux
 * de suivi manuels. Partagé par le tableau de bord « Levées » et la rubrique Opérations (serveur et client).
 */

/** Vues Attio (objet investment) des cartes « À traiter » : le filtre Opération se change à la main en arrivant. */
export const ATTIO_VIEWS = {
  nonEmis: "https://app.attio.com/demo/custom/investment/view/00000000-0000-4000-8000-000000000001",
  emisNonRecu: "https://app.attio.com/demo/custom/investment/view/00000000-0000-4000-8000-000000000002",
  kyc: "https://app.attio.com/demo/custom/investment/view/00000000-0000-4000-8000-000000000003",
  horsAgrement: "https://app.attio.com/demo/custom/investment/view/00000000-0000-4000-8000-000000000004",
} as const;

/** Placement privé : au-delà, l'offre devient publique. */
export const DEFAULT_INVESTOR_LIMIT = 149;

/** Délai visé entre la signature et l'émission du paiement ; au-delà, la souscription est marquée « retardataire ». */
export const PAYMENT_DELAY_DAYS = 3;

/** Libellé d'un statut Hub d'opération (obj_operations.hub_status). */
export function operationStatusLabel(status: string | null): string {
  switch (status) {
    case "SUBSCRIPTION_OPEN": return "Souscriptions ouvertes";
    case "PRE_SUBSCRIPTION_OPENED": return "Pré-souscriptions ouvertes";
    case "BEFORE_LAUNCH": return "Avant lancement";
    case "SUBSCRIPTION_ENDED": return "Terminées";
    default: return "Autres";
  }
}

/** Statut Hub d'une opération, au singulier (pastilles). */
export function operationStatus(status: string | null): string {
  switch (status) {
    case "SUBSCRIPTION_OPEN": return "Souscriptions ouvertes";
    case "PRE_SUBSCRIPTION_OPENED": return "Pré-souscriptions ouvertes";
    case "BEFORE_LAUNCH": return "Avant lancement";
    case "SUBSCRIPTION_ENDED": return "Terminée";
    default: return status ?? "Statut inconnu";
  }
}

export type OperationKind = "privee" | "publique";
export const OPERATION_KINDS: { value: OperationKind; label: string }[] = [
  { value: "privee", label: "Privée" },
  { value: "publique", label: "Publique" },
];

/**
 * Jalons d'une opération, dans l'ordre. `key` = colonne de la date prévue dans operation_plans, `done` = colonne
 * de la date réalisée saisie ; `observed` = comment la date réalisée se déduit des souscriptions quand elle n'est
 * pas saisie (absent : saisie seulement).
 */
export const MILESTONES = [
  { key: "presubOpenAt", done: "presubOpenDoneAt", label: "Ouverture des pré-souscriptions", short: "Pré-souscriptions", observed: "première pré-souscription" },
  { key: "subOpenAt", done: "subOpenDoneAt", label: "Ouverture des souscriptions", short: "Souscriptions", observed: "première signature" },
  { key: "allocSignedAt", done: "allocSignedDoneAt", label: "Allocation atteinte en signature", short: "Allocation signée", observed: "montants signés ≥ cible" },
  { key: "allocPaidAt", done: "allocPaidDoneAt", label: "Allocation atteinte en paiement", short: "Allocation payée", observed: "montants payés ≥ cible" },
  { key: "capitalIncreaseAt", done: "capitalIncreaseDoneAt", label: "Augmentation de capital", short: "AK" },
  { key: "validationAt", done: "validationDoneAt", label: "Validation des souscriptions", short: "Validation", observed: "dernière validation, opération terminée" },
  { key: "certificatesAt", done: "certificatesDoneAt", label: "Génération des attestations de propriété", short: "Attestations" },
] as const;

export type MilestoneKey = (typeof MILESTONES)[number]["key"];
export type MilestoneDoneKey = (typeof MILESTONES)[number]["done"];

/**
 * Phases : la phase i se termine au jalon i (la phase 0 prépare l'ouverture des pré-souscriptions).
 * Couleurs : dégradé en cloche, le plus intense sur les souscriptions (la phase qui compte),
 * clair aux deux bouts, avec une teinte sable au début et ardoise à la fin.
 */
export const PHASES = [
  { label: "Préparation", color: "#e2efed" },
  { label: "Pré-souscriptions", color: "#9fd8cf" },
  { label: "Souscriptions", color: "#1f7a70" },
  { label: "Relance des paiements", color: "#5fb8ac" },
  { label: "Augmentation de capital", color: "#a3afb8" },
  { label: "Validation", color: "#c0c8ce" },
  { label: "Attestations", color: "#dbe0e3" },
] as const;

/** À qui s'adresse une tâche : toutes les offres, les offres privées seulement ou les offres publiques seulement. */
export type TaskAudience = "both" | OperationKind;
export const TASK_AUDIENCES: { value: TaskAudience; label: string }[] = [
  { value: "both", label: "Privées et publiques" },
  { value: "privee", label: "Offres privées" },
  { value: "publique", label: "Offres publiques" },
];
export const isTaskAudience = (v: string): v is TaskAudience => TASK_AUDIENCES.some((a) => a.value === v);

/**
 * Une tâche du standard d'une levée (table operation_tasks, éditable dans Administration → Tâches des opérations).
 * `id` : identifiant stable (coches enregistrées dans operation_task_checks) — ne jamais le changer.
 * `phase` : index dans PHASES (la tâche est à boucler avant le jalon de même index).
 */
export type Task = { id: string; phase: number; action: string; who: string[]; tool: string[]; audience: TaskAudience };

/** La tâche vaut-elle pour ce type d'opération ? */
export const appliesTo = (t: Pick<Task, "audience">, kind: OperationKind) => t.audience === "both" || t.audience === kind;

/** Personnes d'un champ « responsable » (l'option « Camille/Léa » compte pour Camille et pour Léa). */
export const peopleOf = (who: string[]) => [...new Set(who.flatMap((w) => w.split("/").map((p) => p.trim()).filter(Boolean)))];


/* ───────────────────────── Tableaux de suivi manuels ───────────────────────── */

export type EntryKind = "erreur" | "partiel";
export type EntryField = "account" | "expectedAmount" | "receivedAmount" | "refundAmount" | "flag" | "note";

export type EntryKindDef = {
  title: string;
  text: string;
  /** Colonnes affichées, dans l'ordre, avec leur libellé. */
  columns: { field: EntryField; label: string }[];
};

export const ENTRY_KINDS: Record<EntryKind, EntryKindDef> = {
  erreur: {
    title: "Erreurs de paiement.",
    text: "Relevées au rapprochement bancaire (trop versé, mauvais montant…), à régulariser en fin de levée.",
    columns: [
      { field: "account", label: "Compte" },
      { field: "expectedAmount", label: "Montant attendu" },
      { field: "receivedAmount", label: "Montant versé" },
      { field: "refundAmount", label: "Remboursement" },
      { field: "flag", label: "Fait" },
      { field: "note", label: "Note" },
    ],
  },
  partiel: {
    title: "Paiements partiels.",
    text: "Souscriptions dont le virement reçu est inférieur au montant attendu.",
    columns: [
      { field: "account", label: "Compte" },
      { field: "expectedAmount", label: "Montant attendu" },
      { field: "receivedAmount", label: "Montant reçu" },
      { field: "note", label: "Note" },
    ],
  },
};

export const isEntryKind = (v: string): v is EntryKind => v in ENTRY_KINDS;

/** Lit un montant saisi à la française : « 25 000 », « 25 000,50 € », « 25000.5 ». Vide → null. */
export function parseAmount(raw: string): number | null | "invalid" {
  const s = raw.replace(/[\s  €]/g, "").replace(",", ".");
  if (s === "") return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return "invalid";
  const n = Number(s);
  return Math.abs(n) < 1e12 ? n : "invalid";
}
