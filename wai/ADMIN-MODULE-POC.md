# POC du gestionnaire de modules WAI — tranche 1

Statut : décision technique et preuve reproductible de la tranche 1 de l’issue
[#131](https://github.com/NazzTazz/WaarAllianceIntelligence/issues/131).
Ce POC ne crée aucun endpoint de mutation administrative. Les contrats métier,
le stockage des rôles et les écrans complets appartiennent à la tranche 2.

## Décision

Le module `wai-admin` est une source séparée, assemblée de manière reproductible
dans le userscript WAI commun. Le cœur contient un registre fermé de modules et
n’active une entrée qu’après `GET /v1/modules`, avec le Bearer de l’installation.
Le serveur dérive l’identité depuis le hash du credential et ses scopes actifs ;
aucun ID ou rôle envoyé par le navigateur ne participe à la décision.

Pour le POC, l’habilitation serveur vient de
`WAI_ADMIN_MODULE_ENTITLEMENTS`, au format
`<player_id>:administrator,<player_id>:maintainer`. La variable est vide par
défaut. Elle est une bascule opérateur temporaire : la tranche 2 la remplacera
par les rôles PostgreSQL, leur bootstrap audité et les contrôles de chaque
endpoint. Un credential actif rattaché à plusieurs joueurs ne reçoit aucun
module, même si l’un des joueurs figure dans cette variable.

Le code livré et le droit de l’exécuter sont volontairement distincts. Le code
du module peut être présent dans le userscript ou un cache navigateur ; cela ne
confère aucune capacité. La découverte et, à partir de la tranche 2, chaque
lecture ou mutation privilégiée sont autorisées séparément par le serveur.

## Solutions comparées

| Mécanisme | Résultat dans le contexte WAI |
|---|---|
| `@require` Tampermonkey | Refusé : la ressource est chargée et exécutée avant le userscript, donc avant toute découverte authentifiée. SRI protège l’intégrité mais ne rend pas le chargement conditionnel. |
| `@resource` puis exécution | Refusé pour le POC : la ressource est préchargée pour tous. Son exécution dynamique demanderait ensuite un import de `blob:`/URL d’extension ou un pont de contexte dont la compatibilité Chrome/Firefox et CSP resterait à prouver. |
| `import()` depuis l’origine statique | Refusé : l’import est bien conditionnel, mais son chargement dépend du CORS et du contexte d’exécution. Le monde principal subit la CSP de Waar ; le monde isolé d’une extension refuse les scripts externes avec sa CSP. Il introduirait aussi du code exécutable distant hors de l’artefact publié. |
| Registre fermé assemblé au build | Retenu : même userscript pour tous, origine maîtrisée par la publication WAI, pas de code distant, pas d’`eval`, versions vérifiables et rollback par release. Seul le module désigné par la réponse authentifiée est monté. |

Références consultées le 16 septembre 2026 : documentation Tampermonkey sur
[`@require`](https://www.tampermonkey.net/documentation.php?q=externals),
[`@sandbox`](https://www.tampermonkey.net/documentation.php?q=sandbox),
[`@connect`](https://www.tampermonkey.net/documentation.php?q=connect) et
[`GM.xmlHttpRequest`](https://www.tampermonkey.net/documentation.php?q=GM_xmlhttpRequest),
documentation MDN de
[`import()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import),
et documentation Chrome sur la
[CSP des content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#isolated_world).

## Contrats versionnés

Le cœur utilise le contrat hôte `1`. Le module POC est
`wai-admin@0.1.0-poc.1`. La découverte répond sans cache partagé :

```json
{
  "ok": true,
  "schema_version": 1,
  "host_contract_version": 1,
  "modules": [
    {
      "id": "wai-admin",
      "version": "0.1.0-poc.1",
      "host_contract_version": 1,
      "role": "maintainer"
    }
  ]
}
```

Un joueur ordinaire ou un credential partagé reçoit `modules: []`. Un Bearer
inconnu ou révoqué reçoit `401`. Une version, un module ou un rôle inconnu est
refusé côté client et déclenche le démontage de la surface existante.

L’interface remise au module contient uniquement : version du contrat, racine
DOM dédiée, `AbortSignal`, ID du joueur courant, libellé de rôle et la capacité
fermée `getProof()`. Cette capacité appelle uniquement
`GET /v1/modules/wai-admin/poc` ; ce n’est pas un proxy d’URL ou de méthode.
L’interface ne contient ni Bearer, ni primitive réseau générique, ni stockage GM,
ni pont vers la page. Le rôle affiché n’est pas une autorisation d’endpoint.
Le module ne termine son montage qu’après une preuve privilégiée fraîche. Un
joueur ordinaire, une identité partagée ou une habilitation retirée reçoit `403`
sur cet endpoint, y compris si le code du module est déjà disponible.

## Cycle de vie et révocation

Le gestionnaire redécouvre les modules toutes les 30 secondes et au retour au
premier plan. Il démonte la vue et annule son signal lorsque l’habilitation
disparaît, que le credential est refusé, que le réseau échoue, que le contrat est
incompatible ou que le compte change. Les réponses d’une génération ou d’un
compte antérieur sont ignorées. Un échec du module ne bloque ni la collecte, ni
les statistiques, ni le simulateur WAI.

Les requêtes de découverte utilisent `redirect: "error"`, n’envoient pas les
cookies de page et vérifient l’URL finale. Le Bearer reste dans l’en-tête des
deux routes fixes sous `https://api.waar-tools.fr/v1/modules` ; il n’apparaît ni
dans l’URL, ni dans le DOM, ni dans l’objet hôte du module.

## Publication et rollback

`wai/src/runtime/admin-module.js` et `module-manager.js` sont des sources
maintenues. `npm run build` les assemble avec le cœur et régénère le userscript.
Le couple module/contrat est donc rattaché au SHA et à la version du userscript.
Le rollback republie une release antérieure complète ; il ne mélange pas un
module ancien avec un cœur récent. Aucun module n’est téléchargé depuis une URL
retournée par le serveur.

## Preuves reproductibles

```bash
cd wai
npm ci
npm run build
npm run check
npm test

cd server
npm ci
npm run check
```

Les tests couvrent joueur ordinaire, administrateur, mainteneur, credential
partagé, credential révoqué, retrait d’habilitation, réseau interrompu, contrat
incompatible, refus privilégié entre découverte et montage, nettoyage et réponse
tardive après changement de compte. Les essais manuels Tampermonkey doivent être
consignés avec les versions exactes de
Chrome, Firefox et Tampermonkey ; une page locale sans CSP ne vaut pas cette
recette.
