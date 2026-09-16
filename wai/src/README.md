# Sources du userscript WAI

Le runtime Tampermonkey reste une fermeture unique afin de ne pas exposer d'API
globale ni dépendre du support des modules ES par le gestionnaire de userscripts.
Le build concatène néanmoins des sources maintenues par responsabilité, dans un
ordre explicite :

1. `config.js` — constantes et état du runtime ;
2. `domain.js` — normalisation et identification joueur/alliance ;
3. `collectors.js` — lecture des pages et création des événements ;
4. `storage-client.js` — file persistante et appels des API WAI ;
5. `ui.js` — enrichissement DOM, panneau et graphiques ;
6. `admin-module.js` — vue minimale du module d’administration POC ;
7. `module-manager.js` — découverte serveur, compatibilité et cycle de vie ;
8. `application.js` — orchestration, flush et cycle de collecte.

`npm run build` assemble ces fragments avec `userscript.meta.js` dans
`waar-wai-collector.user.js`. `npm run build:check` échoue si le livrable a été
modifié à la main. Aucun credential n'est embarqué : un token individuel fourni
par l'opérateur peut être vérifié puis importé via le bouton de secours du panneau
WAI. Le parcours normal utilise automatiquement le MP. Voir [DISTRIBUTION.md](../DISTRIBUTION.md).

## Procédure obligatoire

```bash
# modifier src/userscript.meta.js ou src/runtime/*.js
npm run build
npm run check
npm test
```

Les sources et l'artefact régénéré sont committés ensemble. Une correction
appliquée uniquement dans `waar-wai-collector.user.js` sera écrasée au prochain
build et doit être refusée en review.
