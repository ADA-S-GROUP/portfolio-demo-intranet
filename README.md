# Portail Démo — intranet de démonstration

Version de démonstration d'un intranet complet (tableaux de bord, levées, KYC, appels, opérations, ticketing,
documentation, ressources de vente, administration), pensée comme un **portfolio** : on peut la partager en lien et
la montrer en rendez-vous.

- **Données entièrement fictives**, générées au démarrage (`src/demo/seed/`) : ≈ 3 600 leads, 12 opérations
  (« Opération 1 » à « Opération 12 »), comptes, souscriptions, appels, dépenses publicitaires, erreurs de workflows…
  Toutes les dates sont calculées par rapport à aujourd'hui : les tableaux de bord paraissent toujours à jour.
- **Aucune base à brancher** : une base PostgreSQL embarquée (PGlite, en mémoire) tourne dans le serveur Next.js.
- **Bac à sable par visiteur** : chaque visiteur travaille sur sa propre copie de la base. Ses modifications (listes
  déroulantes, tickets, tâches, documentation…) restent visibles pendant sa visite, ne sont vues par personne d'autre et
  disparaissent ensuite (45 min d'inactivité, redémarrage du serveur ou bouton « Réinitialiser la démo »).
- **Connexion non bloquante** : on entre directement dans le portail. L'écran de connexion reste visitable pour la
  démonstration : aucun email n'est envoyé, le code `123456` est accepté à chaque étape (code email et Google
  Authenticator ; le QR d'enrôlement est réel).
- **« Voir en tant que »** (bandeau du haut) : founder, admin, membre ou invité, pour montrer les droits d'accès.

## Lancer en local

```bash
npm install
npm run dev
```

Puis http://localhost:3000. Node 22 ou plus.

## Déployer

Netlify (fichier `netlify.toml`) ou Vercel : importer le dépôt, aucune variable d'environnement n'est nécessaire.
Le serveur doit garder un peu de mémoire (≈ 100 Mo par visiteur actif, 4 bacs à sable au plus en même temps).

## Où est quoi

| Dossier | Rôle |
| --- | --- |
| `src/demo/seed/world.ts` | Le monde fictif (équipe, opérations, leads, parcours, souscriptions) |
| `src/demo/seed/index.ts` | Chargement : tables « CRM » (`obj_*`), appels, pub, erreurs, miroir de la plateforme |
| `src/demo/seed/app.ts` | Contenu de l'application (utilisateurs, tâches, tickets, médias, commissions…) |
| `src/demo/seed/docs.ts` | Pages de la documentation (faux Drive, `src/demo/fakeDrive.ts`) |
| `src/demo/seed/sector.ts` | Habillage du jeu de données (noms d'opérations, domaine) |
| `src/demo/sql/external.ts` | Schéma des tables « externes » et vues `mart_*` calculées |
| `src/demo/sandbox.ts` | Bac à sable : une base en mémoire par visiteur |
| `src/demo/config.ts` | Nom de la marque fictive, code de connexion de démo |
| `src/content/vente/operation-11/` | Kit de vente fictif (fiche, version founders, simulateur) |

Modifier le schéma de l'application : éditer `src/lib/db/schema.ts` puis `npm run demo:ddl`.
