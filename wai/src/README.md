# Sources du userscript WAI

Le cœur Tampermonkey reste une fermeture unique sans API globale. Le gestionnaire
charge les modules distants autorisés par import ES natif ; le code administratif
et ses styles ne sont pas inclus dans le userscript commun.
Le build concatène néanmoins des sources maintenues par responsabilité, dans un
ordre explicite :

1. `config.js` — constantes et état du runtime ;
2. `domain.js` — normalisation et identification joueur/alliance ;
3. `collectors.js` — lecture des pages et création des événements ;
4. `storage-client.js` — file persistante et appels des API WAI ;
5. `ui.js` — enrichissement DOM, panneau et graphiques ;
6. `module-manager.js` — découverte, téléchargement authentifié, import et cycle de vie ;
7. `application.js` — orchestration, flush et cycle de collecte.

`../modules/admin.mjs` est un module ES autonome distribué par l’API, avec son
propre montage et ses styles. Voir [le POC et sa recette](../ADMIN-MODULE-POC.md).

La [note de design sur le chargement des modules](../MODULE-LOADING-DESIGN.md)
propose une extension après T2 ; elle ne décrit pas une extraction déjà réalisée.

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
