# Contrat WAI ↔ Simulateur

Statut : contrat versionné 1.1.0 — moteur Waar fixe.

## Cible

WAI ouvre le simulateur public à l’adresse https://waar-sim.vercel.app/.
L’API Supabase `waar-simulate` applique les mêmes règles de combat que cette interface.

## Paramètres transmis

WAI peut transmettre :

- l’armée connue du camp A ;
- la cible et son dernier rapport d’espionnage ;
- les combats partagés servant à inférer la composition de la cible ;
- la population de la cible ;
- les données économiques nécessaires à l’estimation de rentabilité.

Les paramètres de moteur ne sont pas transmis par WAI et ne sont pas configurables :

- statistiques des unités ;
- moral fixe des événements ;
- courbe de pertes ;
- multiplicateur de pertes du défenseur ;
- coût d’infirmerie ;
- facteurs météo.

## Moteur API

L’API utilise une météo neutre pour sa résolution ponctuelle actuelle. Elle renvoie la météo utilisée dans `simulation.weather`.

La composition du camp B reste une inférence à partir des rapports de combat. Ses paramètres privés ne sont pas inventés ; les constantes fixes du moteur s’appliquent de façon identique au simulateur public.

La fonction accepte jusqu’à cent requêtes `{ attacker_id, target_id, viewed_report_id? }` et renvoie une entrée par clé de requête. Elle conserve l’authentification par jeton de collecteur.

## Compatibilité

Les champs d’intelligence, d’inférence, de rentabilité et de notification de rapport restent disponibles. Les anciens champs décrivant des exposants ou des paramètres configurables ne font plus partie du modèle renvoyé.

Les changements de contrat sont additifs ou documentés par cette version 1.1.0.
