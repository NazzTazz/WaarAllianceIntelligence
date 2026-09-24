# Architecture WAI

Statut : architecture active de WAI.

Cette page décrit la production PostgreSQL/Fastify active depuis la bascule #63.
L’historique et les garde-fous du portage sont documentés dans
[`VPS-MIGRATION-ARCHITECTURE.md`](VPS-MIGRATION-ARCHITECTURE.md).

## Vue d'ensemble

WAI est le produit qui relie les informations observées dans le jeu, l'API serveur et le simulateur public. Le simulateur n'est pas un produit séparé : c'est un sous-projet de WAI.

Waar demeure un produit externe. WAI n'intègre aucun composant du jeu et aucun de
ses builds, tests ou déploiements ne dépend d'un accès aux sources privées de
Waar. Voir `PROJECT-BOUNDARIES.md`.

| Composant | Rôle | Déploiement |
|---|---|---|
| wai/src/ | Sources modulaires du userscript WAI : collecte, enrichissement de l'interface et construction des requêtes | Assemblées en userscript |
| wai/waar-wai-collector.user.js | Artefact assaini et reproductible, jamais édité directement | Livrable userscript |
| wai/shared/ | Moteur de simulation serveur canonique, indépendant du backend historique | Importé par Fastify et les gardes de compatibilité |
| wai/server/ et wai/postgres/ | API WAI : registration, ingestion, statut et simulation | VPS PostgreSQL/Fastify |
| simulator/waar-sim/ | Interface publique du simulateur | VPS, unité Compose indépendante |
| simulator/vectors/ et tests/ | Vecteurs et vérifications du comportement partagé | CI GitHub |
| simulator/waar-lab/ et legacy/ | Reproduction du moteur courant et expérimentation non publique | Laboratoire de référence |

## Simulateur public

L'interface conserve uniquement les choix utiles au joueur :

- armée du camp A ;
- armée du camp B lorsqu'elle est connue ;
- répartition automatique d'une armée PNJ à partir de sa population ;
- caserne, boost et moral connus du camp A ;
- météo actuelle lorsqu'elle est fournie par WAI ;
- bouton de simulation.

Les statistiques des unités, coûts, facteurs météo, courbe de pertes et autres règles du combat sont fixes. Elles ne sont pas configurables dans l'interface.

Le camp B est la cible. Ses paramètres privés ne sont pas inventés : lorsque l'armée n'est pas connue, WAI utilise uniquement les observations et inférences disponibles.

Le bouton de simulation lance les simulations parallèles pour les météos définies par le modèle. La météo actuelle transmise par WAI sert à décrire le contexte présent ; les prévisions ne sont pas envoyées.

## Flux public

1. L'userscript WAI lit la météo actuellement affichée dans le jeu.
2. Il envoie cette météo en JSON avec les informations de la cible et les données connues du camp A.
3. L’API Fastify/PostgreSQL enrichit les données disponibles et applique le modèle de combat Waar versionné par WAI.
4. L'interface servie par le VPS affiche le résultat et compare les météos prévues par les simulations parallèles.
5. Le simulateur ne lance aucune action dans le jeu.

Le contrat des échanges est défini dans WAI-SIMULATOR-CONTRACT.md.

## Sources de vérité

- `PROJECT-BOUNDARIES.md` définit le périmètre et l'indépendance du projet.
- Les règles dérivées du moteur Waar constituent une référence externe datée ; elles ne sont ni du code WAI ni une dépendance de disponibilité.
- `wai/server/` et `wai/postgres/` sont les implémentations serveur actives.
- `wai/shared/simulation.js` est le moteur canonique consommé par le serveur ;
  `wai/supabase/` n'en conserve qu'un adaptateur de compatibilité historique.
- simulator/waar-sim/ est l'implémentation publique côté navigateur.
- Les vecteurs de simulator/ et les tests associés protègent leur cohérence.
- Le preset « Moteur actuel Symfony » du laboratoire reproduit la courbe vérifiée ; les autres presets restent expérimentaux et ne sont pas des sources métier.
- GitHub, ses Issues et ses PR portent l'état partagé du code et de la documentation.
- `DEVELOPMENT-WORKFLOW.md` définit le cycle de modification, de vérification et de publication.

## Propriété et partage des rapports

Le scope actif d'un credential représente uniquement l'alliance avec laquelle les
nouvelles observations peuvent être partagées. Il ne possède pas les rapports et
ne borne pas l'historique personnel du joueur.

Un RE ou un RC est accessible lorsqu'au moins une des conditions suivantes est
vraie : le joueur l'a collecté, le rapport appartient à son scope d'alliance actif,
ou le joueur est directement impliqué dans le rapport. Le changement d'alliance
remplace le scope actif sans modifier le `alliance_key` historique des observations.
Il ne transfère donc jamais les anciens rapports vers la nouvelle alliance.

## Frontières actuelles

- Le userscript fournit les observations et la météo actuelle ; il ne recalcule pas les règles du combat.
- Aucun composant WAI n'importe, ne publie ou n'appelle le code privé du moteur Waar.
- Une règle issue d'un accès autorisé au moteur porte une date de vérification ; sans nouvel accès, elle reste la dernière référence vérifiée et n'est pas déclarée éternellement actuelle.
- L'API et l'interface publique doivent conserver le même contrat et les mêmes règles fixes.
- Les snapshots legacy et les presets expérimentaux du Lab ne définissent aucune règle publique.
- Toute modification du contrat met à jour WAI-SIMULATOR-CONTRACT.md, les tests et la CI concernés.
- Toute modification du userscript part de `wai/src/`, puis régénère le livrable avec `npm run build` ; la CI refuse une divergence.
- Les migrations Supabase partagées et les snapshots de `simulator/legacy/` sont immuables.
- Les branches et PR suivent le workflow GitHub habituel, sans répartition par fil, worker ou label d'appartenance.

## Vérifications

Les vérifications minimales sont :

- tests et build de simulator/waar-sim ;
- tests de wai ;
- vecteurs communs et tests de contrat ;
- absence de secrets et de données réelles dans le dépôt.

La CI GitHub classe les chemins modifiés, exécute uniquement les contrôles des
composants concernés et publie un contrôle final stable pour la protection de
`main`. Les tags de release conservent volontairement la vérification complète.
