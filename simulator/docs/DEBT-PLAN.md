# Plan priorisé de remboursement de la dette

## P1 — Restaurer une source maintenable du Lab

Reconstruire les composants React/TypeScript à partir du comportement observable et du bundle archivé, sans modifier les règles. Comparer systématiquement le résultat au snapshot legacy et couvrir presets, matrices, ExtraBall, Monte-Carlo, comparaison A/B et import/export.

Livrables attendus : projet reproductible, dépendances verrouillées, tests unitaires et parcours de non-régression, procédure de build, rattachement du déploiement à un commit.

## P1 — Extraire le moteur actuel de `waar-sim`

Séparer le modèle pur de l'interface HTML tout en conservant strictement les URL WAI, les résultats, le mode PNJ, la météo et Monte-Carlo. Utiliser les vecteurs versionnés comme garde-fou et comparer l'application reconstruite au snapshot de production.

Livrables attendus : module de calcul testable, interface construite de manière reproductible, tests du contrat d'URL et traçabilité déploiement ↔ commit.

## P2 — Formaliser les scénarios reproductibles

Versionner un schéma de snapshot complet comprenant moteur, armées, météo, graine, itérations et résultat attendu. Ajouter validation et migration explicites ; ne pas confondre configuration moteur et scénario.

## P2 — Automatiser la comparaison au legacy

Ajouter un harnais exécutant les mêmes vecteurs contre le module reconstruit et, lorsque possible, contre les deux interfaces. L'intégration end-to-end et la conclusion de parité restent sous `owner:x`.

## P3 — Retirer les vestiges de production

Après reconstruction validée et traçable, archiver ou retirer les déploiements obsolètes, notamment `waar-replica-lab`, sans supprimer les snapshots Git immuables.

Les chantiers P1/P2 non triviaux sont suivis par des Issues SIM dédiées liées à l'Issue d'import.
