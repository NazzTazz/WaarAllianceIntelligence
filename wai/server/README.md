# API WAI autonome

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

- `POST /v1/register` enregistre de façon idempotente le credential généré par
  une installation pour son couple joueur/alliance ; plusieurs navigateurs
  peuvent partager le même scope ;
- `GET /health` vérifie seulement le processus ;
- `GET /ready` exécute une requête minimale vers PostgreSQL ;
- `POST /v1/ingest` conserve le contrat d'ingestion v2 : credential et scope,
  normalisation, pseudo réel ou `null`, puis persistance atomique via
  `wai_ingest_v2` avec les statuts `ingested`, `already_known` et `conflict` ;
- `POST /v1/status` conserve l'état du panneau, les compteurs et les séries
  d'évolution ; son pseudo vient d'une observation fiable ou de PostgreSQL et
  n'est jamais remplacé par un fallback fabriqué ;
- `POST /v1/simulate` lit les renseignements bornés au scope puis appelle
  directement le moteur JavaScript canonique partagé avec Supabase et les
  scénarios du simulateur ;
- toute autre route reçoit une erreur JSON homogène avec un `request_id`.

Le module `auth.ts` extrait un Bearer borné, le remplace immédiatement par son
SHA-256 et résout ensuite le credential puis le scope `(source_player_id,
alliance_key)`. La registration accepte un credential encore inconnu, dérive la
clé depuis `alliance_id` et passe exclusivement par la fonction SQL bornée
`wai_register_credential` ; l’API ne reçoit aucun droit d’insert direct sur les
tables d’autorisation.
