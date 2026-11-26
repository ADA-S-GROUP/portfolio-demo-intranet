/**
 * Stack d'outils de Société Exemple et journal des erreurs des workflows (table `error_logs`, alimentée par les
 * workflows eux-mêmes, hors init-database ; l'app la lit, n'y écrit jamais). Pur, partagé serveur / client.
 *
 * `system` d'une ligne d'erreur = identifiant snake_case de l'outil ou du flux (« attio », « hub_attio », « etl »).
 * Un outil est concerné par un système dès qu'un des mots du système est dans ses `tokens` : « hub_attio »
 * compte pour Hub et pour Attio. Un système qu'aucun outil ne reconnaît s'affiche tel quel (carte « autre »).
 */

export type Tool = {
  key: string;
  name: string;
  role: string;
  /** Mots du `system` qui désignent cet outil. */
  tokens: string[];
  /** Ouvrir l'outil (l'environnement de la société quand on le connaît). */
  url: string | null;
};

export const STACK: Tool[] = [
  { key: "attio", name: "Attio", role: "CRM", tokens: ["attio"], url: "https://app.attio.com/demo" },
  { key: "n8n", name: "n8n", role: "Workflows", tokens: ["n8n"], url: null },
  { key: "postgres", name: "PostgreSQL", role: "Base & ETL", tokens: ["postgres", "sql", "etl", "db"], url: null },
  { key: "hub", name: "Hub", role: "Souscriptions", tokens: ["hub"], url: null },
  { key: "sonic", name: "Sonik", role: "Appels", tokens: ["sonic", "sonik"], url: null },
  { key: "brevo", name: "Brevo", role: "Emails", tokens: ["brevo"], url: "https://app.brevo.com" },
  { key: "zoho", name: "Zoho", role: "Zoho", tokens: ["zoho"], url: null },
  { key: "docsend", name: "DocSend", role: "Documents", tokens: ["docsend"], url: "https://app.docsend.com" },
  { key: "webflow", name: "Webflow", role: "Site", tokens: ["webflow"], url: "https://webflow.com/dashboard" },
  { key: "ads", name: "Régies pub", role: "Meta, Google, LinkedIn", tokens: ["ads", "meta", "google", "linkedin"], url: null },
];

/**
 * Environnement n8n (ex. https://demo.app.n8n.cloud), sans barre finale. Tant qu'il est vide, pas de lien vers
 * l'exécution. Le lien a besoin de l'id du workflow : `details.workflow_id` (n8n : `{{ $workflow.id }}`).
 */
export const N8N_BASE_URL: string | null = null;

export const LEVELS = ["critical", "error", "warning", "info"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = { critical: "Critique", error: "Erreur", warning: "Alerte", info: "Info" };
export const LEVEL_HELP: Record<Level, string> = {
  critical: "Le traitement entier a planté ou s'est arrêté.",
  error: "Un élément n'a pas pu être traité (rejet API, écriture refusée).",
  warning: "Un élément est passé, mais avec une donnée manquante ou corrigée.",
  info: "Événement notable, pas une erreur.",
};
export const isLevel = (v: string): v is Level => (LEVELS as readonly string[]).includes(v);

const words = (system: string) => system.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Outils concernés par un système (aucun = système inconnu de la stack). */
export const toolsOf = (system: string): Tool[] => {
  const w = words(system);
  return STACK.filter((t) => t.tokens.some((k) => w.includes(k)));
};

/** Systèmes (parmi `systems`) qui concernent un outil. */
export const systemsOf = (toolKey: string, systems: string[]) =>
  systems.filter((s) => toolsOf(s).some((t) => t.key === toolKey));

/** « hub_attio » → « Hub → Attio » quand les mots sont des outils connus, sinon le système tel quel. */
export function systemLabel(system: string): string {
  const w = words(system);
  const names = w.map((x) => STACK.find((t) => t.tokens.includes(x))?.name);
  return names.every(Boolean) && names.length > 1 ? names.join(" → ") : system;
}

/** Lien vers l'objet concerné, quand son type le permet (fiches Attio). */
export function entityUrl(entityType: string | null, entityId: string | null): string | null {
  if (!entityType || !entityId || entityId.includes(",")) return null;
  const id = entityId.trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const t = entityType.toLowerCase();
  if (t === "attio_person" || t === "person") return `https://app.attio.com/demo/person/${id}/overview`;
  if (t === "attio_company" || t === "company") return `https://app.attio.com/demo/company/${id}/overview`;
  const custom = /^attio_(.+)$/.exec(t);
  if (custom) return `https://app.attio.com/demo/custom/${custom[1]}/record/${id}`;
  return null;
}

/** Lien vers l'exécution n8n (base connue + id du workflow dans `details` + execution_id). */
export function executionUrl(executionId: string | null, details: Record<string, unknown> | null): string | null {
  if (!N8N_BASE_URL || !executionId) return null;
  const wf = details?.workflow_id ?? details?.workflowId;
  if (typeof wf !== "string" || !/^[A-Za-z0-9_-]+$/.test(wf)) return null;
  return `${N8N_BASE_URL}/workflow/${wf}/executions/${encodeURIComponent(executionId)}`;
}

/**
 * Motifs de résolution d'un problème (Stack & erreurs › À traiter). `outOfHands` = rien à corriger chez nous : le
 * problème sort de la liste sans être une correction. Une correction de fond (qui évite que l'erreur revienne) se note
 * en plus dans le journal des actions (« Noter une action »), qui en mesure l'effet.
 */
export const RESOLUTION_REASONS = [
  { key: "fixed_rerun", label: "Corrigé et relancé", help: "La donnée a été corrigée puis le workflow relancé.", outOfHands: false },
  { key: "fixed_source", label: "Corrigé à la source", help: "Donnée corrigée dans l'outil d'origine (Hub, Attio…) : la prochaine synchro passera.", outOfHands: false },
  { key: "user_input", label: "Erreur de saisie du membre", help: "Mauvaise saisie dans un formulaire (téléphone, email…), corrigée ou signalée.", outOfHands: false },
  { key: "workflow_fix", label: "Workflow corrigé", help: "Le workflow lui-même a été corrigé.", outOfHands: false },
  { key: "third_party", label: "Service tiers en panne", help: "API ou service distant indisponible (Attio, Hub, Cloudflare…) : rien à faire de notre côté.", outOfHands: true },
  { key: "false_positive", label: "Faux positif", help: "L'erreur n'en est pas une, ou elle est attendue.", outOfHands: true },
  { key: "other", label: "Autre", help: "Précisez dans la note.", outOfHands: false },
] as const;
export type ResolutionReason = (typeof RESOLUTION_REASONS)[number]["key"];
export const isResolutionReason = (v: unknown): v is ResolutionReason => RESOLUTION_REASONS.some((r) => r.key === v);
export const reasonLabel = (key: string) => RESOLUTION_REASONS.find((r) => r.key === key)?.label ?? key;

/** Repères affichés sur le graphique des erreurs : changements qui modifient la lecture des volumes. */
export const ERROR_MARKERS: { date: string; label: string }[] = [
  {
    date: "2026-11-11",
    label: "Synchro Hub → Attio par changements : une erreur non corrigée n'est plus rejouée chaque heure, seulement au passage complet du dimanche",
  },
];
