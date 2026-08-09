# Simulateurs Waar

Ce dossier matérialise la juridiction `owner:sim` dans Git.

- `waar-sim/` : source TypeScript maintenue du simulateur public du moteur actuel ;
- `waar-lab/` : source React/TypeScript maintenue de Waar Engine Lab ;
- `legacy/waar-sim/production-2026-08-07/` : snapshot autonome du simulateur du moteur actuel servi par `waar-sim.vercel.app` ;
- `legacy/waar-lab/production-2026-08-09/` : bundle statique du Lab corrigé servi par `waar-lab.vercel.app` ;
- `legacy/historical/waar-replica-lab/` : trois prototypes antérieurs conservés uniquement comme références immuables ;
- `vectors/` : vecteurs communs du modèle actuel canonique ;
- `scenarios/` : configurations moteur séparées, scénarios reproductibles et harnais commun aux deux simulateurs ;
- `tests/` : vérification autonome de ces vecteurs ;
- `docs/` : provenance, limites de reconstruction et plan de remboursement de la dette.

Le legacy est une référence de comparaison, pas une seconde codebase active. Il ne reçoit aucune évolution fonctionnelle.

## Vérification du legacy et des vecteurs

Avec Node.js 20 ou supérieur :

```sh
cd simulator
npm test
```

## Vérification et build des applications

```sh
cd simulator/waar-sim
npm ci
npm test
npm run build
npm run test:scenarios

cd ../waar-lab
npm ci
npm run check
```

Les builds statiques sont produits sous leurs dossiers `dist/` et ne sont pas commités. Les bundles legacy peuvent être servis par n'importe quel serveur HTTP statique depuis leur dossier respectif. Le snapshot historique du Lab requiert son arborescence `_next/static/chunks`.

## Frontières

L'API WAI `waar-simulate` appartient à `owner:wai` et n'est volontairement pas copiée ici. La parité transverse relève de `owner:x`.
