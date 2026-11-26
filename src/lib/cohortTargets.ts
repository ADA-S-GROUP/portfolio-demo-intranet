/**
 * Ciblage par cohorte (Vue cohortes) : pour une étape du parcours, les leads qui ne l'ont pas atteinte sont rangés
 * dans un seul segment, dans cet ordre de priorité :
 *  1. lost      : Lost Reason renseignée sur le profil Hub, plus rien à faire ;
 *  2. later     : déjà allés plus loin sans cette étape, donnée sans doute pas saisie (à vérifier dans Attio) ;
 *  3. planned   : une prochaine interaction est prévue (obj_people.next_interaction aujourd'hui ou plus tard) ;
 *  4. nophone   : aucun numéro de téléphone, à contacter par mail ;
 *  5. upstream  : il leur manque l'étape d'avant, ils se travaillent dans l'onglet précédent ;
 *  6. todo      : le reste, le vrai stock à appeler.
 * Interaction prévue et sans téléphone passent avant l'étape d'avant : ce sont des faits sur le lead, ils doivent se
 * retrouver d'une étape à l'autre (un lead sans téléphone sans R0 est aussi « sans téléphone » sur l'onglet R1).
 * Les mêmes règles sont écrites en SQL dans queries/dashboards.ts (getTargetPeople) : les tenir alignées.
 */

export type LeadFlags = {
  r0: boolean;
  r1: boolean;
  hub: boolean;
  kyc: boolean;
  client: boolean;
  lost: boolean;
  /** Prochaine interaction prévue (aujourd'hui ou plus tard). */
  planned: boolean;
  phone: boolean;
};

export type StageKey = "r0" | "r1" | "hub" | "kyc" | "client";
export type Segment = "lost" | "later" | "upstream" | "planned" | "nophone" | "todo";

type StageSpec = {
  key: StageKey;
  label: string;
  /** Étapes qui viennent après : les avoir sans celle-ci = « plus loin ». */
  later: StageKey[];
  /** Étape d'avant : ne pas l'avoir = « en amont ». */
  prev: StageKey | null;
  prevLabel?: string;
};

export const STAGES: StageSpec[] = [
  { key: "r0", label: "R0", later: ["r1", "hub", "kyc", "client"], prev: null },
  { key: "r1", label: "R1", later: ["hub", "kyc", "client"], prev: "r0", prevLabel: "pas encore de R0" },
  { key: "hub", label: "Compte Hub", later: ["kyc", "client"], prev: "r1", prevLabel: "pas encore de R1" },
  { key: "kyc", label: "KYC", later: ["client"], prev: "hub", prevLabel: "pas encore de compte Hub" },
  { key: "client", label: "Client", later: [], prev: "kyc", prevLabel: "pas encore de KYC" },
];

export const isStage = (v: string): v is StageKey => STAGES.some((s) => s.key === v);
export const SEGMENTS: Segment[] = ["lost", "later", "planned", "nophone", "upstream", "todo"];
export const isSegment = (v: string): v is Segment => (SEGMENTS as string[]).includes(v);

/** Segment d'un lead pour une étape ; null s'il l'a atteinte. */
export function segmentOf(stage: StageSpec, f: LeadFlags): Segment | null {
  if (f[stage.key]) return null;
  if (f.lost) return "lost";
  if (stage.later.some((k) => f[k])) return "later";
  if (f.planned) return "planned";
  if (!f.phone) return "nophone";
  if (stage.prev && !f[stage.prev]) return "upstream";
  return "todo";
}

const ORDER = STAGES.map((s) => s.key);

/** Sous-segments possibles de « plus loin » (jusqu'où ils sont allés) et « en amont » (ce qui leur manque), dans l'ordre du parcours. */
export function subsOf(stage: StageSpec, seg: Segment): StageKey[] {
  if (seg === "later") return stage.later;
  if (seg === "upstream") return ORDER.slice(0, ORDER.indexOf(stage.key));
  return [];
}

/**
 * Sous-segment d'un lead :
 *  - later    : la dernière étape qu'il a atteinte (la plus avancée) ;
 *  - upstream : la première étape qui lui manque après la dernière atteinte avant l'étape visée
 *    (Hub : « pas de R0 » = jamais contacté, « pas de R1 » = R0 fait sans R1).
 */
export function subOf(stage: StageSpec, seg: Segment, f: LeadFlags): StageKey | null {
  if (seg === "later") return [...stage.later].reverse().find((k) => f[k]) ?? null;
  if (seg === "upstream") {
    let j = ORDER.indexOf(stage.key) - 1;
    while (j >= 0 && !f[ORDER[j]]) j--;
    return ORDER[j + 1];
  }
  return null;
}

/** Condition de subOf sur les étapes : [étapes qui doivent être atteintes, étapes qui ne doivent pas l'être]. */
export function subRule(stage: StageSpec, seg: Segment, sub: StageKey): { has: StageKey[]; not: StageKey[] } {
  const i = ORDER.indexOf(sub);
  if (seg === "later") return { has: [sub], not: ORDER.slice(i + 1) };
  return { has: i > 0 ? [ORDER[i - 1]] : [], not: ORDER.slice(i, ORDER.indexOf(stage.key)) };
}

const noun = (l: string) => (/^[A-Z][a-z]/.test(l) ? l[0].toLowerCase() + l.slice(1) : l);
export function subLabel(seg: Segment, sub: StageKey): string {
  const label = STAGES.find((s) => s.key === sub)!.label;
  return seg === "later" ? `Jusqu'au ${noun(label)}` : `Pas de ${noun(label)}`;
}

/** Lien vers la fiche People dans Attio. */
export const attioPersonUrl = (id: string) => `https://app.attio.com/demo/person/${id}/overview`;
