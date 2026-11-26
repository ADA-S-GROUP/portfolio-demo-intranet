/**
 * Nomenclature UTM (standard de l'équipe marketing) :
 * règles d'écriture, rôle de chaque paramètre, valeurs autorisées de utm_source / utm_medium et modèle par canal.
 * Utilisée par le générateur de liens (Tableaux de bord › Acquisition › Créer un lien UTM). Fonctions pures, sans base.
 */

export const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
export type UtmParam = (typeof UTM_PARAMS)[number];
export type UtmValues = Record<UtmParam, string>;

/** Rôle de chaque paramètre (info-bulle) et exemple. */
export const PARAM_INFO: Record<UtmParam, { label: string; role: string; example: string; required: boolean }> = {
  utm_source: {
    label: "Source",
    role: "La plateforme ou l'outil qui envoie le clic (meta, linkedin, newsletter…). Pour tout tiers (média, newsletter d'un autre) : partenaire, et son nom va dans la campagne. Liste fermée.",
    example: "meta",
    required: true,
  },
  utm_medium: {
    label: "Medium",
    role: "Le type de canal : payant (paid_social, cpc), email, social organique, referral… Liste fermée : c'est lui qui permet de ranger un lead en payant ou en organique.",
    example: "paid_social",
    required: true,
  },
  utm_campaign: {
    label: "Campagne",
    role: "L'opération, la campagne ou l'envoi précis. En général un nom court suivi de la date : [nom]_[aaaa-mm-dd].",
    example: "partenaire-a_2026-09-07",
    required: true,
  },
  utm_content: {
    label: "Content",
    role: "La créa ou l'emplacement du lien : quel bouton, quel encart, qui a posté. Sert à distinguer deux liens d'un même envoi. Facultatif.",
    example: "cta-principal",
    required: false,
  },
  utm_term: {
    label: "Term",
    role: "L'audience (pub Meta) ou le mot-clé (Google Ads). Rarement utile pour un lien manuel : laisser vide. Facultatif.",
    example: "stack-interets-licornes_30-65",
    required: false,
  },
};

/** Valeurs autorisées de utm_source, avec leur usage. */
export const SOURCES: { value: string; use: string }[] = [
  { value: "meta", use: "Meta Ads (Facebook et Instagram)" },
  { value: "google", use: "Google Ads" },
  { value: "linkedin", use: "LinkedIn Ads et posts LinkedIn" },
  { value: "instagram", use: "Instagram organique" },
  { value: "youtube", use: "Vidéos YouTube" },
  { value: "newsletter", use: "La newsletter maison, quel que soit l'outil d'envoi" },
  { value: "emailing", use: "Envoi ponctuel à la base (YAMM, Brevo, Gmail)" },
  { value: "outbound", use: "Prospection sortante (email, message LinkedIn)" },
  { value: "partenaire", use: "Newsletter ou média tiers ; le nom du partenaire va dans utm_campaign" },
  { value: "apporteur", use: "CGP, family office, partenaire business" },
  { value: "presse", use: "Presse, podcast, plateau TV" },
  { value: "parrainage", use: "Programme de parrainage et recommandations" },
  { value: "evenement", use: "Table ronde, soirée, salon" },
  { value: "website", use: "Boutons du site (transition)" },
  { value: "test", use: "Tests uniquement" },
];

/** Valeurs autorisées de utm_medium, avec leur usage. */
export const MEDIUMS: { value: string; use: string }[] = [
  { value: "paid_social", use: "Pub Meta et LinkedIn" },
  { value: "cpc", use: "Pub Google Ads" },
  { value: "email", use: "Newsletter, emailing, newsletter partenaire, outbound email" },
  { value: "social", use: "Post organique (LinkedIn, Instagram)" },
  { value: "video", use: "YouTube organique" },
  { value: "referral", use: "Lien chez un tiers : apporteur, presse, parrainage" },
  { value: "dm", use: "Message privé LinkedIn" },
  { value: "event", use: "Événement physique ou en ligne" },
  { value: "internal", use: "Bouton du site vers un formulaire (transition)" },
  { value: "test", use: "Tests uniquement" },
];

/**
 * Modèle par canal. `fixed` = valeurs imposées (source, medium, parfois campagne) ; `hints` = ce qu'il faut écrire
 * dans les autres champs, avec un exemple ; `dated` = la campagne se termine par la date de l'envoi.
 * `ads` = paramètres dynamiques à coller dans le gestionnaire de pubs (pas un lien à partager).
 */
export type UtmTemplate = {
  key: string;
  label: string;
  fixed: Partial<UtmValues>;
  hints: Partial<Record<UtmParam, { text: string; example?: string }>>;
  dated?: boolean;
  where: string;
  ads?: boolean;
};

export const TEMPLATES: UtmTemplate[] = [
  {
    key: "newsletter",
    label: "Newsletter maison",
    fixed: { utm_source: "newsletter", utm_medium: "email" },
    hints: {
      utm_campaign: { text: "Nom de la newsletter et numéro", example: "newsletter-25" },
      utm_content: { text: "Emplacement du lien : cta-principal, lien-texte, footer", example: "cta-principal" },
    },
    where: "Coller le lien dans le champ lien de l'éditeur (Substack, Brevo), pas dans le texte. Lien permanent du pied de page : campagne newsletter et content footer.",
  },
  {
    key: "emailing",
    label: "Emailing à la base (YAMM, Brevo, Gmail)",
    fixed: { utm_source: "emailing", utm_medium: "email" },
    hints: {
      utm_campaign: { text: "Sujet de l'envoi, puis la date", example: "webinaire-pe-inside-3_2026-01-08" },
      utm_content: { text: "Emplacement du lien", example: "cta-principal" },
    },
    dated: true,
    where: "Pour un envoi ponctuel à la base existante, en dehors de la newsletter.",
  },
  {
    key: "partenaire",
    label: "Newsletter ou média d'un tiers",
    fixed: { utm_source: "partenaire", utm_medium: "email" },
    hints: {
      utm_campaign: { text: "Nom du partenaire, puis la date de diffusion", example: "partenaire-a_2026-09-07" },
      utm_content: { text: "Ce qui a été diffusé : encart, article, bouton", example: "encart" },
    },
    dated: true,
    where: "Le nom du partenaire va dans la campagne, jamais dans la source (partenaire-b_2026-05-12, upmynt_2026-02-06…).",
  },
  {
    key: "apporteur",
    label: "Apporteur (CGP, family office, partenaire business)",
    fixed: { utm_source: "apporteur", utm_medium: "referral" },
    hints: {
      utm_campaign: { text: "Nom de l'apporteur, puis la date", example: "cabinet-dupont_2026-11-03" },
      utm_content: { text: "Format : page-dediee, email, document", example: "email" },
    },
    dated: true,
    where: "Un lien par apporteur, pour mesurer ce que chacun envoie.",
  },
  {
    key: "presse",
    label: "Presse, podcast, média",
    fixed: { utm_source: "presse", utm_medium: "referral" },
    hints: {
      utm_campaign: { text: "Nom du média, puis la date", example: "bfm_2026-04-20" },
      utm_content: { text: "Format : article, podcast, tv, replay", example: "podcast" },
    },
    dated: true,
    where: "Dès qu'on donne un lien à un journaliste, un podcast ou un plateau.",
  },
  {
    key: "linkedin-post",
    label: "Post LinkedIn",
    fixed: { utm_source: "linkedin", utm_medium: "social" },
    hints: {
      utm_campaign: { text: "Sujet du post, puis la date", example: "decryptage-databricks_2026-09-24" },
      utm_content: { text: "Auteur : camille, lea, page-societe", example: "camille" },
    },
    dated: true,
    where: "Un lien par post.",
  },
  {
    key: "instagram",
    label: "Instagram",
    fixed: { utm_source: "instagram", utm_medium: "social" },
    hints: {
      utm_campaign: { text: "Sujet, puis la date", example: "levee-groq_2026-10-15" },
      utm_content: { text: "Emplacement : bio, story, post", example: "story" },
    },
    dated: true,
    where: "",
  },
  {
    key: "youtube",
    label: "YouTube",
    fixed: { utm_source: "youtube", utm_medium: "video" },
    hints: {
      utm_campaign: { text: "Nom court de la vidéo", example: "ep2-podcast" },
      utm_content: { text: "Emplacement : description, commentaire, communaute", example: "description" },
    },
    where: "Un lien par vidéo.",
  },
  {
    key: "outbound-email",
    label: "Outbound email (dirigeants, SDR)",
    fixed: { utm_source: "outbound", utm_medium: "email" },
    hints: {
      utm_campaign: { text: "Sujet de la séquence, puis la date", example: "relance-family-office_2026-11-03" },
      utm_content: { text: "Expéditeur : camille, lea, prénom du SDR", example: "camille" },
    },
    dated: true,
    where: "Séquences de prospection, à distinguer des envois à la base.",
  },
  {
    key: "outbound-dm",
    label: "Outbound message LinkedIn",
    fixed: { utm_source: "outbound", utm_medium: "dm" },
    hints: {
      utm_campaign: { text: "Sujet, puis la date", example: "invitation-webinaire_2026-11-03" },
      utm_content: { text: "Expéditeur : camille, lea", example: "lea" },
    },
    dated: true,
    where: "GA4 range ce medium dans Non attribué, mais la provenance reste lisible dans Attio.",
  },
  {
    key: "parrainage",
    label: "Parrainage et recommandation",
    fixed: { utm_source: "parrainage", utm_medium: "referral", utm_campaign: "parrainage" },
    hints: { utm_content: { text: "Code du parrain", example: "jdupont" } },
    where: "Garder en plus le paramètre code utilisé par le programme de parrainage.",
  },
  {
    key: "evenement",
    label: "Événement (table ronde, soirée, salon)",
    fixed: { utm_source: "evenement", utm_medium: "event" },
    hints: {
      utm_campaign: { text: "Nom de l'événement, puis la date", example: "hervest-club_2026-06-12" },
      utm_content: { text: "Support : qr-code, slide, email-suivi", example: "qr-code" },
    },
    dated: true,
    where: "Un lien ou un QR code par événement.",
  },
  {
    key: "website",
    label: "Bouton du site vers un formulaire",
    fixed: { utm_source: "website", utm_medium: "internal" },
    hints: {
      utm_campaign: { text: "Page d'origine", example: "nos-opportunites" },
      utm_content: { text: "Emplacement du bouton", example: "header-cta" },
    },
    where: "Solution de transition : la cible est de faire transmettre au formulaire les UTM d'arrivée sur le site.",
  },
  {
    key: "test",
    label: "Test",
    fixed: { utm_source: "test", utm_medium: "test" },
    hints: { utm_campaign: { text: "test_ et votre prénom", example: "test_camille" } },
    where: "Uniquement si le mode aperçu Fillout ne suffit pas.",
  },
  {
    key: "meta-ads",
    label: "Meta Ads (à coller dans le gestionnaire)",
    fixed: { utm_source: "meta", utm_medium: "paid_social", utm_campaign: "{{campaign.name}}", utm_content: "{{ad.name}}", utm_term: "{{adset.name}}" },
    hints: {},
    ads: true,
    where: "Gestionnaire de publicités, sur chaque pub : Suivi › Paramètres d'URL (modification groupée possible). Les noms de campagnes, d'ensembles et de pubs deviennent les valeurs des UTM : les écrire selon la règle (acq_private-equity-global_2026-03-31, stack-interets-licornes_30-65, video_hook-c-fenetre-de-tir).",
  },
  {
    key: "google-ads",
    label: "Google Ads (à coller dans le gestionnaire)",
    fixed: { utm_source: "google", utm_medium: "cpc", utm_content: "{adgroupid}", utm_term: "{keyword}" },
    hints: { utm_campaign: { text: "search_ et le thème", example: "search_private-equity" } },
    ads: true,
    where: "Suffixe de l'URL finale, au niveau de chaque campagne.",
  },
  {
    key: "linkedin-ads",
    label: "LinkedIn Ads (à coller dans le gestionnaire)",
    fixed: { utm_source: "linkedin", utm_medium: "paid_social" },
    hints: {
      utm_campaign: { text: "Nom de la campagne (valeur dynamique Campaign name)", example: "demo_tla_cold" },
      utm_content: { text: "Nom de la créa", example: "camille_video" },
    },
    ads: true,
    where: "Campaign Manager, paramètres d'URL de la campagne. Le format actuel (demo_tla_cold / camille_video_…) est déjà bon.",
  },
];

/** Destinations habituelles, proposées dans le champ du lien. */
export const DESTINATIONS = ["https://example.com/inscription", "https://demo.example/"];

/** Règles d'écriture, affichées en tête du générateur. */
export const WRITING_RULES = [
  "Tout en minuscules, sans accent, sans espace.",
  "Un tiret relie les mots d'un même élément, un underscore sépare deux éléments : acq_private-equity-global_2026-03-31.",
  "Les dates s'écrivent aaaa-mm-dd.",
  "Un partenaire n'a jamais sa propre source : utm_source=partenaire, et son nom ouvre la campagne.",
];

export const VALUE_FORMAT = /^[a-z0-9_-]+$/;
/** Valeurs dynamiques des gestionnaires de pubs ({{campaign.name}}, {keyword}) : acceptées telles quelles. */
const DYNAMIC = /^\{\{?[a-z_.]+\}?\}$/;

/** Met une saisie au format : minuscules, sans accent, espaces → tiret, caractères spéciaux retirés. */
export function slugify(v: string): string {
  if (DYNAMIC.test(v.trim())) return v.trim();
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/_{2,}/g, "_");
}

export function isValidValue(v: string): boolean {
  return VALUE_FORMAT.test(v) || DYNAMIC.test(v);
}

/** Lien final : destination + paramètres renseignés, dans l'ordre de la nomenclature (paramètres existants gardés). */
export function buildUtmUrl(destination: string, values: Partial<UtmValues>): string {
  const base = destination.trim();
  const query = UTM_PARAMS.filter((p) => values[p]?.trim())
    .map((p) => `${p}=${values[p]!.trim()}`)
    .join("&");
  if (!base || !query) return "";
  // Les utm déjà présents dans la destination sont remplacés
  const [path, hash = ""] = base.split("#");
  const [root, existing = ""] = path.split("?");
  const kept = existing.split("&").filter((kv) => kv && !UTM_PARAMS.some((p) => kv.startsWith(`${p}=`)));
  const all = [...kept, query].join("&");
  return `${root}?${all}${hash ? `#${hash}` : ""}`;
}

/** Chaîne de paramètres seule (à coller dans un gestionnaire de pubs). */
export function utmQuery(values: Partial<UtmValues>): string {
  return UTM_PARAMS.filter((p) => values[p]?.trim())
    .map((p) => `${p}=${values[p]!.trim()}`)
    .join("&");
}

/** Remarques sur une saisie, par paramètre (format, hors liste, partenaire en source…). */
export function checkValues(values: Partial<UtmValues>): Partial<Record<UtmParam, string>> {
  const out: Partial<Record<UtmParam, string>> = {};
  for (const p of UTM_PARAMS) {
    const v = values[p]?.trim() ?? "";
    if (!v) {
      if (PARAM_INFO[p].required) out[p] = "À renseigner.";
      continue;
    }
    if (!isValidValue(v)) out[p] = "Minuscules, chiffres, tiret et underscore uniquement.";
  }
  const s = values.utm_source?.trim();
  if (s && !out.utm_source && !SOURCES.some((x) => x.value === s)) {
    out.utm_source = "Hors nomenclature : si c'est un média ou une newsletter tierce, mettez partenaire et son nom dans la campagne.";
  }
  const m = values.utm_medium?.trim();
  if (m && !out.utm_medium && !MEDIUMS.some((x) => x.value === m)) out.utm_medium = "Hors nomenclature (liste fermée).";
  return out;
}

/** Date du jour (Paris) au format de la nomenclature. */
export function todayStamp(): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
