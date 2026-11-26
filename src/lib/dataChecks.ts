/**
 * Contrôles de « Santé des données » : ce qui est vérifié, sa gravité et comment corriger. Les requêtes (une par
 * contrôle, découpée par valeur puis par fiche) sont dans `src/lib/queries/dataChecks.ts`. Ajouter un contrôle = une
 * entrée ici + sa requête de base (`BASES`) là-bas.
 */

import { HUB_ADMIN_URL } from "@/lib/kyc";

export type Severity = "critical" | "warning" | "info";

export const SEVERITIES: Record<Severity, { label: string; rank: number; className: string; help: string }> = {
  critical: { label: "Critique", rank: 0, className: "lv-chip lv-chip-bad", help: "fausse des montants ou des coûts" },
  warning: { label: "À corriger", rank: 1, className: "lv-chip dh-chip-warn", help: "fausse une attribution ou un indicateur" },
  info: { label: "À vérifier", rank: 2, className: "lv-chip", help: "oubli de saisie probable, à regarder au cas par cas" },
};

/** Type de fiche listée sous une valeur : lien Attio correspondant (rien = pas de fiche à ouvrir). */
export type RecordKind = "person" | "account" | "profile";
/** Fiche Hub correspondante : le contact (« customer », par l'id de l'utilisateur Hub du profil) ou le compte. */
export type HubKind = "customer" | "account";

export type DataCheck = {
  key: string;
  label: string;
  /** Ce qui est contrôlé, en une phrase. */
  control: string;
  /** Comment corriger. */
  action: string;
  severity: Severity;
  /** D'où vient la donnée contrôlée. */
  source: "Attio" | "Attio et Hub" | "Dépenses Ads";
  /** Nom de la valeur (deuxième niveau) ; null = pas de découpage, la liste des fiches vient directement. */
  valueLabel: string | null;
  /** Des fiches à lister sous chaque valeur (sinon la valeur est le dernier niveau). */
  records: boolean;
};

export const DATA_CHECKS: DataCheck[] = [
  {
    key: "comptes_sans_profil",
    label: "Comptes Hub reliés à aucun profil",
    control: "Compte d'investissement absent de « Hub accounts » de tout profil Hub.",
    action: "Dans Attio, ajouter le compte au profil Hub de son titulaire : ses souscriptions remontent alors à une personne.",
    severity: "critical",
    source: "Attio",
    valueLabel: "KYC",
    records: true,
  },
  {
    key: "depense_double_niveau",
    label: "Dépense déclarée deux fois",
    control: "Une campagne a des dépenses au niveau publicité et au niveau campagne le même jour.",
    action: "Agence : ne garder qu'un niveau dans l'export (la dépense est comptée deux fois).",
    severity: "critical",
    source: "Dépenses Ads",
    valueLabel: "Plateforme / campagne / jour",
    records: false,
  },
  {
    key: "depense_non_synchronisee",
    label: "Dépenses Ads non synchronisées",
    control: "Aucune dépense reçue d'une plateforme depuis plus de 2 jours.",
    action: "Vérifier le service ads-export (cron Railway) et les accès à la plateforme.",
    severity: "critical",
    source: "Dépenses Ads",
    valueLabel: "Plateforme",
    records: false,
  },
  {
    key: "advisor_segment",
    label: "Conseiller absent du segment Hub",
    control:
      "Fiche People avec un conseiller dont l'utilisateur Hub n'est pas dans le segment « Conseiller - <prénom> » de cet expert (segment vide ou segment d'un autre expert).",
    action:
      "Vérifier le conseiller dans Attio puis corriger le segment dans Hub (le workflow n8n « Attio > Hub | Conseiller » le pousse normalement).",
    severity: "warning",
    source: "Attio et Hub",
    valueLabel: "Écart",
    records: true,
  },
  {
    key: "profils_sans_people",
    label: "Profils Hub qu'aucune fiche People ne pointe",
    control:
      "Profil Hub qui n'est dans « Profile Hub » d'aucune fiche People Investor active (profils de l'équipe, persona admin, et utilisateurs supprimés de Hub exclus), classé par cause.",
    action:
      "Fiche fusionnée : relier le profil à la fiche restante, ou supprimer l'utilisateur en double dans Hub s'il ne s'est jamais connecté. Fiche non Investor : corriger le type si c'est un investisseur. Doublon : garder un seul profil. Sans hub_id : profil créé dans Attio, à archiver s'il ne sert à rien.",
    severity: "warning",
    source: "Attio et Hub",
    valueLabel: "Cause",
    records: true,
  },
  {
    key: "hub_sans_profil",
    label: "Fiches « is in Hub » sans profil Hub",
    control: "La synchro dit que la personne est dans Hub, mais sa fiche n'est reliée à aucun profil Hub.",
    action: "Relier la fiche à son profil Hub dans Attio : ses comptes et KYC sont invisibles tant qu'elle ne l'est pas.",
    severity: "warning",
    source: "Attio",
    valueLabel: null,
    records: true,
  },
  {
    key: "utm_source_alias",
    label: "utm_source écrite autrement",
    control: "utm_source connue de la nomenclature mais écrite autrement (majuscules, alias).",
    action: "Corriger la valeur dans Attio pour qu'elle suive la nomenclature.",
    severity: "warning",
    source: "Attio",
    valueLabel: "utm_source saisie",
    records: true,
  },
  {
    key: "linkedin_sans_medium",
    label: "Leads LinkedIn sans utm_medium",
    control: "utm_source = linkedin et utm_medium vide.",
    action: "Renseigner utm_medium (paid ou organic) pour distinguer payant et organique.",
    severity: "warning",
    source: "Attio",
    valueLabel: null,
    records: true,
  },
  {
    key: "campagne_sans_depense",
    label: "Campagne sans dépense correspondante",
    control: "utm_campaign d'un lead payant qui ne correspond à aucune dépense (ni par ID, ni par nom).",
    action: "Vérifier utm_campaign dans Attio ou l'export de l'agence.",
    severity: "warning",
    source: "Attio",
    valueLabel: "Plateforme / campagne",
    records: true,
  },
  {
    key: "advisor_sans_segment",
    label: "Conseiller sans segment dans Hub",
    control: "Fiche People dans Hub dont le conseiller n'a pas de segment « Conseiller - <prénom> » dans Hub.",
    action: "Créer le segment de cet expert dans Hub, ou corriger le conseiller de la fiche s'il n'est pas le bon.",
    severity: "info",
    source: "Attio et Hub",
    valueLabel: "Conseiller",
    records: true,
  },
  {
    key: "segment_sans_advisor",
    label: "Segment expert Hub sans conseiller dans Attio",
    control: "Utilisateur Hub dans un segment « Conseiller - … » dont la fiche People n'a pas de conseiller (ou qui n'a pas de fiche).",
    action: "Renseigner le conseiller dans Attio, ou retirer l'utilisateur du segment dans Hub.",
    severity: "info",
    source: "Attio et Hub",
    valueLabel: "Segment Hub",
    records: true,
  },
  {
    key: "supprimes_de_hub",
    label: "Supprimés ou désactivés dans Hub, encore actifs dans Attio",
    control:
      "Compte ou utilisateur Hub qui n'est plus dans la liste complète relue dans Hub toutes les heures par l'ETL (supprimé), ou utilisateur dont l'accès Hub a été désactivé sans compte validé (mêmes règles que le workflow n8n 43, qui coche is_deleted dans Attio). Écartés des autres contrôles : ce ne sont pas de vrais problèmes.",
    action: "Rien à faire : le workflow n8n 43 coche is_deleted sur ces fiches dans Attio à chaque passage de l'orchestrateur.",
    severity: "info",
    source: "Attio et Hub",
    valueLabel: "Objet",
    records: true,
  },
  {
    key: "utm_source_inconnue",
    label: "utm_source hors nomenclature",
    control: "utm_source absente de la liste de référence (ref_utm_source).",
    action: "Corriger la valeur dans Attio, ou l'ajouter à la référence si c'est un nouveau canal.",
    severity: "info",
    source: "Attio",
    valueLabel: "utm_source saisie",
    records: true,
  },
  {
    key: "campagne_par_nom",
    label: "Campagne rapprochée par son nom",
    control: "utm_campaign d'un lead payant rapprochée d'une dépense par le nom de la campagne, pas par son ID.",
    action: "Passer utm_campaign au paramètre dynamique d'ID dans le gestionnaire de pubs.",
    severity: "info",
    source: "Attio",
    valueLabel: "Plateforme / campagne",
    records: true,
  },
  {
    key: "new_lead_avec_compte",
    label: "« New lead » avec un compte Hub",
    control: "Cycle de vie Attio encore à New lead alors que la personne a un compte Hub.",
    action: "Avancer le cycle de vie dans Attio.",
    severity: "info",
    source: "Attio",
    valueLabel: null,
    records: true,
  },
  {
    key: "r1_manquant",
    label: "Étape ≥ Hub sans date de R1",
    control: "Cycle de vie au moins à Hub sans date de R1 : R1 non fait ou non saisi.",
    action: "Saisir la date de R1 dans Attio si le rendez-vous a eu lieu.",
    severity: "info",
    source: "Attio",
    valueLabel: "Cycle de vie",
    records: true,
  },
  {
    key: "kyc_lifecycle_sans_kyc",
    label: "Cycle de vie KYC sans KYC complété",
    control: "Cycle de vie au moins à KYC complété sans compte KYC complété non refusé : non compté comme KYC.",
    action: "Vérifier le compte dans Hub et corriger le cycle de vie si besoin.",
    severity: "info",
    source: "Attio",
    valueLabel: "Cycle de vie",
    records: true,
  },
  {
    key: "profil_partage",
    label: "Profils Hub pointés par plusieurs fiches People",
    control: "Un même profil Hub relié à plusieurs fiches People actives.",
    action: "Doublon probable : fusionner les fiches dans Attio (les montants vont à une seule fiche, Investor puis la plus ancienne).",
    severity: "info",
    source: "Attio",
    valueLabel: "Profil Hub",
    records: true,
  },
];

export const dataCheck = (key: string): DataCheck | undefined => DATA_CHECKS.find((c) => c.key === key);

/** Fiches chargées à chaque clic sous une valeur. */
export const RECORDS_PAGE = 10;
/** Valeurs affichées à chaque clic dans un contrôle. */
export const VALUES_PAGE = 10;

const ATTIO = "https://app.attio.com/demo";

/** Lien vers le back-office Hub : contact (customer) ou compte. */
export function hubRecordUrl(kind: HubKind, id: string): string {
  return kind === "customer" ? `${HUB_ADMIN_URL}/customer/${id}` : `${HUB_ADMIN_URL}/account/${id}/kyc`;
}

/** Lien vers la fiche Attio (People, compte Hub, profil Hub ou souscription). Objets custom : `/custom/<objet>/record/<id>`. */
export function attioRecordUrl(kind: RecordKind | "investment", id: string): string {
  if (kind === "person") return `${ATTIO}/person/${id}`;
  if (kind === "account") return `${ATTIO}/custom/accounts/record/${id}`;
  if (kind === "investment") return `${ATTIO}/custom/investment/record/${id}`;
  return `${ATTIO}/custom/profiles_hub/record/${id}`;
}
