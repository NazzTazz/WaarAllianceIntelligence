# Simulateurs WAI

Ce dossier contient les deux interfaces de simulation et les preuves communes du
modèle de combat.

| Chemin | Statut | Rôle |
|---|---|---|
| `waar-sim/` | public | interface TypeScript déployée sur le VPS |
| `waar-lab/` | laboratoire | preset du moteur Symfony courant et variantes expérimentales |
| `vectors/` | canonique | constantes et cas déterministes partagés |
| `scenarios/` | canonique | combats reproductibles exécutés contre le public et le Lab |
| `tests/` | vérification | validation du corpus du moteur courant |
| `legacy/` | archive immuable | snapshots historiques destinés uniquement à la comparaison |

Ces simulateurs sont des composants de WAI, pas des composants de Waar. Ils
reproduisent un modèle documenté du jeu et ne dépendent ni à l'exécution ni au
build de l'accès à son moteur privé.

L'API serveur correspondante utilise `../wai/shared/simulation.js` depuis
`../wai/server/src/simulate.ts`. Une règle actuelle doit rester
cohérente sur l'API, `waar-sim`, le preset courant du Lab, les vecteurs et les
scénarios.

## Vérification

Avec Node.js 22 :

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
```

Les facteurs météo par catégorie restent une approximation documentée tant que
Waar n'expose pas le taux d'impact exact. Les autres règles du preset courant ont
été vérifiées le 2026-08-14 par consultation autorisée du moteur Symfony et des
paramètres SQL alors disponibles.

Voir `../PROJECT-BOUNDARIES.md` et `../DEVELOPMENT-WORKFLOW.md` avant toute
évolution du modèle.
