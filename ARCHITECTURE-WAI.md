# Architecture WAI

Statut : architecture active du projet Waar / WAI.

## Vue d'ensemble

WAI est le produit qui relie les informations observées dans le jeu, l'API serveur et le simulateur public. Le simulateur n'est pas un produit séparé : c'est un sous-projet de WAI.

| Composant | Rôle | Déploiement |
|---|---|---|
| wai/src/ | Userscript WAI : collecte, enrichissement de l'interface et construction des requêtes | Livrable userscript |
| wai/supabase/functions/ | API WAI : ingestion, statut et simulation | Supabase Edge Functions |
| simulator/waar-sim/ | Interface publique du simulateur | Vercel |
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
3. L'API Supabase enrichit les données disponibles et applique les règles fixes du moteur réel de Waar.
4. L'interface Vercel affiche le résultat et compare les météos prévues par les simulations parallèles.
5. Le simulateur ne lance aucune action dans le jeu.

Le contrat des échanges est défini dans WAI-SIMULATOR-CONTRACT.md.

## Sources de vérité

- Le moteur de combat réellement utilisé par Waar est l'autorité métier.
- wai/supabase/functions/waar-simulate/ est l'implémentation serveur.
- simulator/waar-sim/ est l'implémentation publique côté navigateur.
- Les vecteurs de simulator/ et les tests associés protègent leur cohérence.
- Le preset « Moteur actuel Symfony » du laboratoire reproduit la courbe vérifiée ; les autres presets restent expérimentaux et ne sont pas des sources métier.
- GitHub, ses Issues et ses PR portent l'état partagé du code et de la documentation.

## Frontières actuelles

- Le userscript fournit les observations et la météo actuelle ; il ne recalcule pas les règles du combat.
- L'API et l'interface publique doivent conserver le même contrat et les mêmes règles fixes.
- Le laboratoire historique ne définit aucune règle publique.
- Toute modification du contrat met à jour WAI-SIMULATOR-CONTRACT.md, les tests et la CI concernés.
- Les branches et PR suivent le workflow GitHub habituel, sans répartition par fil, worker ou label d'appartenance.

## Vérifications

Les vérifications minimales sont :

- tests et build de simulator/waar-sim ;
- tests de wai ;
- vecteurs communs et tests de contrat ;
- absence de secrets et de données réelles dans le dépôt.

La CI GitHub exécute les contrôles adaptés aux chemins modifiés.
