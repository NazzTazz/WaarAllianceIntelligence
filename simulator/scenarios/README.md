# Scénarios reproductibles SIM

Le catalogue sépare volontairement les **configurations moteur** (`engines-v1.json`) des **situations de combat** (`scenarios-v1.json`). Un scénario contient les armées, la météo, la graine, le nombre d’itérations et les résultats attendus pour chaque configuration référencée.

## Exécution

Après `npm ci` dans `simulator/waar-sim` :

```sh
npm run test:scenarios
```

Cette commande unique valide la structure puis exécute directement les modules reconstruits de `waar-sim` et `waar-lab`. Les scénarios v1 couvrent une victoire et une défaite de l’attaquant sous météo claire.

## Validation et migration

- `schemaVersion` versionne la forme de chaque catalogue ; une version inconnue est refusée.
- `version` versionne son contenu ; `engineConfigVersion` lie explicitement les scénarios aux configurations moteur.
- Les identifiants moteur et scénario sont uniques ; les quatre effectifs doivent être des entiers positifs ou nuls, la météo doit être connue, la graine non vide et les itérations comprises entre 100 et 10 000.
- Une modification rétrocompatible du contenu incrémente `version`. Une modification de structure ajoute un validateur/migrateur explicite avant d’incrémenter `schemaVersion`.
- Les résultats attendus ne sont jamais recopiés d’un moteur à l’autre : chaque adaptateur conserve la sémantique du snapshot qu’il reconstruit.
