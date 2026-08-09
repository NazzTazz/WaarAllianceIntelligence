# Waar Sim

Source maintenable du simulateur public du moteur actuel, destiné à `https://waar-sim.vercel.app/`.

## Commandes

```sh
npm ci
npm test
npm run build
```

Le calcul pur se trouve dans `src/engine.ts`. L’adaptateur d’interface est dans `src/main.ts` et l’hydratation du contrat WAI 1.0.0 dans `src/url.ts`.

Les tests consomment directement `../vectors/current-model-v1.json`. Le snapshot historique sous `../legacy/waar-sim/production-2026-08-07/` reste la référence immuable de comparaison.
