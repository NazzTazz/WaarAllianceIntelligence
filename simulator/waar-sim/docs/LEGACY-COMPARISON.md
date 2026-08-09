# Comparaison avec le simulateur de production du 7 août 2026

Référence immuable : `simulator/legacy/waar-sim/production-2026-08-07/index.html`.

- SHA-256 vérifié : `278958d67f5250881fc5e3cd60872c680a971cf550353af3b0f11243c86ce7be`.
- Les statistiques d’unités, coefficients météo, parts PNJ, PRNG, formule des pertes, plafond, variance et coût d’infirmerie sont conservés.
- La logique est extraite de l’IIFE legacy vers des modules TypeScript testables.
- Les vecteurs canoniques `current-model-v1.json` sont exécutés sans duplication.
- Le contrat URL 1.0.0 reste compatible pour tous les paramètres reconnus et ignore les paramètres inconnus.
- `forecast` n’est plus interprété : cette divergence intentionnelle applique `WAI-SIMULATOR-CONTRACT.md`, qui a retiré ce paramètre.
- L’API `waar-simulate` n’est pas modifiée; sa parité transverse relève de X.
