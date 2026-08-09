# Simulateurs Waar

Ce dossier matérialise la juridiction `owner:sim` dans Git.

- `legacy/waar-sim/production-2026-08-07/` : snapshot autonome du simulateur du moteur actuel servi par `waar-sim.vercel.app`.
- `legacy/waar-lab/production-2026-08-09/` : bundle statique du Lab corrigé servi par `waar-lab.vercel.app`.
- `legacy/historical/waar-replica-lab/` : trois prototypes antérieurs conservés uniquement comme références immuables.
- `vectors/` : vecteurs communs du modèle actuel canonique.
- `tests/` : vérification autonome de ces vecteurs.
- `docs/` : provenance, limites de reconstruction et plan de remboursement de la dette.

Le legacy est une référence de comparaison, pas une seconde codebase active. Il ne reçoit aucune évolution fonctionnelle.

## Vérification

Avec Node.js 20 ou supérieur :

```sh
cd simulator
npm test
```

Les bundles peuvent être servis par n'importe quel serveur HTTP statique depuis leur dossier respectif. `waar-sim/index.html` est autonome ; le Lab requiert de conserver son arborescence `_next/static/chunks`.

## Frontières

L'API WAI `waar-simulate` appartient à `owner:wai` et n'est volontairement pas copiée ici. La parité transverse relève de `owner:x`.
