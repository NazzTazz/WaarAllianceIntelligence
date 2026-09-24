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
5. `activation.js` — activation par MP, reprise et preuve ;
6. `ui.js` — enrichissement des rapports et actions d'estimation des cibles ;
7. `ui-stats.js` — mini graphiques du panneau et composition de l'armée ;
8. `ui-panel.js` — état de connexion et panneau WAI ;
9. `ui-styles.js` — styles de l'interface injectée ;
10. `module-manager.js` — découverte administrative, transport vérifié et import ;
11. `view-loader.js` — découverte des modules de menu et chargement à l'ouverture ;
12. `application.js` — orchestration, flush et cycle de collecte.

`../modules/admin.mjs` est un module ES autonome distribué par l’API, avec son
propre montage et ses styles. Voir [le POC et sa recette](../ADMIN-MODULE-POC.md).
`../modules/stats.mjs` contient la vue d'historique chargée à la demande. Son
contrat et ses limites sont décrits dans [DYNAMIC-STATS.md](../DYNAMIC-STATS.md).
`../modules/estimate.mjs` contient l'estimation d'armée adverse. Son code est
téléchargé à l'ouverture ; il ne reçoit aucun credential et n'ouvre le simulateur
externe qu'avec une URL sans paramètres.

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
