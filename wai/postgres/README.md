# PostgreSQL autonome WAI

Statut : schéma candidat pour la migration VPS #55. Supabase reste actif jusqu'à
la bascule #63.

## Reconstruction locale

Prérequis : Docker avec Compose.

```bash
cd wai
docker compose -f compose.local.yaml up -d --wait postgres
docker compose -f compose.local.yaml run --rm migrate
```

La commande applique dans l'ordre les fichiers de `postgres/migrations/`. Le
runner verrouille chaque application, inscrit sa version dans
`wai_internal.schema_migrations` et ignore proprement une version déjà appliquée.
Les migrations fusionnées sont append-only.

Pour exécuter une reconstruction jetable, une seconde passe d'idempotence et les
tests du schéma :

```bash
npm run test:postgres
```

Pour arrêter la pile de développement sans supprimer ses données :

```bash
docker compose -f compose.local.yaml down
```

Le PostgreSQL local n'expose aucun port hôte. Les commandes de migration et de
test rejoignent son réseau Docker privé.

## Rôles

Le compte qui exécute les migrations possède le schéma et crée `wai_app`.
`wai_app` est un rôle de groupe `NOLOGIN`, non-superuser et sans `BYPASSRLS` :
la production créera un compte login distinct, muni d'un mot de passe hors Git,
et lui accordera ce rôle.

L'application peut lire les credentials hachés et leurs scopes, mettre à jour
uniquement `last_used_at`, ingérer et lire les observations nécessaires. Elle ne
peut ni provisionner un credential, ni supprimer une observation, ni modifier le
schéma.

## Production

`compose.local.yaml` sert uniquement au développement et à la CI. La composition
de production sera livrée avec #62 ; elle ne publiera ni PostgreSQL ni le port de
l'API sur l'hôte. Aucune URL, aucun mot de passe ou export réel ne doit être placé
dans ce dossier.
