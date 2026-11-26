/**
 * Démo : habillage du jeu de données (noms des opérations, domaine des adresses). Un futur sélecteur « exemple
 * marque de vêtements / industrie » n'aura qu'à fournir un autre objet de ce type.
 */
export type Sector = {
  key: string;
  label: string;
  /** Domaine des adresses de l'équipe (un domaine réservé, qui n'appartient à personne). */
  domain: string;
  operationName: (i: number) => string;
  /** Préfixe des comptes au nom d'une société. */
  companyPrefix: string;
};

export const SECTOR: Sector = {
  key: "generique",
  label: "Exemple générique",
  domain: "demo.example",
  operationName: (i) => `Opération ${i + 1}`,
  companyPrefix: "SAS",
};
