/**
 * Démo : réglages de la version de démonstration (marque fictive, code de connexion simulé).
 * Pur, partagé serveur / client.
 */
export const DEMO = {
  /** Nom affiché du portail et de la société fictive. */
  brand: "Portail Démo",
  company: "Société Exemple",
  /** Code accepté à toutes les étapes de connexion (aucun email n'est envoyé, aucune application n'est requise). */
  code: "123456",
  /** Secret de chiffrement de démonstration (aucune donnée sensible n'est chiffrée). */
  authSecret: "demo-secret-uniquement-pour-la-demonstration-0000",
} as const;
