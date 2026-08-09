# Waar Engine Lab

Source maintenable du laboratoire de simulation Waar. Cette application React/TypeScript reconstruit le bundle de production archivé sous `../legacy/waar-lab/production-2026-08-09/` sans modifier ce snapshot.

## Développement

Node.js 20 ou supérieur :

```sh
cd simulator/waar-lab
npm ci
npm run dev
```

## Vérification et build

```sh
npm run check
```

Le build statique est produit dans `dist/`. Le dossier est ignoré par Git : un déploiement doit toujours partir d’un commit identifié et exécuter `npm ci && npm run build`.

## Structure

- `src/model.ts` : moteur pur, RNG et Monte-Carlo reproductible ;
- `src/presets.ts` : trois presets explicitement expérimentaux, dont le preset legacy canonique ;
- `src/App.tsx` : interface, comparaison A/B et import/export de configurations ;
- `tests/` : vecteurs canoniques, reproductibilité et migration de l’ancien exposant unique ;
- `docs/LEGACY-COMPARISON.md` : correspondance avec le snapshot immuable.

La présence d’un preset dans le Lab ne canonise aucune règle de gameplay. `waar-simulate` appartient à `owner:wai` et n’est pas importé ici.
