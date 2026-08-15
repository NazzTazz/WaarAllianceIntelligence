# Hébergement VPS du simulateur public

Statut : architecture corrigée après la mise en production de l’issue #84.

## Topologie

Le build Vite de `simulator/waar-sim/` est produit dans l’image immuable
`waar-sim:<sha>`. Son projet Compose `sim-candidate` et ses releases sous
`/opt/sim` sont indépendants de la stack WAI.

Le gateway Caddy partagé reste le seul point d’entrée Internet :

- `api.waar-tools.fr` → `wai-api:3000` ;
- `sim.waar-tools.fr` → `wai-sim:8080`.

Le simulateur ne publie aucun port hôte, ne contient aucun secret et ne possède
aucune donnée persistante. La route métier `POST /v1/simulate` reste servie par
l’API Fastify.

## Tests et déploiements

Les tests de règles, scénarios et parité restent communs : une modification
WAI ou SIM peut révéler une divergence fonctionnelle. Cette dépendance de
validation n’est pas une dépendance d’exploitation.

- **Deploy WAI candidate** construit et remplace uniquement l’API WAI ;
- **Deploy SIM candidate** construit et remplace uniquement Waar Sim ;
- chaque sous-projet possède son image, son pointeur de release, son journal et
  son rollback ;
- un SHA identique peut apparaître dans les deux historiques sans imposer leur
  promotion simultanée.

## Gateway Caddy

Les routes sont de l’infrastructure partagée et restent dans le Caddyfile
commun. Le finalizer valide la nouvelle configuration puis force la recréation
du conteneur Caddy : le Caddyfile est remplacé atomiquement sur l’hôte, et une
simple commande `reload` conserverait sinon l’ancien inode monté par Docker.

## Migration et rollback

Le premier déploiement SIM indépendant démarre et valide `sim-candidate`, puis
retire seulement l’ancien conteneur SIM du projet `wai-candidate`. API et
PostgreSQL restent actifs.

Un échec SIM restaure uniquement l’image SIM précédente. Un échec WAI restaure
uniquement l’image API précédente. Pendant l’observation,
`https://waar-sim.vercel.app/` demeure un repli externe.
