/** Liens des documents des opérations (Ressources > Liens) : contrôle d'un lien, partagés serveur / client. */

/** Valeur du sélecteur d'opération pour un document de la maison (toutes opérations confondues). */
export const GENERAL = "general";

/** Seuls les liens web sont acceptés : le lien est affiché cliquable, pas de `javascript:` ni de texte libre. */
export function cleanUrl(raw: string): string | null {
  const v = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(v)) return null;
  try {
    new URL(v);
    return v;
  } catch {
    return null;
  }
}
