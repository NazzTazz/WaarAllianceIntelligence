# Vérification transverse

Ce dossier rassemble les contrôles communs entre WAI, l'API Supabase et le simulateur Vercel. Il ne constitue pas une équipe, une juridiction ou une file de tâches.

## Actifs vérifiés

- ARCHITECTURE-WAI.md ;
- TRANSVERSE-DECISIONS.md ;
- WAI-SIMULATOR-CONTRACT.md ;
- simulator/vectors/ et simulator/tests/ ;
- wai/supabase/functions/waar-simulate/ ;
- wai/test/ et simulator/waar-sim/.

## Vérification locale

cd simulator
npm test

cd ../wai
npm ci
npm test

La CI GitHub exécute les vérifications disponibles sur les changements concernés. La parité entre le navigateur, l'API et le moteur réel reste un invariant à protéger par les vecteurs communs.
