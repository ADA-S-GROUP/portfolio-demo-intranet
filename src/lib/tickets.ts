import { fold } from "@/lib/format";

/**
 * Ticketing (Opérations › Ticketing) : référentiel partagé serveur / client. Reprend la base Notion « Tickets » :
 * une question par ticket, une priorité portée par celui qui pose, « Pour qui » fait tomber la question dans la bonne
 * pile, pas de statut (réponse vide = en attente, remplie = traitée), « Publiable en externe » côté répondant.
 */

/** Types de ticket. Seule la question existe aujourd'hui ; la tâche ajoutera une échéance et le lien du canal Slack. */
export const TICKET_KINDS = {
  question: { label: "Question" },
  task: { label: "Tâche" },
} as const;
export type TicketKind = keyof typeof TICKET_KINDS;

/** Échelle de priorité : sur la conséquence, pas sur le ressenti. */
export const PRIORITIES = [
  { value: 1, short: "P1", label: "Bloquant", help: "Un client attend, je ne peux pas avancer aujourd'hui sans la réponse." },
  { value: 2, short: "P2", label: "Important", help: "Ça impacte une opération en cours, réponse sous 48 h." },
  { value: 3, short: "P3", label: "Quand vous pouvez", help: "Montée en compétence, pas de deadline." },
] as const;
export type Priority = (typeof PRIORITIES)[number]["value"];
export const isPriority = (v: number): v is Priority => PRIORITIES.some((p) => p.value === v);
export const priorityOf = (v: number) => PRIORITIES.find((p) => p.value === v) ?? PRIORITIES[1];

/** Vues du ticketing : la pile de chacun, ses questions, celles de toute l'équipe. */
export const VIEWS = {
  pour_moi: "À traiter pour moi",
  mes: "Mes questions",
  toutes: "Toutes les questions",
} as const;
export type TicketView = keyof typeof VIEWS;
export const isView = (v: string): v is TicketView => Object.hasOwn(VIEWS, v);

export const QUESTION_MAX = 4000;
export const ANSWER_MAX = 8000;

/** Pièces jointes : stockées en base, d'où des plafonds bas (next.config : serverActions.bodySizeLimit). */
export const FILES = { maxCount: 5, maxBytes: 10 * 1024 * 1024, maxTotal: 20 * 1024 * 1024 } as const;
/** Types affichés dans le navigateur ; tout le reste est téléchargé (jamais de HTML ni de SVG ouvert sur place). */
export const INLINE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"];

/** Une personne de l'équipe : son adresse (identifiant) et le nom affiché. */
export type Person = { email: string; name: string };

const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w);

/** Nom affiché : celui saisi dans Administration › Utilisateurs, sinon le prénom tiré de l'adresse (camille.durand@ → Camille). */
export function displayName(email: string, name?: string | null): string {
  if (name?.trim()) return name.trim();
  const local = email.split("@")[0] ?? email;
  const parts = local.split(/[._+-]+/).filter(Boolean);
  if (parts.length === 0) return email;
  return parts[0].length > 1 ? cap(parts[0]) : parts.map(cap).join(" ");
}

/** Taille lisible d'un fichier. */
export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

/** Ticket tel qu'affiché (dates en ISO). `readAt` = ma dernière lecture. */
export type TicketItem = {
  id: string;
  kind: TicketKind;
  question: string;
  priority: Priority;
  operationId: string | null;
  operationName: string | null;
  assignees: string[];
  askedBy: string;
  answer: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
  publicAnswer: boolean;
  createdAt: string;
  activityAt: string;
  readAt: string | null;
  attachments: AttachmentItem[];
};
export type AttachmentItem = { id: string; filename: string; size: number; contentType: string; uploadedBy: string; createdAt: string };

/** État de lecture d'un ticket pour moi : jamais lu, nouvelle réponse depuis ma lecture, modifié, ou lu. */
export function freshness(t: Pick<TicketItem, "readAt" | "activityAt" | "answeredAt">): "new" | "answer" | "updated" | "read" {
  if (!t.readAt) return "new";
  if (t.activityAt <= t.readAt) return "read";
  if (t.answeredAt && t.answeredAt > t.readAt) return "answer";
  return "updated";
}

/** Mots vides ignorés pour rapprocher une nouvelle question de celles déjà posées. */
const STOP = new Set(
  "a au aux avec ce ces comment dans de des du elle en est et il ils je la le les leur mais me mon ne nos notre nous on ou par pas pour qu que quel quelle qui sa se ses si son sur ta te tes ton tu un une vos votre vous y est-ce faut peut doit dois fait faire".split(" "),
);
export const keywords = (s: string) => new Set(fold(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
