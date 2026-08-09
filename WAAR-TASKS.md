# WAAR-TASKS — archive de migration

Depuis le 9 août 2026, ce fichier n'est plus le registre vivant du projet Waar.

## Source de vérité actuelle

- Les tâches et leur état vivent exclusivement dans les Issues GitHub.
- Les owners sont matérialisés par `owner:wai`, `owner:engine`, `owner:sim` ou `owner:x`.
- Les priorités sont matérialisées par `priority:p0` à `priority:p3`.
- Les blocages et reviews utilisent `status:blocked` et `status:review`.
- Les résultats sont consignés dans l'Issue et reliés aux commits ou PR correspondants.

Les anciennes releases Library `WAAR-TASKS-v*.md` restent des archives de la période antérieure. Elles ne doivent plus être consultées pour déterminer l'état courant d'une tâche.

## Directive de migration des Workers

À sa prochaine prise en charge, chaque Worker doit ouvrir ou utiliser une Issue portant son label `owner:*` pour migrer dans ce repository la codebase de sa juridiction :

- **WAI** : userscript, API, ingest, stockage/renseignement, `waar-simulate`, tests et fichiers de production traçables ;
- **SIM** : `waar-sim`, `waar-lab`, sources React disponibles, preset legacy, vecteurs communs, tests et builds ;
- **ENGINE** : sources du futur moteur et outils associés dès qu'ils existent ; les décisions purement conceptuelles restent documentées ;
- **X** : contrats, tests de parité, non-régression, intégration et end-to-end.

Le Worker doit importer l'état fonctionnel le plus récent, puis refactorer le code monolithique lorsque cela est nécessaire pour obtenir une base maintenable et testable. Le refactor doit préserver le comportement et rester vérifiable face à la version antérieure.

Tout monolithe remplacé est archivé comme legacy immuable, avec sa provenance et son lien vers la version de production correspondante. Il ne reste pas maintenu comme branche fonctionnelle parallèle.

Les secrets, jetons réels, fichiers `.env`, dépendances installées et artefacts temporaires ne sont jamais commités. Les commits, branches, PR, tags et Releases assurent désormais l'historique des sources et des livrables.

Cette section constitue une directive de migration, pas un registre d'état. La progression, les blocages, la review et le résultat de chaque import vivent exclusivement dans les Issues GitHub.

L'ancienne tâche `WAI-001` est migrée dans une Issue GitHub. Son état ne doit pas être dupliqué ici.
