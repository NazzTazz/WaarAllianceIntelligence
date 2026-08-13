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

## 2026-08-14 — Loi du moteur de combat actuel

Statut : confirmé dans `ArmeeService`, `CombatService`, `AllianceService` et les paramètres SQL du moteur Symfony.

- attaque : somme des attaques unitaires × météo × moral × caserne × boost ;
- défense : somme des défenses unitaires × météo × moral × boost ;
- caserne : `1,03 + niveau × 0,005` (ou `1` sans alliance) ;
- ratio de pertes `r ≤ 1` : `r × 0,022 / 1,7` ;
- ratio de pertes `r > 1` : `min(-1/(r+7) + 0,147 ; 0,07) / 1,7` ;
- plafond effectif de pertes : `0,07 / 1,7`, soit environ 4,118 % ;
- arrondi unitaire : tirage entier entre le plancher et le plafond de `perte × 1000`, puis choix du plancher ou plafond de la perte comme dans `calculateUnitLoss` ;
- soin d'infirmerie : coût d'achat divisé par `1,1`, puis tronqué (remise de 10 % dans `InfirmerieService`).

Les multiplicateurs d'événement attaque, défense et pertes du défenseur valent actuellement `1` dans le dump SQL de production. Ils ne sont pas assimilés à des constantes historiques.

Les mêmes règles sont appliquées par simulator/waar-sim et par wai/supabase/functions/waar-simulate.

## 2026-08-09 — Contrat météo

Statut : décidé.

- WAI transmet la météo actuelle lorsqu'elle est connue.
- WAI ne transmet pas les prévisions.
- Le simulateur peut comparer les météos via ses simulations parallèles.
- Le libellé météo public ne révèle pas le taux d'impact exact stocké côté serveur. Les facteurs par catégorie restent donc une estimation documentée (0,75 pour une météo sévère, 0,875 pour une météo modérée).
- La recherche d'un créneau favorable reste à la charge du joueur.

## 2026-08-13 — Dépôt et collaboration

Statut : décidé.

- GitHub est la source de vérité du code et de la documentation.
- Les branches et les PR suivent le workflow GitHub habituel.
- Les anciennes répartitions par workers, juridictions et labels d'appartenance ne font plus partie du modèle du projet.
