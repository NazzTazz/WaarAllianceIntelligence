# Transverse / Tests

Ce dossier matérialise la juridiction `owner:x` : contrats, parité, non-régression transverse, intégration et tests end-to-end.

X vérifie les composants sans corriger leur comportement à la place de WAI, SIM ou ENGINE. Toute divergence fonctionnelle devient une Issue dans la juridiction compétente.

## État de l'inventaire — 9 août 2026

Aucun ancien harnais transverse autonome, dépôt de tests X ou jeu de vecteurs X distinct n'a été retrouvé. Il n'existe donc pas de snapshot `legacy/` à archiver pour cette juridiction. Les actifs transverses disponibles sont :

- les documents canoniques à la racine : `ARCHITECTURE-WAAR.md`, `TRANSVERSE-DECISIONS.md` et `WAI-SIMULATOR-CONTRACT.md` ;
- les vecteurs du moteur actuel et leurs tests SIM introduits par la PR #11 sous `simulator/vectors/` et `simulator/tests/` ;
- l'implémentation serveur WAI et son test userscript introduits par la PR #19 sous `wai/` ;
- les snapshots de production SIM/Lab et leurs empreintes introduits par la PR #11.

Les PR #11 et #19 restent les lieux de provenance de ces imports jusqu'à leur fusion. Le présent dossier n'en conserve aucune copie : un actif métier possède un owner et une seule source Git.

## Exécution disponible

Après fusion des imports :

```sh
cd simulator
npm test

cd ../wai
npm ci
npm test
```

Ces commandes prouvent leurs composants séparément. Elles ne prouvent pas encore la parité SIM ↔ WAI ; ce chantier est suivi par #20.

Le contrat d'URL WAI → `waar-sim` reste actuellement vérifié par inspection et essais manuels. Son smoke test automatisé est suivi par #21.

## Documents

- `COVERAGE-AND-DEBT.md` : matrice des preuves, trous de couverture et plan priorisé.
- `CI-MINIMAL.md` : proposition de CI progressive, volontairement limitée.
