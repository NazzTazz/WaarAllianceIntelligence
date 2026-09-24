# Contrat WAI ↔ Simulateur

Statut : contrat versionné 1.4.0 — modèle de combat vérifié le 2026-08-14 par
consultation autorisée de sources Symfony externes.

Ce contrat lie uniquement des composants de WAI. Il n'intègre pas le moteur Waar,
ne requiert pas l'accès à son dépôt et ne crée aucune dépendance d'exécution envers
l'infrastructure du jeu. Voir `PROJECT-BOUNDARIES.md`.

## Cible

WAI ouvre le simulateur public à l’adresse https://sim.waar-tools.fr/.
L'API Fastify `POST /v1/simulate`, alimentée par `wai/shared/simulation.js`,
applique les mêmes règles de combat que cette interface. L'ancienne Edge Function
Supabase est conservée comme historique.

## Paramètres transmis

WAI peut transmettre :

- l’armée connue du camp A ;
- la cible et son dernier rapport d’espionnage ;
- les combats partagés servant à inférer la composition de la cible ;
- la population de la cible ;
- les données économiques nécessaires à l’estimation de rentabilité ;
- le moral réel du camp A, son boost actif et le multiplicateur exact de sa caserne ;
- la météo actuelle observée par l’userscript WAI (`weather`).

Les paramètres de moteur ne sont pas transmis par WAI et ne sont pas configurables :

- statistiques des unités ;
- multiplicateurs d’événement actuellement actifs ;
- courbe de pertes ;
- multiplicateur de pertes du défenseur ;
- coût d’infirmerie ;
- facteurs météo.

## Moteur API

L’API reçoit la météo actuelle observée par WAI dans chaque requête. Elle applique ce climat à l’attaque et à la défense, puis renvoie la valeur retenue dans `simulation.weather`. Si le champ est absent ou inconnu, elle utilise `clear` par défaut.

La composition du camp B est exclusivement inférée à partir des pertes de ses rapports de combat accessibles. Les rapports sont associés par identifiant de joueur et, lorsque celui-ci manque pour un adversaire non-joueur, par son nom normalisé. En l’absence de perte exploitable, l’API renvoie une composition inconnue et aucune simulation : elle ne fabrique plus de composition-type. Son moral catégoriel est appliqué lorsqu’il figure dans le rapport d’espionnage ; sa caserne et son boost privés ne sont pas inventés. Les constantes fixes du moteur s’appliquent de façon identique au simulateur public.

Le mode historique `defender_mode: "npc"` ne sélectionne plus de composition prédéfinie et ne qualifie plus une estimation d’exacte. Pour compatibilité, `defender_population` peut encore remplacer la population du renseignement stocké, mais la composition reste inférée des rapports de combat selon les mêmes règles que toute autre cible.

Chaque résultat inclut également `simulation.worst_case` et `simulation.best_case`. Ils conservent la même composition et les mêmes modificateurs observés que la simulation, mais évaluent respectivement la défense adverse avec un moral fixé à `1.10` et `0.90`.

Le snapshot d’armée conserve `moral` avec sa valeur réelle (normalement 90–110), `boosted`, `barracks_level` et `barracks_multiplier`. Le score `attaque` observé est une donnée de contrôle : les effectifs et modificateurs connus restent la source du calcul.

La fonction accepte jusqu’à cent requêtes `{ attacker_id, target_id, viewed_report_id?, defender_mode?, defender_population? }` dans une enveloppe portant notamment `weather`. Elle renvoie une entrée par clé de requête et conserve l’authentification par jeton de collecteur.

## Compatibilité

Les champs d’intelligence, d’inférence, de rentabilité et de notification de rapport restent disponibles. Les anciens champs décrivant des exposants ou des paramètres configurables ne font plus partie du modèle renvoyé.

Les changements de contrat sont additifs ou documentés par cette version 1.4.0.

Toute évolution suit la procédure transverse de `DEVELOPMENT-WORKFLOW.md` : mise à
jour atomique du producteur, des consommateurs, des vecteurs, des scénarios et des
tests de compatibilité. Un changement de forme incompatible incrémente la version
du contrat au lieu d'être interprété silencieusement.
