# Consignes pour Claude Code — Portail Démo

> Lire aussi `AGENTS.md` (règles Next.js 16 : la doc de référence est dans `node_modules/next/dist/docs/`).

## Le projet
Copie de démonstration d'un intranet métier (plateforme d'investissement fictive « Société Exemple »), utilisée comme
portfolio. **Toutes les données sont fictives** et doivent le rester : ne jamais ajouter de nom, d'adresse, de chiffre ou
de document réel d'une entreprise existante.

## Stack
- Next.js 16 (App Router, Server Components, Server Actions), React 19, TypeScript strict, CSS maison (`src/app/globals.css`).
- Base : PGlite (PostgreSQL en WebAssembly, en mémoire) via Drizzle (`src/lib/db/index.ts`), une copie par visiteur
  (`src/demo/sandbox.ts`, cookie `demo_sandbox` posé par `src/proxy.ts`). `db.execute` renvoie un tableau de lignes.
- Données générées au démarrage : `src/demo/seed/` (graine fixe, dates relatives à aujourd'hui).
- Tables « externes » (`obj_*` = objets du CRM, `mart_*` = vues calculées) : `src/demo/sql/external.ts`. L'application
  les lit sans y écrire. Tables de l'application : `src/lib/db/schema.ts` → `npm run demo:ddl` régénère `src/demo/sql/app.ts`.
- Documentation : faux Google Drive (`src/demo/fakeDrive.ts`, table `demo_drive_files`), même API que le vrai.

## Démo
- Pas de connexion obligatoire : sans session, `getCurrentUser` renvoie le profil choisi dans le bandeau « Voir en tant
  que » (cookie `demo_as`), sinon le premier founder. Code de connexion simulé : `DEMO.code` (`src/demo/config.ts`).
- Aucun email n'est envoyé (`src/lib/mail.ts`).
- Marque fictive « Portail Démo », couleurs dans les variables CSS de `globals.css`, logo typographique `src/components/Logo.tsx`.
- Changer de jeu de données (ex. une marque de vêtements, l'industrie) : `src/demo/seed/sector.ts` et `world.ts`.

## Conventions
- Textes de l'interface en français, vouvoiement, titres affirmatifs ponctués d'un point, CTA avec `→`.
- Composants serveur par défaut ; `"use client"` seulement pour l'interactivité.
- Avant de pousser : `npm run typecheck && npm run build`.
