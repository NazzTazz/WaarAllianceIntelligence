# Waar Alliance Intelligence (WAI)

WAI est un outil poweruser indépendant pour le jeu Waar. Il collecte les
observations visibles par le joueur, les consolide dans Supabase et ouvre un
simulateur de combat public sans automatiser d'action dans le jeu.

Ce dépôt héberge WAI et ses simulateurs. Il n'héberge pas Waar, ne fait pas partie
du jeu et ne doit pas fusionner avec son code. La frontière normative, y compris
le statut d'un éventuel accès ponctuel au moteur, est définie dans
[`PROJECT-BOUNDARIES.md`](PROJECT-BOUNDARIES.md).

## Composants actifs

| Chemin | Rôle |
|---|---|
| `wai/src/` | sources modulaires du userscript Tampermonkey |
| `wai/waar-nazz-collector.user.js` | artefact généré et assaini du userscript |
| `wai/supabase/` | schéma, migrations, Edge Functions et tests serveur |
| `wai/server/` et `wai/postgres/` | API Fastify et PostgreSQL autonomes candidats |
| `ops/wai/` | image, Compose, Caddy, déploiement et reprise de la stack candidate |
| `simulator/waar-sim/` | simulateur public TypeScript déployé sur Vercel |
| `simulator/waar-lab/` | reproduction du moteur courant et presets expérimentaux |
| `simulator/vectors/` | corpus canonique des règles de combat vérifiées |
| `simulator/scenarios/` | scénarios reproductibles communs au public et au Lab |
| `simulator/legacy/` | snapshots historiques immuables |

Les règles reproduites par WAI sont accompagnées d'un niveau de preuve et d'une
date. Certaines ont été vérifiées ponctuellement contre des sources autorisées du
moteur Waar ; cet accès externe, révocable et non redistribuable n'est requis ni
au build ni au fonctionnement de WAI. Les facteurs météo restent une approximation
documentée lorsque l'interface du jeu n'expose pas le taux d'impact exact.

Une migration du serveur WAI vers un PostgreSQL autonome et une API Fastify sur
VPS est en préparation. Supabase reste la plateforme active jusqu'à la bascule
explicite ; l'architecture cible et ses garde-fous sont définis dans
[`VPS-MIGRATION-ARCHITECTURE.md`](VPS-MIGRATION-ARCHITECTURE.md).

## Démarrage rapide

Prérequis : Node.js 22 pour les sous-projets historiques, Node.js 24 pour
`wai/server/` ; Docker, Deno et la CLI Supabase pour les tests serveur complets.

```bash
cd wai
npm ci
npm run build
npm run check
npm test

cd ../simulator
npm test

cd waar-sim
npm ci
npm test
npm run test:scenarios
npm run build

cd ../waar-lab
npm ci
npm run check
```

## Documentation de référence

- [`DEVELOPMENT-WORKFLOW.md`](DEVELOPMENT-WORKFLOW.md) — workflow normatif,
  sources de vérité, artefacts, migrations, tests et releases ;
- [`PROJECT-BOUNDARIES.md`](PROJECT-BOUNDARIES.md) — périmètre de WAI,
  indépendance vis-à-vis de Waar et statut des sources externes ;
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — checklist courte pour contribuer ;
- [`ARCHITECTURE-WAI.md`](ARCHITECTURE-WAI.md) — composants et frontières ;
- [`VPS-MIGRATION-ARCHITECTURE.md`](VPS-MIGRATION-ARCHITECTURE.md) — cible
  PostgreSQL/Fastify, séquence de bascule et rollback ;
- [`ops/wai/README.md`](ops/wai/README.md) — exploitation de la stack candidate,
  secrets, diagnostics, sauvegarde et restauration ;
- [`WAI-SIMULATOR-CONTRACT.md`](WAI-SIMULATOR-CONTRACT.md) — contrat entre le
  userscript, l'API et le simulateur ;
- [`TRANSVERSE-DECISIONS.md`](TRANSVERSE-DECISIONS.md) — décisions stabilisées ;
- [`wai/README.md`](wai/README.md) et [`simulator/README.md`](simulator/README.md)
  — documentation de chaque sous-projet.

Les Issues et pull requests GitHub suivent le travail en cours. Aucun fichier de
tâches parallèle n'est maintenu dans le dépôt.
