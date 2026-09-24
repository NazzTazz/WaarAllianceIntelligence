# API WAI autonome

Le contrat annoncé dans `connection.serverVersion` est **V6** lorsque la
synchronisation des appartenances est activée : ingestion avec contexte de
collecte vérifié, client minimum RC25. Le mode manuel conserve V5 et les anciens
clients. `schema_version` reste inchangé. L'activation par code admet les joueurs
explicitement solo sans allowlist individuelle, avec exclusions prioritaires.
Voir [MEMBERSHIP.md](../../ops/wai/MEMBERSHIP.md) pour les garanties, la
configuration, les migrations et le rollback du mode synchronisé.

Statut : API WAI active sur le VPS depuis la bascule #63.

## Commandes

Prérequis : Node.js 24 LTS.

```bash
npm ci
npm run check
npm start
```

`npm run check` bloque sur le lint, les types stricts, les tests Node et le build.

## Configuration

| Variable | Requise | Défaut | Rôle |
|---|---:|---|---|
| `DATABASE_URL` | oui | — | URL PostgreSQL, injectée hors Git |
| `DATABASE_URL_FILE` | alternative | — | fichier secret contenant l'URL PostgreSQL |
| `WAI_ALLOWED_ORIGIN` | oui | — | origine HTTPS exacte autorisée, normalement `https://waar.me` |
| `HOST` | non | `0.0.0.0` | adresse d'écoute interne |
| `PORT` | non | `3000` | port d'écoute interne |
| `LOG_LEVEL` | non | `info` | niveau Pino/Fastify |
| `WAI_BODY_LIMIT` | non | `1048576` | taille maximale d'un corps HTTP en octets |
| `PG_POOL_MAX` | non | `10` | connexions maximales du pool |
| `PG_CONNECT_TIMEOUT_MS` | non | `5000` | délai maximal d'établissement d'une connexion |

Le démarrage échoue avant l'écoute si une variable requise est absente ou
invalide. Les logs sont structurés et expurgent `Authorization` et les valeurs
`databaseUrl`. Les erreurs publiques n'exposent aucun détail interne.

`DATABASE_URL` et `DATABASE_URL_FILE` sont mutuellement exclusives. La stack VPS
utilise exclusivement la seconde afin de monter un secret Docker hors Git.

## Routes

- `POST /v1/register` vérifie un credential individuel et renvoie son alliance
  vérifiée en mode synchronisé ; le mode manuel exige le périmètre provisionné ;
- `GET /health` vérifie seulement le processus ;
- `GET /ready` exécute une requête minimale vers PostgreSQL ;
- `POST /v1/ingest` conserve le contrat d'ingestion v2 : credential et scope,
  normalisation, pseudo réel ou `null`, puis persistance atomique via
  `wai_ingest_v2` avec les statuts `ingested`, `already_known` et `conflict` ;
- `POST /v1/status` conserve l'état du panneau, les compteurs et les séries
  d'évolution ; son pseudo vient d'une observation fiable ou de PostgreSQL et
  n'est jamais remplacé par un fallback fabriqué ;
- `POST /v1/modules/wai-estimate/api/calculate` infère seulement la composition
  adverse depuis les espionnages et combats du scope autorisé ;
- `POST /v1/simulate` répond `410` pour retirer aussi l'ancien accès direct
  aux prédictions de combat ;
- `GET /v1/modules` découvre le module autorisé à partir du credential et
  d’une identité individuelle non ambiguë, avec `Cache-Control: private, no-store` ;
- `GET /v1/modules/:id/:version/code` sert le module ES autorisé, versionné et
  décrit par son SHA-256 ; le code reste hors du userscript commun ;
- `GET /v1/modules/:id/proof` fournit la preuve privilégiée minimale au
  module ; l’autorisation est recalculée et un accès direct ordinaire reçoit `403` ;
- `GET /v1/modules/wai-admin/api/state` fournit les sections paginées sans cache ;
- `POST /v1/modules/wai-admin/api/mutate` applique une mutation versionnée,
  idempotente et auditée dans PostgreSQL ;
- toute autre route reçoit une erreur JSON homogène avec un `request_id`.

Le contrat T2 est documenté dans [ADMIN-API-CONTRACT.md](../ADMIN-API-CONTRACT.md)
et l’amorçage opérateur dans
[ADMINISTRATION.md](../../ops/wai/ADMINISTRATION.md).

Le module `auth.ts` extrait un Bearer borné, le remplace immédiatement par son
SHA-256 et résout ensuite le credential puis le scope `(source_player_id,
alliance_key)`. L'inscription automatique est désactivée : `/v1/register`
retourne `401` pour un token inconnu ou révoqué, `403` pour un périmètre absent ou
révoqué et `200` avec `registered: false` pour un accès déjà autorisé. Cette route
ne crée aucun credential et n'appelle plus `wai_register_credential`. En mode
synchronisé, les scopes sont remplacés transactionnellement après preuve Waar,
pour toutes les installations actives du joueur.

Les nouveaux accès utilisent le MP ou le provisioning opérateur après
vérification, selon [ACTIVATION.md](../../ops/wai/ACTIVATION.md) et
[CREDENTIALS.md](../../ops/wai/CREDENTIALS.md). Le changement d'alliance d'une
identité existante est automatique en mode synchronisé ; en mode manuel, il
reste une opération de provisioning.
Le userscript propose « Configurer l’accès WAI » pour importer un token vérifié.

Sur une base PostgreSQL 17 **vide et isolée**, exécuter `npm run check` avec
`DATABASE_URL` pointant vers cette base et `WAI_TEST_OPERATOR=1`. Bash, OpenSSL
et psql doivent être dans le PATH (`WAI_TEST_BASH` peut désigner Bash). Le test
utilise le script opérateur réel avec un adaptateur de transport Docker vers
psql local : génération, hash, transaction et parcours HTTP Fastify sont réels.
Les migrations sont appliquées par le test : ne jamais viser une base existante
ou de production. La CI active ce parcours ; Docker Compose reste couvert par
`ops/wai/test-stack.sh`.

Ce correctif ne révoque pas les accès créés auparavant. Avant la réouverture,
auditer les credentials et périmètres existants et révoquer ceux non validés.
Aucune migration n'est nécessaire ; la fonction SQL reste disponible pour les
outils de provisionnement opérateur existants.
