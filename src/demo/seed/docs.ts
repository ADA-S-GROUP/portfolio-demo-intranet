/**
 * Démo : contenu du faux « Drive » de la documentation (pages Markdown fictives), chargé dans la table demo_drive_files.
 */
import type { PGlite } from "@electric-sql/pglite";
import { insert } from "./index";
import { DAY, type World } from "./world";

export const DRIVE_DDL = /* sql */ `
CREATE TABLE demo_drive_files (
  id text PRIMARY KEY,
  name text NOT NULL,
  mime_type text NOT NULL,
  parent text,
  content text,
  created_time timestamptz NOT NULL DEFAULT now(),
  modified_time timestamptz NOT NULL DEFAULT now(),
  modified_by text,
  app_properties jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX demo_drive_files_parent ON demo_drive_files (parent);
`;

export const DRIVE_ROOT_ID = "demo-docs-racine";
const FOLDER = "application/vnd.google-apps.folder";

const SCHEMA_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="160" viewBox="0 0 640 160" font-family="Inter, sans-serif" font-size="14">
<rect width="640" height="160" fill="#f2f7f7"/>
${["Lead", "R0", "R1", "Compte", "KYC", "Client"].map((s, i) => `<rect x="${18 + i * 103}" y="56" width="88" height="44" rx="10" fill="${i === 5 ? "#2a9d8f" : "#10233f"}"/><text x="${62 + i * 103}" y="83" fill="#fff" text-anchor="middle">${s}</text>${i < 5 ? `<path d="M${108 + i * 103} 78h12" stroke="#10233f" stroke-width="2"/>` : ""}`).join("")}
</svg>`;

export async function seedDocs(pg: PGlite, w: World) {
  await pg.exec(DRIVE_DDL);
  const { members, now } = w;
  const who = (i: number) => members[i % members.length].first;
  const at = (days: number) => new Date(now - days * DAY).toISOString();
  const rev = (days: number) => new Date(now - days * DAY).toISOString().slice(0, 10);
  const page = (props: Record<string, string>, body: string) =>
    `---\n${Object.entries(props).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n\n${body.trim()}\n`;

  type F = { id: string; name: string; parent: string; content?: string; mime?: string; days?: number; by?: number };
  const files: F[] = [
    { id: "f-acq", name: "01 - Acquisition", parent: DRIVE_ROOT_ID },
    { id: "f-onb", name: "02 - Onboarding", parent: DRIVE_ROOT_ID },
    { id: "f-ops", name: "03 - Opérations", parent: DRIVE_ROOT_ID },
    { id: "f-img", name: "Images", parent: DRIVE_ROOT_ID },
    { id: "f-tpl", name: "Modèles", parent: DRIVE_ROOT_ID },
    {
      id: "d-accueil", name: "Accueil.md", parent: DRIVE_ROOT_ID, days: 12, by: 0,
      content: `# Documentation des process

Bienvenue dans la documentation interne de l'équipe. Chaque page décrit **un process** : à quoi il sert, qui le porte, et comment le dérouler pas à pas.

> [!info] Comment c'est rangé
> Une catégorie par dossier (Acquisition, Onboarding, Opérations). Les propriétés en tête de page (statut, responsable, dernière revue) alimentent la [[Cartographie des process]].

## Par où commencer
- [[Qualifier un nouveau lead]] : le premier contact, en moins de 24 h.
- [[Valider un KYC]] : les points de contrôle avant validation.
- [[Lancer une opération]] : du paramétrage à l'annonce.

![[parcours-investisseur.svg]]

\`\`\`cartographie
\`\`\`
`,
    },
    {
      id: "d-carto", name: "Cartographie des process.md", parent: DRIVE_ROOT_ID, days: 30, by: 1,
      content: `# Cartographie des process

Vue d'ensemble de toutes les pages, calculée à partir de leurs propriétés.

\`\`\`cartographie
\`\`\`
`,
    },
    { id: "d-acq-home", name: "Acquisition.md", parent: "f-acq", days: 20, by: 1, content: page({ type: "référence", statut: "à jour", responsable: who(1), revue: rev(20) }, `# Acquisition\n\nTout ce qui se passe entre l'arrivée d'un lead et son premier rendez-vous (R1).\n\n- [[Qualifier un nouveau lead]]\n- [[Préparer un rendez-vous R1]]\n- [[Créer un lien UTM]]`) },
    {
      id: "d-qualif", name: "01 - Qualifier un nouveau lead.md", parent: "f-acq", days: 6, by: 2,
      content: page({ type: "procédure", statut: "à jour", priorite: "P1", video: "faite", responsable: who(2), revue: rev(6), outils: "[CRM, Messagerie]" }, `# Qualifier un nouveau lead

**Objectif** : appeler chaque nouveau lead dans les 24 h et noter le R0 dans le CRM.

## Étapes
1. Ouvrir la vue « Nouveaux leads » du CRM, triée par date d'entrée.
2. Appeler le lead ; sans réponse, laisser un message et programmer une relance à J+1.
3. Après l'échange, renseigner **la date du R0**, la source déclarée et le niveau d'intérêt.
4. Si le lead est mûr, proposer un créneau de R1 (voir [[Préparer un rendez-vous R1]]).

> [!faq]- Que faire si le numéro est faux ?
> Envoyer l'email type « Numéro injoignable » et passer la fiche en « À recontacter ».

- [x] Script d'appel validé
- [ ] Ajouter les objections fréquentes`),
    },
    {
      id: "d-r1", name: "02 - Préparer un rendez-vous R1.md", parent: "f-acq", days: 48, by: 3,
      content: page({ type: "procédure", statut: "incomplète", priorite: "P2", video: "prévue", responsable: who(3), revue: rev(48), outils: "[CRM]", reste: "Ajouter la trame de présentation" }, `# Préparer un rendez-vous R1

Le R1 est le premier vrai rendez-vous : on présente la société, les opérations en cours et le fonctionnement de la plateforme.

## Avant le rendez-vous
- Relire la fiche du lead (source, échanges, montant envisagé).
- Préparer le deck de l'opération en cours (Ressources › Liens des documents).

## Pendant
- Comprendre le projet de l'investisseur avant de parler produit.
- Expliquer les étapes : compte, KYC, signature, paiement.`),
    },
    {
      id: "d-utm", name: "03 - Créer un lien UTM.md", parent: "f-acq", days: 200, by: 4,
      content: page({ type: "référence", statut: "à revoir", priorite: "P3", video: "pas utile", responsable: who(4), revue: rev(200), outils: "[CRM]" }, `# Créer un lien UTM

Utiliser le générateur du portail (Tableaux de bord › Acquisition › Créer un lien UTM) : il impose la nomenclature et garde l'historique des liens.

| Paramètre | Exemple |
| --- | --- |
| utm_source | newsletter |
| utm_medium | email |
| utm_campaign | newsletter-12 |`),
    },
    {
      id: "d-kyc", name: "01 - Valider un KYC.md", parent: "f-onb", days: 15, by: 1,
      content: page({ type: "procédure", statut: "à jour", priorite: "P1", video: "à tourner", responsable: who(1), revue: rev(15), outils: "[Plateforme]" }, `# Valider un KYC

Un KYC complété doit être traité **sous 3 jours**. La pile des dossiers en attente est suivie dans Tableaux de bord › KYC.

## Points de contrôle
1. Identité : pièce en cours de validité, nom identique au compte.
2. Domicile : justificatif de moins de 3 mois, même adresse que le questionnaire.
3. RIB au nom du titulaire.
4. Pays de résidence dans la liste des pays agréés.

> [!info] Refus
> Toujours utiliser un commentaire type (KYC › Consignes & commentaires) : il part tel quel dans la notification envoyée à l'investisseur.

Voir aussi [[Relancer un KYC refusé]].`),
    },
    {
      id: "d-refus", name: "02 - Relancer un KYC refusé.md", parent: "f-onb", days: 90, by: 5,
      content: page({ type: "procédure", statut: "à jour", priorite: "P2", video: "prévue", responsable: who(5), revue: rev(90), outils: "[CRM, Emailing]" }, `# Relancer un KYC refusé

1. Ouvrir la liste « Refusés · À relancer » du tableau de bord KYC.
2. Écarter les investisseurs qui ont déjà un autre compte validé.
3. Appeler, puis envoyer l'email de relance avec le motif du refus.`),
    },
    {
      id: "d-lancer", name: "01 - Lancer une opération.md", parent: "f-ops", days: 25, by: 0,
      content: page({ type: "procédure", statut: "à jour", priorite: "P1", video: "faite", responsable: who(0), revue: rev(25), outils: "[Plateforme, Emailing, Drive]" }, `# Lancer une opération

Le planning et les tâches de chaque opération sont suivis dans **Opérations › Collectes** (Gantt et ordre du jour).

## Jalons
1. Ouverture des pré-souscriptions
2. Ouverture des souscriptions
3. Allocation atteinte (signée, puis payée)
4. Validation des souscriptions et attestations

## Avant l'ouverture
- Kit de vente prêt (Ressources › Ressources de vente).
- Documents en ligne (deck, note d'information).
- Campagne d'annonce validée.`),
    },
    {
      id: "d-paiements", name: "02 - Rapprocher les paiements.md", parent: "f-ops", days: 130, by: 6,
      content: page({ type: "procédure", statut: "à écrire", priorite: "P2", video: "à tourner", responsable: who(6), reste: "Tout est à rédiger" }, `# Rapprocher les paiements

À rédiger : rapprochement des virements reçus avec les souscriptions signées, et traitement des paiements partiels (tableau « Paiements à régulariser » de la levée).`),
    },
    { id: "d-tpl-proc", name: "Modèle - Procédure.md", parent: "f-tpl", days: 300, by: 0, content: page({ type: "procédure", statut: "à écrire" }, `# Modèle - Procédure\n\n**Objectif** : …\n\n## Étapes\n1. …\n2. …`) },
    { id: "d-tpl-ref", name: "Modèle - Référence.md", parent: "f-tpl", days: 300, by: 0, content: page({ type: "référence", statut: "à écrire" }, `# Modèle - Référence\n\nÀ quoi sert cette page, puis le contenu de référence.`) },
    { id: "m-svg", name: "parcours-investisseur.svg", parent: "f-img", mime: "image/svg+xml", content: SCHEMA_SVG, days: 60, by: 1 },
  ];

  const rows = [
    { id: DRIVE_ROOT_ID, name: "Documentation", mime_type: FOLDER, parent: null, content: null, created_time: at(400), modified_time: at(12), modified_by: who(0) },
    ...files.map((f) => ({
      id: f.id,
      name: f.name,
      mime_type: f.mime ?? (f.content ? "text/markdown" : FOLDER),
      parent: f.parent,
      content: f.content ?? null,
      created_time: at((f.days ?? 100) + 60),
      modified_time: at(f.days ?? 100),
      modified_by: `${members[f.by ?? 0].first} ${members[f.by ?? 0].last}`,
    })),
  ];
  await insert(pg, "demo_drive_files", rows);
}
