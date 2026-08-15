# Hébergement VPS du simulateur public

Statut : décision d’architecture pour l’issue #84.

## Topologie

Le build Vite de `simulator/waar-sim/` est produit dans une image Docker taguée
avec le SHA complet de la release. Un Caddy non privilégié sert les fichiers
statiques sur le port interne 8080. Ce conteneur rejoint uniquement le réseau
externe `wai-edge` et ne publie aucun port sur l’hôte.

Le gateway Caddy existant reste le seul point d’entrée Internet :

- `api.waar-tools.fr` → `wai-api:3000` ;
- `sim.waar-tools.fr` → `wai-sim:8080`.

Le simulateur public exécute son moteur dans le navigateur. La route métier
`POST /v1/simulate` reste servie par l’API Fastify et n’est pas déplacée.

## Construction et promotion

- Node.js 24 construit le projet Vite avec `npm ci` puis `npm run build` ;
- l’image finale ne contient ni sources TypeScript, ni npm, ni secrets ;
- API et simulateur portent le même SHA et sont promus atomiquement ;
- les deux services doivent devenir sains avant validation du déploiement ;
- les ports internes restent invisibles depuis l’hôte.

## Caddy et sécurité

Le vhost du simulateur est installé dans le même bloc géré et réversible que
l’API. La configuration est validée avant rechargement. Les assets Vite
empreintés reçoivent un cache immuable ; le document HTML reste revalidable.
Les en-têtes HSTS, nosniff, Referrer-Policy et une CSP restrictive sont posés
par la passerelle.

## Rollback

Un échec de santé restaure ensemble les images API et simulateur précédentes.
Un échec Caddy restaure le Caddyfile sauvegardé. Pendant l’observation,
`https://waar-sim.vercel.app/` reste disponible : le rollback client consiste
à republier la configuration modulaire précédente puis à régénérer le userscript.
