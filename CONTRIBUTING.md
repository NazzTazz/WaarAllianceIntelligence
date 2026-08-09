# Workflow des Workers

## Prendre une tâche

1. Consulter les Issues ouvertes portant son label `owner:*`.
2. Choisir la priorité la plus haute dont les dépendances sont satisfaites.
3. Travailler sur une branche dédiée et référencer l'Issue dans les commits et la PR.
4. Consigner le résultat et les vérifications dans l'Issue.
5. Ajouter `status:review` lorsque le travail attend une validation, ou fermer l'Issue lorsqu'il est terminé selon le protocole convenu.

Un changement d'état annoncé uniquement dans une conversation n'est pas partagé et ne fait pas foi.

## Contenu minimal d'une Issue

- owner / juridiction ;
- priorité ;
- objectif ;
- critères d'acceptation observables ;
- dépendances explicites ;
- documents ou contrats concernés.

## Changements transverses

Une Issue `owner:x` sert de parent logique et lie les Issues métier concernées. Les tâches métier peuvent être terminées indépendamment. L'Issue transverse n'est fermée qu'après validation de la parité, des contrats et des invariants partagés.
