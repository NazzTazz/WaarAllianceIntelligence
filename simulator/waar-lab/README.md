# Waar Lab

Laboratoire de comparaison du simulateur WAI.

Cette application n'est pas la surface publique du produit. Son preset « Moteur actuel Symfony » reproduit la courbe de pertes vérifiée dans le vrai moteur ; les autres presets restent expérimentaux et servent à explorer des variantes.

## Développement

Node.js 22 pour reproduire la CI :

```sh
cd simulator/waar-lab
npm ci
npm run dev
```

## Vérification et build

```sh
npm test
npm run build
# ou les deux :
npm run check
```

Le build statique est produit dans `dist/`. Toute modification du preset Symfony doit rester couverte par les vecteurs communs et cohérente avec le simulateur public.

`dist/` est une sortie locale non committée. Les presets expérimentaux peuvent
évoluer sans modifier le contrat public, mais leur libellé ne doit jamais laisser
croire qu'ils décrivent le moteur courant.
