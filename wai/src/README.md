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

## Bilan armée dynamique

`../modules/army-ledger.mjs` est un module contextuel ES téléchargé depuis l’API,
vérifié par SHA-256 et monté par le chargeur générique déjà distribué. Son code,
ses styles et ses calculs restent hors du userscript commun ; aucune release
Tampermonkey n’est nécessaire pour le mettre à jour. Le catalogue schema 3
annonce `wai-army-ledger` ; schema 2 reste inchangé.

Sur `/armee`, il insère le bilan sous le formulaire d’achat/recrutement et
au-dessus de la répartition d’armée existante, avec quatre colonnes de types :
Soldat, Lancier, Archer et Chevalier. Chaque colonne se divise en Attaque et
Défense, côte à côte. Le bilan se lit de haut en bas : brut, caserne, moral,
influence météo estimée, puis Totaux. Les effectifs figurent dans les en-têtes.
Les lignes d’influence portent les libellés « Caserne », « Moral » et « Météo » ;
les zéros sont affichés par un tiret gris. Le boost est ignoré dans ce bilan
et le tableau de rapprochement est supprimé. La caserne ne
concerne que l’attaque. Les constantes canoniques sont fournies par l’API
`/v1/modules/wai-army-ledger/api/context`, avec la dernière observation de caserne
du joueur dans son scope d’alliance courant. Les autres valeurs sont relues dans
le DOM visible ; aucune action de jeu n’est exécutée. Les données inconnues ne
sont pas remplacées par des valeurs neutres.

Les coefficients météo viennent du modèle partagé, identiques à ceux de
`simulator/waar-sim/src/model.ts` (0,75 sévère, 0,875 modéré, 1 sans pénalité),
avec un impact limité au type d’unité concerné. Si le libellé météo est absent
sur la page armée, le module compare les contrats météo aux scores natifs
d’attaque et de défense (en tenant compte du boost uniquement pour cette
comparaison). Si leurs coefficients fixes ne concordent pas, il estime un
facteur continu par type en intersectant les intervalles compatibles avec
les deux scores tronqués. Une pénalité retenue doit reproduire à la fois
l’attaque et la défense affichées. Un libellé météo connu borne le type touché
mais n’impose plus son ancien coefficient estimé. Il affiche, pour chaque type, une influence seulement si toutes les
solutions compatibles donnent le même facteur, ou si sa contribution est nulle.
Il ne choisit jamais arbitrairement un nom de météo ; un score incompatible
ou une influence ambiguë reste inconnu. Aucune règle de combat du
simulateur n’est modifiée : l’exclusion du boost concerne seulement ce bilan.

Le modèle est celui documenté le 14/08/2026 dans
[TRANSVERSE-DECISIONS.md](../../TRANSVERSE-DECISIONS.md) ; les coefficients météo
restent estimés. Les variations sont appliquées au sous-total précédent ;
les totaux par type conservent leur précision d’affichage.
Le module observe les mutations, relit son contexte toutes les 30 secondes sur
la page armée et retire bloc, styles, timer et observateur à sa désactivation.

Le cœur distribué conserve son bloc de composition immédiatement après le
formulaire. Le module monte donc son bilan au début de ce bloc, avant le
graphique, pour éviter un conflit de placement entre les deux observateurs.
Si la composition n’est pas encore montée, le bilan s’insère provisoirement
après le formulaire puis rejoint le bloc de composition dès son apparition.

Le bilan est présenté sans cadre ni marge intérieure, sous le titre « Bilan des
points ». Ce titre et « Composition de l’armée » sont alignés à gauche et
commandent chacun leur bloc via un bouton avec chevron, `aria-expanded` et
`aria-controls`. Leur état est mémorisé indépendamment dans le localStorage
du navigateur, avec une clé par joueur ; seuls deux booléens y sont stockés.
Les changements d’effectifs et les rechargements du module conservent les choix.
Le module restaure le titre et la carte de composition natifs à sa désactivation.

La légende de composition affiche pour chaque type son investissement théorique
en or (effectif × coût unitaire du modèle canonique). La ligne suivante donne
entre parenthèses sa part de l’investissement total en or. Ce pourcentage est
distinct de la part des effectifs. Une armée vide affiche 0 or et 0 %.

Le taux continu affiché est une inférence issue des observations de la page,
pas une nouvelle constante vérifiée du moteur. Les coefficients canoniques de
sim restent inchangés ; le bilan affiche explicitement le taux estimé lorsqu’un
seul type touché est identifié.

Les points sont affichés avec deux décimales et une réserve de largeur fixe
pour la partie décimale afin d’aligner les unités, même lorsque les influences
sont écrites plus petit. « Points bruts » et « Totaux » gardent leur taille ;
« Caserne », « Moral » et « Météo » ainsi que leurs valeurs sont réduits. Les
bonus sont en vert foncé, les malus en rouge vif et les zéros restent en tirets
gris. Les lignes du corps n’ont pas de séparation horizontale ; la barre
supérieure de « Totaux » sert de barre d’addition.

Contrôle de conformité ponctuel, vérifié le 2026-10-15 contre le checkout
Waar Symfony `8d6ec72f49c5f8ae5ff8ba39c35ebdb3154fa29c` consulté avec
autorisation : la météo multiplie les points du seul type touché, la caserne
multiplie l’attaque seule, puis le moral intervient sur les deux scores.
Les scores globaux sont convertis en entiers en fin de calcul ; les sous-totaux
du bilan conservent leurs décimales. L’intensité météo est variable ; le taux
affiché par WAI reste inféré depuis la page. Ce contrôle porte sur le code
local, sans vérification des paramètres actifs en production ni modification
des règles canoniques. Aucune source privée n’est intégrée au dépôt.
