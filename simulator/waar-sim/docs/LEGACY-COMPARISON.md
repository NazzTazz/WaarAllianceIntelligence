# Comparaison avec le simulateur de production du 7 août 2026

Référence immuable : `simulator/legacy/waar-sim/production-2026-08-07/index.html`.

- SHA-256 vérifié : `278958d67f5250881fc5e3cd60872c680a971cf550353af3b0f11243c86ce7be`.
- Les statistiques d’unités, parts PNJ et structure du PRNG ont été reconstruites ; les règles de pertes, multiplicateurs et coût d’infirmerie du moteur courant ont ensuite été corrigés d'après les sources Symfony.
- La logique est extraite de l’IIFE legacy vers des modules TypeScript testables.
- Les vecteurs canoniques `current-model-v1.json` sont exécutés sans duplication.
- Le contrat URL reste compatible pour les paramètres reconnus et ignore les paramètres inconnus ; les extensions WAI sont versionnées dans `WAI-SIMULATOR-CONTRACT.md`.
- `forecast` n’est plus interprété : cette divergence intentionnelle applique `WAI-SIMULATOR-CONTRACT.md`, qui a retiré ce paramètre.
- L’API `waar-simulate`, le simulateur public et le preset courant du Lab sont maintenus ensemble et vérifiés par les vecteurs et scénarios communs.

Les divergences avec ce snapshot sont acceptables lorsqu'elles corrigent le produit
pour suivre le moteur Symfony réel. Le snapshot demeure immuable et ne constitue
pas une spécification active.
