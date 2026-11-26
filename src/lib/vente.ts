import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { displayName } from "@/lib/tickets";

/**
 * Ressources de vente (Ressources › Ressources de vente) : un kit par opération, pour les conseillers.
 * Les fichiers sont dans `src/content/vente/<slug>/` et ne sont servis qu'aux personnes connectées qui voient la vue
 * (ils contiennent des chiffres sous NDA : jamais dans `public/`).
 * Chaque document d'un kit (`KIT_DOCS`) est visible par tous ou par les founders seulement : réglé par les founders
 * depuis la page (table `sales_resource_access`), sinon le défaut du document.
 * Variantes d'opération (`scenarios`, ex. 570 ou 717 actions) : choisies par un founder (table `sales_kit_settings`).
 * Ajouter un kit = un dossier de contenu + une entrée dans `SALES_KITS` (le plus récent en tête).
 */
export type SalesKit = {
  slug: string;
  company: string;
  operation: string;
  /** Date de lancement (AAAA-MM-JJ) : « Nouveau » pendant 30 jours. */
  launchedOn: string;
  version: string;
  summary: string;
  highlights: string[];
  /** Noms de fichier proposés au téléchargement des PDF. */
  pdfNames: { experts: string; founders: string };
  /** Démo : pas de PDF d'origine pour ce kit. */
  noPdf?: boolean;
  /** Fiches affichées en PDF dans la page (tant que la version web n'est pas à jour). */
  ficheAsPdf?: boolean;
  /** Le kit a un simulateur founders (`simulateur-founders.html`) ; sinon les founders ont le simulateur experts. */
  foundersSimulator?: boolean;
  /**
   * Variantes d'opération (ex. taille de l'allocation) : un founder choisit celle qui est affichée. Les fichiers
   * portent des repères `{{scenario:<clé>}}` remplacés par le texte de la variante active (`withScenario`). Les PDF
   * sont rédigés sur `pdf` : sur une autre variante, le PDF experts n'est plus proposé aux non-founders.
   */
  scenarios?: {
    label: string;
    options: { value: string; label: string }[];
    default: string;
    pdf: string;
    texts: Record<string, Record<string, string>>;
  };
};

export const SALES_KITS: SalesKit[] = [
  {
    slug: "operation-11",
    company: "Société Alpha",
    operation: "Opération 11",
    launchedOn: new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10),
    version: "Version 1 · démo",
    summary:
      "Kit de vente fictif, pour la démonstration : l'antisèche (pitch, grands chiffres, conditions), les questions-réponses avec recherche, et le simulateur d'investissement.",
    highlights: ["50 € par part, frais compris", "Ticket minimum 1 000 € (20 parts)", "Souscriptions ouvertes dans quelques jours"],
    pdfNames: { experts: "", founders: "" },
    noPdf: true,
    scenarios: {
      label: "Allocation",
      options: [
        { value: "haut", label: "1,2 M€ (scénario haut)" },
        { value: "bas", label: "900 k€ (scénario bas)" },
      ],
      default: "haut",
      pdf: "haut",
      texts: { alloc: { haut: "1 200 000 €", bas: "900 000 €" } },
    },
  },
];

export type Audience = "all" | "founders";
export const AUDIENCES: { value: Audience; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "founders", label: "Founders seulement" },
];
export const isAudience = (v: unknown): v is Audience => v === "all" || v === "founders";

/**
 * Les documents d'un kit. `fiche` = version conseillers ; `fiche-founders` = version founders (chiffres exacts de
 * la data room) ; `simulateur` = version experts pour tous, version founders pour les founders ; `pdf-experts` et
 * `pdf` = les PDF d'origine des deux versions.
 */
export const KIT_DOCS = [
  { key: "fiche", label: "Fiche de pitch", file: "fiche.html", path: "", defaultAudience: "all" },
  { key: "fiche-founders", label: "Fiche de pitch · version founders", file: "fiche-founders.html", path: "/founders", defaultAudience: "founders" },
  { key: "simulateur", label: "Simulateur et FAQ", file: "simulateur.html", path: "/simulateur", defaultAudience: "all" },
  { key: "pdf-experts", label: "PDF · version conseillers", file: "fiche-experts.pdf", path: null, defaultAudience: "all" },
  { key: "pdf", label: "PDF · version founders", file: "fiche.pdf", path: null, defaultAudience: "founders" },
] as const satisfies readonly { key: string; label: string; file: string; path: string | null; defaultAudience: Audience }[];

/** Thèmes des fiches HTML, dans l'ordre : chaque thème est une `section.pitch-theme` du fragment (barre de navigation). */
export const FICHE_THEMES = [
  { id: "essentiel", label: "L'essentiel" },
  { id: "operation", label: "L'opération" },
  { id: "produit", label: "Produit" },
  { id: "marche", label: "Marché" },
  { id: "kpi", label: "KPI et chiffres" },
  { id: "concurrence", label: "Concurrence" },
  { id: "valorisation", label: "Valorisation" },
  { id: "risques", label: "Risques" },
  { id: "faq", label: "Questions" },
  { id: "sources", label: "Sources" },
];

export type DocKey = (typeof KIT_DOCS)[number]["key"];
export const isDocKey = (v: unknown): v is DocKey => KIT_DOCS.some((d) => d.key === v);
export const docOf = (key: DocKey) => KIT_DOCS.find((d) => d.key === key)!;

/** Adresse d'un document : page de l'intranet, ou fichier servi par la route API (PDF). */
export const docHref = (kit: SalesKit, key: DocKey) => {
  const d = docOf(key);
  return d.path === null ? `/api/ressources/vente/${kit.slug}/${key}` : `/ressources/vente/${kit.slug}${d.path}`;
};

export const getSalesKit = (slug: string) => SALES_KITS.find((k) => k.slug === slug);

export const isNewKit = (k: SalesKit, today: string) =>
  (Date.parse(today) - Date.parse(k.launchedOn)) / 86_400_000 <= 30;

/** Qui voit chaque document du kit : réglage des founders, sinon le défaut. */
export async function getKitAudiences(kit: SalesKit): Promise<Record<DocKey, Audience>> {
  const rows = await db.select().from(schema.salesResourceAccess).where(eq(schema.salesResourceAccess.kit, kit.slug));
  const set = new Map(rows.map((r) => [r.doc, r.audience]));
  return Object.fromEntries(
    KIT_DOCS.map((d) => {
      const a = set.get(d.key);
      return [d.key, isAudience(a) ? a : d.defaultAudience];
    }),
  ) as Record<DocKey, Audience>;
}

export const canSeeDoc = (user: CurrentUser, audience: Audience) => audience === "all" || user.founder;

/** Variante d'opération affichée (réglage des founders, sinon le défaut du kit) ; null si le kit n'en a pas. */
export async function getKitScenario(kit: SalesKit): Promise<string | null> {
  if (!kit.scenarios) return null;
  const k = schema.salesKitSettings;
  const [row] = await db.select({ value: k.value }).from(k).where(and(eq(k.kit, kit.slug), eq(k.key, "scenario"))).limit(1);
  return row && kit.scenarios.options.some((o) => o.value === row.value) ? row.value : kit.scenarios.default;
}

/** Remplace les repères `{{scenario:<clé>}}` par le texte de la variante active. */
export function withScenario(html: string, kit: SalesKit, scenario: string | null): string {
  const sc = kit.scenarios;
  if (!sc || !scenario) return html;
  return html.replace(/\{\{scenario:([a-z0-9_-]+)\}\}/g, (all, key: string) => sc.texts[key]?.[scenario] ?? all);
}

/**
 * Les documents du kit que la personne voit, dans l'ordre de `KIT_DOCS`. Sur une variante autre que celle des PDF,
 * le PDF experts n'est plus proposé aux non-founders (ses chiffres ne correspondent plus).
 */
export async function visibleDocs(kit: SalesKit, user: CurrentUser): Promise<DocKey[]> {
  const [aud, scenario] = await Promise.all([getKitAudiences(kit), getKitScenario(kit)]);
  const stalePdf = !!kit.scenarios && scenario !== kit.scenarios.pdf && !user.founder;
  return KIT_DOCS.filter((d) => canSeeDoc(user, aud[d.key]) && !(stalePdf && d.key === "pdf-experts") && !(kit.noPdf && d.key.startsWith("pdf"))).map((d) => d.key);
}

/** Contenu d'un fichier d'un kit connu (le slug vient du registre, jamais de la saisie). */
export async function readSalesFile(kit: SalesKit, file: string): Promise<Buffer> {
  return readFile(path.join(process.cwd(), "src", "content", "vente", kit.slug, file));
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Nom et adresse de la personne, affichés sur les documents confidentiels (une capture reste rattachée à quelqu'un). */
export const viewerLabel = (user: CurrentUser) => {
  const name = displayName(user.email, user.name);
  return name.toLowerCase() === user.email.toLowerCase() ? user.email : `${name} · ${user.email}`;
};

/** Remplace `{{viewer}}` par le nom de la personne (échappé). */
export const withViewer = (html: string, user: CurrentUser) => html.replaceAll("{{viewer}}", escapeHtml(viewerLabel(user)));

/** Filigrane en mosaïque (SVG en data URI) : nom, adresse et date, pour le fond des encadrés confidentiels. */
export function watermarkUrl(user: CurrentUser, day: string): string {
  const text = escapeHtml(`${viewerLabel(user)} · ${day}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="150"><text x="0" y="95" transform="rotate(-14 230 75)" font-family="sans-serif" font-size="13" fill="#b42318" fill-opacity="0.06">${text}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
