# Architecture cible de la migration VPS

Statut : décision d'architecture pour l'epic [#55](https://github.com/NazzTazz/WaarAllianceIntelligence/issues/55).
Ce document conserve la décision et le plan de migration de l'epic #55.
La bascule #63 est achevée : Fastify/PostgreSQL sur le VPS est le serveur actif.
Les formulations au futur ci-dessous décrivent la cible au moment du portage ;
[`ARCHITECTURE-WAI.md`](ARCHITECTURE-WAI.md) décrit l'état de production actuel.

## 1. Objectifs et limites

La migration doit rendre l'exploitation de WAI autonome sur le VPS sans changer
sa nature : WAI reste un outil poweruser indépendant de Waar. Le dépôt, le build
et l'exploitation de WAI ne doivent pas dépendre d'un accès au code ou à
l'infrastructure du jeu.

La migration remplace les Edge Functions et le PostgreSQL géré par Supabase. Elle
ne déplace pas le simulateur public Vercel, ne fusionne pas WAI avec Waar et ne
modifie pas les règles de combat par elle-même.

## 2. Topologie cible

```text
Internet
   |
   | 80/tcp, 443/tcp, 443/udp
   v
Caddy (TLS et reverse proxy, réseau wai-edge)
   |
   | HTTP interne
   v
API WAI Fastify (réseaux wai-edge et wai-data)
   |
   | PostgreSQL wire protocol
   v
PostgreSQL 17 (réseau wai-data uniquement, volume persistant)
```

- Caddy est le seul composant exposé publiquement.
- Les ports applicatif et PostgreSQL ne sont jamais publiés sur l'hôte.
- Le réseau `wai-edge` est partagé avec Caddy ; `wai-data` est privé à la stack.
- PostgreSQL conserve ses données dans un volume dédié, distinct des conteneurs.
- Le simulateur public reste déployé depuis `simulator/waar-sim/` sur Vercel.
- Un endpoint de vie vérifie le processus ; un endpoint de disponibilité vérifie
  aussi la connexion à PostgreSQL.

Le nom public pressenti est `api.waar-tools.fr`. Il reste configurable et ne doit
être inscrit dans le userscript qu'après validation du domaine et du certificat.

## 3. Surfaces maintenues

La cible introduit les surfaces suivantes :

| Chemin | Rôle |
|---|---|
| `wai/server/` | API Node.js 24, TypeScript, Fastify et accès PostgreSQL avec `pg` |
| `wai/postgres/migrations/` | migrations PostgreSQL autonomes, ordonnées et append-only |
| `wai/compose.local.yaml` | pile reproductible pour les tests et le développement locaux |
| `ops/wai/` | image, composition candidate, configuration Caddy, déploiement, sauvegarde et restauration |

Les trois capacités serveur conservent leurs contrats JSON et deviennent :

- `POST /v1/ingest` ;
- `POST /v1/status` ;
- `POST /v1/simulate`.

Pendant la transition, `wai/supabase/` demeure la source du serveur actif et ses
migrations restent immuables. Après la bascule, `wai/server/` et
`wai/postgres/migrations/` deviennent les seules sources serveur maintenues. Le
retrait de l'ancienne implémentation fera l'objet d'une PR ultérieure et ne sera
pas mélangé à la bascule.

## 4. Authentification et autorisation

Le Bearer WAI reste un jeton opaque. L'API calcule son empreinte SHA-256 et ne
stocke ni ne journalise jamais le jeton brut. Pour un joueur donné, chaque
installation possède un unique scope actif, remplacé lors d'un changement
d'alliance. Ce scope autorise l'ingestion et le partage dans l'alliance courante ;
il ne retire jamais au joueur l'accès aux rapports qu'il a personnellement
collectés ou dans lesquels il est impliqué. Les rapports conservent leur
`alliance_key` d'origine et ne deviennent pas rétroactivement visibles au nouveau
scope.

La base n'est pas une API publique. Elle utilise au minimum deux rôles :

- un rôle de migration propriétaire du schéma ;
- un rôle applicatif non-superuser, sans `BYPASSRLS`, limité aux objets nécessaires.

Le modèle Supabase actuel emploie `service_role`, qui contourne la RLS. La cible
ne prétend donc pas reproduire une isolation qui n'existait pas : la frontière
d'autorisation devient explicitement l'API privée, complétée par des privilèges
SQL minimaux et les contrôles transactionnels de scope. Aucun rôle Supabase ni
secret JWT Supabase n'est requis.

## 5. Migrations et données

- Les migrations déjà partagées dans `wai/supabase/migrations/` ne sont jamais
  réécrites.
- La nouvelle lignée dans `wai/postgres/migrations/` doit reconstruire une base
  PostgreSQL 17 vide et produire un schéma fonctionnellement équivalent.
- Chaque migration autonome est transactionnelle lorsque PostgreSQL le permet,
  enregistrée dans une table de versions et appliquée une seule fois.
- Les contraintes, index, fonctions PL/pgSQL et verrous consultatifs utiles sont
  conservés ; les rôles et politiques spécifiques à Supabase sont remplacés par
  des grants explicites.

Il n'y aura pas de double écriture Supabase/VPS. La répétition de données en deux
endroits créerait un protocole de réplication plus risqué que la migration elle-même.
La bascule suit plutôt cette séquence :

1. restaurer un export récent dans la base candidate et mesurer la parité ;
2. valider les contrats et scénarios sur l'API candidate non publique ;
3. annoncer une courte fenêtre de gel des écritures ;
4. effectuer l'export final, restaurer et vérifier les compteurs et invariants ;
5. modifier la configuration modulaire du userscript, régénérer son artefact et
   publier la version ;
6. surveiller la nouvelle API avant de libérer la fenêtre.

Supabase est conservé intact pendant la période de rollback. Un retour immédiat
avant toute nouvelle écriture consiste à republier l'ancienne configuration. Si
le VPS a déjà accepté des écritures, la collecte est d'abord gelée et le delta
est exporté ou réconcilié : aucun rollback ne doit abandonner silencieusement des
observations.

## 6. Configuration et secrets

La configuration runtime est injectée hors Git. Elle comprend notamment :

- `DATABASE_URL` ou ses composants équivalents ;
- le port HTTP interne ;
- l'origine autorisée du jeu (`https://waar.me`) ;
- le niveau de journalisation ;
- les paramètres de sauvegarde et de rétention.

Les fichiers `.env`, mots de passe, clés SSH, exports de production, jetons WAI
et données réelles de joueur sont interdits dans Git et dans les artefacts CI.
Les logs utilisent des identifiants de requête et des métadonnées non sensibles ;
ils n'enregistrent ni Authorization, ni corps brut contenant des observations.

## 7. Construction, vérification et promotion

L'image API est construite depuis un commit identifié et déployée avec un tag
immuable. La CI doit vérifier :

- lint, types, tests unitaires et tests des contrats HTTP sous Node.js 24 ;
- reconstruction d'une base PostgreSQL 17 vide ;
- tests d'intégration avec le vrai serveur PostgreSQL ;
- scénarios partagés du simulateur lorsque `/v1/simulate` change ;
- absence de divergence entre les sources modulaires et le userscript généré.

Un merge ne déploie pas automatiquement la production pendant le portage. Une
promotion manuelle et traçable déploie d'abord la stack candidate, exécute les
checks de disponibilité, puis bascule le trafic. L'automatisation distante pourra
être ajoutée après stabilisation avec un compte de déploiement restreint ; elle
n'utilisera jamais l'accès SSH personnel ou root.

## 8. Sauvegarde et reprise

- `pg_dump` est exécuté quotidiennement dans un format compressé et chiffré.
- Au moins une copie est stockée hors du VPS ; un snapshot OVH seul n'est pas une
  stratégie de sauvegarde.
- La rétention et la supervision des échecs sont explicites.
- Une restauration sur base vierge est répétée avant la bascule puis à intervalle
  régulier.
- Les volumes Docker ne sont ni commités ni copiés comme mécanisme principal de
  sauvegarde cohérente.

## 9. Découpage de livraison

Chaque issue produit une PR atomique, repartant du `main` issu de la précédente :

1. #56 — architecture et invariants ;
2. #57 — PostgreSQL autonome ;
3. #58 — socle Fastify ;
4. #59 — ingestion ;
5. #60 — statut ;
6. #61 — simulation ;
7. #62 — packaging et déploiement candidat ;
8. #63 — migration des données et bascule.

Une PR ne proclame jamais active une surface qui n'est pas encore déployée. Chaque
description indique les tests réellement exécutés, ses dépendances et son plan de
retour arrière. L'issue #63 reste bloquée tant que le domaine, les sauvegardes, la
restauration et la validation de l'API candidate ne sont pas prêts.
