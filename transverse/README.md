# Vérification transverse

Ce dossier documente les contrôles communs entre le userscript WAI, l'API
Supabase, le simulateur public et le Lab. Il ne constitue ni une équipe, ni une
juridiction, ni une file de tâches.

## Invariants protégés

- WAI reste indépendant du code, de l'infrastructure et du dépôt privé de Waar ;
- les règles externes portent un niveau de preuve et une date de vérification ;
- API, public et preset courant du Lab appliquent les mêmes règles ;
- les vecteurs et scénarios communs couvrent victoire et défaite ;
- le userscript généré correspond exactement à ses sources modulaires ;
- le contrat WAI ↔ simulateur reste versionné et testé ;
- migrations et snapshots historiques demeurent reproductibles et immuables.

## Vérification locale

```bash
cd simulator
npm test

cd waar-sim
npm ci
npm test
npm run test:scenarios
npm run build

cd ../waar-lab
npm ci
npm run check

cd ../../wai
npm ci
npm run build
npm run check
npm test
```

Voir `CI-MINIMAL.md` pour les workflows automatisés,
`COVERAGE-AND-DEBT.md` pour les limites actives et
`../PROJECT-BOUNDARIES.md` et `../DEVELOPMENT-WORKFLOW.md` pour les procédures
normatives.
