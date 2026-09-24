# Workflow de développement WAI

Statut : workflow normatif du dépôt.

Ce document fixe la manière de modifier, vérifier et publier le projet. Il prime
sur les anciennes habitudes décrites dans les documents historiques.
Le périmètre et l'indépendance de WAI sont définis dans
[`PROJECT-BOUNDARIES.md`](PROJECT-BOUNDARIES.md).

## 1. Sources de vérité

| Sujet | Source de vérité | Répliques ou preuves |
|---|---|---|
| Comportement du produit WAI | code et documentation versionnés dans ce dépôt | releases et déploiements rattachés à un commit |
| Modèle de combat Waar reproduit | dernière référence externe vérifiée et datée, complétée par les observations et inférences documentées | API WAI, simulateur public, preset courant du Lab, vecteurs et scénarios |
| Userscript WAI | `wai/src/userscript.meta.js` et `wai/src/runtime/*.js` | `wai/waar-wai-collector.user.js`, généré et committé |
| Serveur WAI actif | `wai/server/`, `wai/shared/simulation.js` et `wai/postgres/migrations/` | PostgreSQL 17, API Fastify et stack VPS |
| Ancien serveur WAI | `wai/supabase/`, conservé comme historique | tests de compatibilité historique |
| Contrat WAI ↔ simulateur | `WAI-SIMULATOR-CONTRACT.md` | tests URL, tests API et scénarios communs |
| Décisions stabilisées | `TRANSVERSE-DECISIONS.md` | code et tests qui les appliquent |
| Historique exécutable | `simulator/legacy/` | `simulator/SHA256SUMS` |
| Travail en cours | Issues et pull requests GitHub | aucune liste de tâches parallèle dans le dépôt |

Les fichiers de dette décrivent des écarts connus ; ils ne définissent jamais le
comportement métier.

Le dépôt privé et le moteur de Waar ne sont pas des sources internes au projet.
Leur consultation éventuelle est un contrôle de conformité ponctuel : elle ne doit
être requise ni par la CI, ni par un build, ni par un déploiement.

## 2. Cycle d'un changement

1. Synchroniser `main` et créer une branche courte, descriptive et dédiée.
2. Identifier les surfaces touchées avant de coder : source métier, collecteur,
   API, interface publique, Lab, contrat, schéma, tests et documentation.
3. Modifier la source maintenue, puis régénérer les artefacts éventuels.
4. Ajouter ou adapter les tests au même moment que le comportement.
5. Exécuter les vérifications locales pertinentes.
6. Ouvrir une PR vers `main` avec le pourquoi, les effets, les migrations et les
   commandes exécutées.
7. Résoudre les retours de review par des changements cohérents sur toutes les
   surfaces, sans patch isolé qui recrée une divergence.
8. Merger uniquement avec une tête de branche inchangée et les contrôles requis
   au vert.

Les changements fonctionnels et leur documentation voyagent dans la même PR.

## 3. Sources modulaires et artefacts générés

### Userscript WAI

`wai/waar-wai-collector.user.js` est un livrable généré. Il n'est jamais une
surface d'édition.

```bash
cd wai
# Modifier src/userscript.meta.js ou src/runtime/*.js
npm run build
npm run check
npm test
```

Le commit contient les sources et l'artefact régénéré. Une modification manuelle
du seul userscript est un défaut de build : `npm run build:check` et la CI doivent
la refuser.

Les sorties `wai/dist/`, `simulator/**/dist/` et les userscripts configurés avec
un jeton restent hors Git.

### Snapshots legacy

Les fichiers de `simulator/legacy/` sont des archives immuables. Une comparaison
ou une correction s'effectue dans le code maintenu. Si une nouvelle référence est
nécessaire, elle reçoit un nouveau dossier daté et de nouvelles empreintes ; on ne
réécrit pas l'histoire.

## 4. Changement d'une règle de combat

Une règle n'est déclarée « vérifiée » qu'avec une date et une preuve explicites.
Lorsqu'un accès au moteur Waar est autorisé, il peut servir au contrôle de
conformité ; sinon, les observations et inférences sont clairement distinguées.
Le changement doit ensuite rester atomique :

- mettre à jour le moteur serveur `wai/shared/simulation.js` et son consommateur
  `wai/server/src/simulate.ts` si le contrat change ;
- mettre à jour le moteur public dans `simulator/waar-sim/src/` ;
- mettre à jour le preset « Moteur actuel Symfony » du Lab ;
- mettre à jour les vecteurs `simulator/vectors/` et les scénarios
  `simulator/scenarios/`, avec au moins une victoire et une défaite ;
- mettre à jour `WAI-SIMULATOR-CONTRACT.md` si l'échange change ;
- consigner la décision dans `TRANSVERSE-DECISIONS.md` si la règle métier change.

Les paramètres expérimentaux restent confinés aux presets expérimentaux du Lab.
La procédure ne copie ni ne publie aucune source privée utilisée pour la
vérification : seuls les comportements dérivés, vecteurs et tests nécessaires à
WAI sont conservés.

## 5. Schéma PostgreSQL actif et historique Supabase

- Les migrations des deux lignées sont append-only : ne jamais éditer une
  migration déjà fusionnée ou appliquée.
- Une nouvelle migration active se place dans `wai/postgres/migrations/` et doit
  reconstruire une base PostgreSQL 17 vide avec `npm run test:postgres` depuis `wai/`.
- Les rôles, privilèges, contraintes et index de la cible sont vérifiés par les
  tests SQL et les tests d'intégration Fastify/PostgreSQL.
- L'API conserve la validation du Bearer opaque et son périmètre
  `(source_player_id, alliance_key)` ; l'activation prouvée utilise les fonctions
  `wai_internal`.
- Le merge ne déploie pas la production : la promotion reste une action explicite.

La reconstruction active figure dans `wai/postgres/README.md` ; les migrations
Supabase et leur procédure restent documentées dans `wai/supabase/README.md`
comme historique.

### Migration VPS achevée

La bascule #63 a placé Fastify/PostgreSQL sur le VPS en production. Les deux
lignées restent séparées : `wai/supabase/migrations/` raconte l'ancien serveur,
`wai/postgres/migrations/` construit le serveur actif. Le document
[`VPS-MIGRATION-ARCHITECTURE.md`](VPS-MIGRATION-ARCHITECTURE.md) conserve la
décision et la procédure de migration ; `ARCHITECTURE-WAI.md` décrit l'état actif.

## 6. Matrice de vérification

| Périmètre | Commandes minimales |
|---|---|
| Userscript et contrats WAI | `cd wai && npm ci && npm run build && npm run check && npm test` |
| Vecteurs canoniques | `cd simulator && npm test` |
| Simulateur public | `cd simulator/waar-sim && npm ci && npm test && npm run test:scenarios && npm run build` |
| Lab | `cd simulator/waar-lab && npm ci && npm run check` |
| PostgreSQL actif | `cd wai && npm run test:postgres` sur une base PostgreSQL 17 vide |
| API Fastify | `cd wai/server && npm ci && npm run check` sous Node.js 24 |
| Stack VPS | `ops/wai/test-stack.sh` avec Docker et Compose |
| Historique Supabase, si touché | `supabase start`, `supabase db reset`, `supabase test db`, puis `npm run test:supabase:integration` depuis `wai/` |

Une PR purement documentaire peut omettre les suites non concernées, mais doit
vérifier ses liens, commandes et affirmations contre l'état réel du dépôt.

## 7. Releases et déploiements

### Userscript

1. Fusionner la version assainie dans `main`.
2. Faire correspondre `wai/package.json` et le tag `wai-v<version>`.
3. Créer le tag sur un commit intégré à `main`.
4. Laisser le workflow `WAI release` reconstruire, vérifier et publier le
   userscript directement installable, sans credential embarqué.
5. Le joueur obtient son accès par preuve MP si l'activation est configurée, ou
   importe un credential individuel provisionné par l'opérateur en secours,
   selon `wai/DISTRIBUTION.md`.

### Simulateur public

Le simulateur public est construit depuis `simulator/waar-sim/` dans une image
immuable rattachée au SHA de release, puis servi par Caddy sous
`sim.waar-tools.fr`. L’ancien déploiement Vercel reste un rollback temporaire.
Le simulateur possède son image, son projet Compose et son rollback indépendants
de l'API WAI, selon `ops/sim/README.md`.

### API WAI sur VPS

La source d'exploitation est `ops/wai/`. Une image reçoit le SHA complet du
commit comme tag ; `latest`, `main` et `dev` sont refusés. Le déploiement exécute
les migrations append-only avant de remplacer l'API et restaure l'image N-1 si
`/ready` échoue. Une migration doit donc rester compatible avec N-1.

Les secrets existent uniquement sous `/opt/wai/secrets` avec des permissions
restrictives. Le merge ne déploie rien à distance : la promotion est une action
explicite depuis un checkout identifié, suivie de `ops/wai/diagnose.sh`.
La configuration et les secrets de production restent hors Git.

## 8. Checklist de PR

- [ ] La branche part de `main` et le périmètre est explicite.
- [ ] L'indépendance définie dans `PROJECT-BOUNDARIES.md` est préservée.
- [ ] Aucune source de vérité n'est contournée.
- [ ] Aucun artefact généré n'a été modifié seul ou à la main.
- [ ] Aucun secret, `.env`, jeton configuré ou donnée réelle n'est ajouté.
- [ ] Les migrations existantes restent intactes.
- [ ] Les tests couvrent les deux issues d'un combat si le moteur change.
- [ ] Contrat, décisions, README et dette reflètent le nouvel état.
- [ ] La PR liste les commandes réellement exécutées et leurs résultats.
- [ ] Tous les retours de review sont résolus avant le merge.
