# Décisions transversales Waar / WAI

## 2026-08-13 — WAI devient le parent du simulateur

Statut : décidé.

- Le simulateur public est un sous-projet de WAI.
- L'interface web est déployée sur Vercel.
- Les fonctions publiques côté serveur sont déployées sur Supabase.
- Le userscript WAI transmet la météo actuelle observée en JSON.
- Le simulateur réalise ses simulations parallèles pour les météos et expose un bouton de simulation.
- Les paramètres de combat ne sont pas éditables par l'utilisateur.

## 2026-08-13 — Paramètres exposés

Le simulateur conserve :

- l'armée du camp A ;
- l'armée du camp B lorsqu'elle est connue ;
- la répartition PNJ automatique lorsqu'une population est fournie ;
- la caserne, le boost et le moral du camp A ;
- la météo actuelle transmise par WAI.

Le camp B est une cible : ses paramètres privés, sa caserne, son boost et son moral ne sont pas inventés.

## 2026-08-09 — Loi du moteur de combat actuel

Statut : décidé et confirmé par les données WAI.

- g = max(r, 1/r) ;
- pertes du gagnant : k / g^1,25 ;
- pertes du perdant : k × g^0,90 ;
- k = 1,246 % ;
- plafond de pertes : 15 % ;
- récupération d'infirmerie : 90 % du coût des pertes.

Les mêmes règles sont appliquées par simulator/waar-sim et par wai/supabase/functions/waar-simulate.

## 2026-08-09 — Contrat météo

Statut : décidé.

- WAI transmet la météo actuelle lorsqu'elle est connue.
- WAI ne transmet pas les prévisions.
- Le simulateur peut comparer les météos via ses simulations parallèles.
- La recherche d'un créneau favorable reste à la charge du joueur.

## 2026-08-13 — Dépôt et collaboration

Statut : décidé.

- GitHub est la source de vérité du code et de la documentation.
- Les branches et les PR suivent le workflow GitHub habituel.
- Les anciennes répartitions par workers, juridictions et labels d'appartenance ne font plus partie du modèle du projet.
