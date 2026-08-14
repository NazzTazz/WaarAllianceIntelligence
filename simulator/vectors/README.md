# Corpus canonique du moteur actuel

`current-model-v1.json` décrit le modèle actuel version 1. Le champ `version` reste donc à `1`; `schemaVersion` versionne indépendamment la structure du fichier.

## Schéma 2

- `model` expose toutes les constantes partagées, dont la variance et le diviseur de remise de l’infirmerie.
- `cases` conserve sans modification les vecteurs historiques de taux par ratio.
- `combatCases` ajoute des scénarios complets et déterministes : armées, météo, multiplicateurs, graine, coûts unitaires et résultats attendus.
- Les pertes sont des nombres d’unités après arrondi ; les coûts théoriques d’infirmerie tronquent le coût des unités perdues divisé par `model.infirmaryDiscountDivisor`.

Les consommateurs doivent refuser une `schemaVersion` inconnue au lieu d’interpréter silencieusement une structure future. Une évolution du modèle de combat crée un nouveau corpus `current-model-vN.json`; une extension structurelle rétrocompatible incrémente seulement `schemaVersion`.

## Consommateurs et évolution

Le test racine `simulator/tests/current-model-vectors.test.mjs`, le simulateur
public, l'API WAI et le preset courant du Lab doivent rester cohérents avec ce
corpus. Toute évolution vérifie au moins une victoire et une défaite, puis suit la
procédure de `DEVELOPMENT-WORKFLOW.md`. Les snapshots legacy ne remplacent jamais
ces vecteurs comme source du comportement courant.
