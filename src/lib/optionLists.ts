/**
 * Listes déroulantes modifiables par les admins (table `list_options`), partagées serveur / client.
 * Ajouter une liste = une entrée ici + son décompte d'usage, son renommage et son retrait dans
 * src/app/(app)/admin/listes/actions.ts et src/lib/queries/options.ts.
 */
export const OPTION_LISTS = {
  link_type: {
    label: "Types de document",
    where: "Ressources › Liens",
    unit: ["lien", "liens"],
    /** Retirer une option utilisée est refusé : un lien a toujours un type. */
    removeInUse: "block",
  },
  task_who: {
    label: "Responsables des tâches",
    where: "Opérations › standard des tâches",
    unit: ["tâche", "tâches"],
    /** Retirer une option utilisée la retire aussi des tâches. */
    removeInUse: "detach",
  },
  task_tool: {
    label: "Outils des tâches",
    where: "Opérations › standard des tâches",
    unit: ["tâche", "tâches"],
    removeInUse: "detach",
  },
  media_speaker: {
    label: "Intervenants des médias",
    where: "Ressources › Médias",
    unit: ["intervention", "interventions"],
    /** Retirer un intervenant le retire aussi des interventions (qui restent). */
    removeInUse: "detach",
  },
  approved_country: {
    label: "Pays agréés",
    where: "Ressources › Pays agréés",
    /** La liste est le contenu même de la page : rien ne l'utilise ailleurs. */
    unit: null,
    removeInUse: "detach",
  },
  doc_type: {
    label: "Types de page",
    where: "Ressources › Documentation",
    /** Les valeurs sont dans les fichiers du Drive : pas de décompte, renommer ne réécrit pas les pages. */
    unit: null,
    removeInUse: "detach",
  },
  doc_status: { label: "Statuts des pages", where: "Ressources › Documentation", unit: null, removeInUse: "detach" },
  doc_priority: { label: "Priorités des pages", where: "Ressources › Documentation", unit: null, removeInUse: "detach" },
  doc_video: { label: "États de la vidéo", where: "Ressources › Documentation", unit: null, removeInUse: "detach" },
} as const;

export type OptionListKey = keyof typeof OPTION_LISTS;
export const OPTION_LIST_KEYS = Object.keys(OPTION_LISTS) as OptionListKey[];
export const isOptionListKey = (v: string): v is OptionListKey => Object.hasOwn(OPTION_LISTS, v);

/** Une option et le nombre d'éléments qui l'utilisent. */
export type OptionItem = { label: string; uses: number };
export type OptionLists = Record<OptionListKey, OptionItem[]>;

export const OPTION_MAX_LENGTH = 40;

/** Liste dont les options sont utilisées ailleurs (le nombre d'utilisations s'affiche dans l'éditeur). */
export const hasUses = (list: OptionListKey) => OPTION_LISTS[list].unit !== null;

export const usesLabel = (list: OptionListKey, n: number) => {
  const unit = OPTION_LISTS[list].unit;
  if (!unit) return "";
  const [one, many] = unit;
  return `${n} ${n > 1 ? many : one}`;
};
