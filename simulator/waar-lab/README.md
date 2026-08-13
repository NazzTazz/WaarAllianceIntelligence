# Waar Lab

Laboratoire de comparaison du simulateur WAI.

Cette application n'est pas la surface publique du produit. Son preset « Moteur actuel Symfony » reproduit la courbe de pertes vérifiée dans le vrai moteur ; les autres presets restent expérimentaux et servent à explorer des variantes.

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

Le build statique est produit dans `dist/`. Toute modification du preset Symfony doit rester couverte par les vecteurs communs et cohérente avec le simulateur public.
