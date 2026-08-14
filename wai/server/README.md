# API WAI autonome

Statut : socle candidat de la migration VPS #55. Les routes métier restent sur
Supabase jusqu'à leur portage et à la bascule #63.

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

## Routes du socle

- `GET /health` vérifie seulement le processus ;
- `GET /ready` exécute une requête minimale vers PostgreSQL ;
- toute autre route reçoit une erreur JSON homogène avec un `request_id`.

Le module `auth.ts` extrait un Bearer borné, le remplace immédiatement par son
SHA-256 et résout le credential puis le scope `(source_player_id, alliance_key)`.
Il sera branché aux routes métier dans #59 à #61.
