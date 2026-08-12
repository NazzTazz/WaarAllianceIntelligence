# Waar Lab

Laboratoire historique de comparaison, conservé comme archive de travail du simulateur WAI.

Cette application n'est pas la surface publique du produit et ne définit pas les règles de combat. Les snapshots et presets historiques servent uniquement à comprendre les écarts avec simulator/waar-sim.

## Développement

Node.js 20 ou supérieur :

cd simulator/waar-lab
npm ci
npm run dev

## Vérification et build

npm run check

Le build statique est produit dans dist/. Les évolutions fonctionnelles doivent viser le simulateur public et son contrat WAI, pas cette archive.
