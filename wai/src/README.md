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
8. `ui-army-ledger.js` — bilan des points par unité avant le recrutement ;
9. `ui-panel.js` — état de connexion et panneau WAI ;
10. `ui-styles.js` — styles de l'interface injectée ;
11. `module-manager.js` — découverte administrative, transport vérifié et import ;
12. `view-loader.js` — découverte des modules de menu et chargement à l'ouverture ;
13. `application.js` — orchestration, flush et cycle de collecte.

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

## Bilan armée

Sur `/armee`, le bilan est inséré juste avant le formulaire d’achat. Chaque type
d’unité possède une ligne attaque et une ligne défense : brut, variation caserne,
variation moral, variation météo, boost et total. Les variations successives sont
additives dans le tableau et appliquées au sous-total précédent. La caserne ne
concerne que l’attaque. Les constantes sont injectées au build depuis
`wai/shared/simulation.js`, sans modifier les règles de combat.

La référence est le modèle documenté le 14/08/2026 dans
[TRANSVERSE-DECISIONS.md](../../TRANSVERSE-DECISIONS.md). Les facteurs météo restent
estimés, jamais présentés comme des coefficients actuels vérifiés. Les totaux
globaux sont tronqués ; le rapprochement affiche l’arrondi, les scores observés
Waar et l’écart. Une donnée manquante produit « Inconnu ». Les effectifs, le moral,
le boost et les scores sont relus dans la page ; caserne et météo viennent du
contexte publié par le collecteur. Les mutations DOM et la collecte rafraîchissent
le bilan sans dupliquer le bloc ni modifier le recrutement.
