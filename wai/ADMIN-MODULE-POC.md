# POC du chargement distant WAI — tranche 1

Ce document conserve la preuve T1. La tranche 2 et son contrat courant sont
décrits dans [ADMIN-API-CONTRACT.md](ADMIN-API-CONTRACT.md).

Statut : reprise technique de la PR #135. **Chargement distant démontré dans
Chrome 152 / Tampermonkey 5.5.0 le 16 septembre 2026. Firefox non vérifié ; sa
recette est reportée et ne bloque pas la validation de T1.**
La validation de T1 reste confiée à Astra avant l'engagement de T2.

## Architecture retenue

Le userscript commun contient seulement un gestionnaire générique. Il ne contient
ni registre administratif, ni identifiant de module admin, ni vue, ni styles
administratifs. Le test du livrable généré vérifie cette séparation.

1. Le cœur appelle `GET /v1/modules` avec le Bearer de l’installation.
2. Une réponse sans module arrête le parcours : aucun code de module téléchargé
   ni importé pour un joueur ordinaire.
3. Pour le descripteur autorisé, le cœur construit
   `GET /v1/modules/:id/:version/code` sur l’origine API fixe. Le serveur
   recalcule l’habilitation avant de servir le code JavaScript.
4. Le cœur vérifie le type MIME, la taille (256 Kio), le SHA-256 annoncé, puis
   crée un Blob JavaScript et exécute `await import(blobUrl)`.
5. Il vérifie les exports, puis appelle `mount(host)`. L’URL Blob est révoquée
   après l’import, y compris en cas d’échec.
6. Le module obtient une preuve fraîche via `host.getProof()`, puis monte sa vue.

Le fichier maintenu `wai/modules/admin.mjs` est un module ES autonome sans
dépendance ni effet de bord lors de son import. Ses événements, styles et timers
sont installés par `mount` et retirés par son nettoyage. Il est copié dans
l’image API par `ops/wai/Dockerfile`, hors du userscript distribué.

Ce n’est pas un import HTTP public : l’import natif ne sait pas ajouter le Bearer.
Le téléchargement authentifié reste dans `GM.xmlHttpRequest`, sans cookie
(`anonymous: true`) et avec `redirect: 'error'`. L’URL finale doit être
exactement celle construite par le cœur. Aucun secret ne figure dans une URL,
un Blob, le DOM ou un pont global.

Le Blob représente les octets du module téléchargé et vérifié ; ce n’est pas un
interpréteur. Aucun `eval`, `new Function`, élément script injecté,
`unsafeWindow`, `postMessage` ou assouplissement de CSP n’est utilisé.
Si l’import natif est refusé par le navigateur, le chargement échoue fermé.
Il n’existe aucun repli qui modifierait la CSP ou réintroduirait le module
dans le bundle commun.

## Contrats et frontières

Découverte : schéma `2`, contrat hôte `1`. Descripteur courant :

```json
{
  "id": "wai-admin",
  "version": "0.1.0-poc.2",
  "host_contract_version": 1,
  "sha256": "<64 caractères hexadécimaux calculés sur les octets servis>",
  "role": "maintainer"
}
```

L’identifiant, la version et l’empreinte arrivent uniquement après la découverte
authentifiée. Le client ne suit aucune URL fournie par le descripteur. Le serveur
sélectionne une ressource connue, sans construire un chemin de fichier depuis
les paramètres HTTP. Les routes personnalisées sont `private, no-store`.

Le module exporte par défaut `{ id, version, hostContractVersion, mount }`.
L’hôte expose une racine DOM, un `AbortSignal`, l’identité affichée, le rôle,
la version de contrat et `getProof()`. Cette capacité appelle seulement
`GET /v1/modules/:id/proof` ; elle n’expose ni le credential ni une primitive
réseau générique. Le module ne partage pas la fermeture lexicale du cœur.

Le gestionnaire revalide toutes les 30 secondes et au retour au premier plan.
Une disparition du module, un refus, une erreur réseau ou une incompatibilité
retire la vue. Les téléchargements en cours sont annulés à la désactivation.
Un import natif déjà engagé n’est pas annulable : son résultat tardif est ignoré
et aucun montage n’est effectué. D’où l’obligation d’un module sans effet de bord
hors `mount`. Un module inchangé reste monté après revalidation, sans nouveau
téléchargement. Le moteur JavaScript peut conserver le code importé en mémoire ;
cela ne confère aucun droit sur un endpoint.

Pour cette tranche, `WAI_ADMIN_MODULE_ENTITLEMENTS` reste une bascule opérateur
chargée au démarrage. Toute modification nécessite de recréer le processus API ;
le prochain contrôle client constate ensuite le changement. Le SHA-256 lie la
découverte au code servi ; ce n’est pas une signature indépendante de l’API.

L'autorisation réutilise la résolution d'identité durable de T0.5. Elle considère
tous les scopes historiques et refuse un ancien credential partagé même si un
seul de ses scopes reste actif. Une régression sur PostgreSQL couvre la
découverte, le téléchargement direct et la preuve privilégiée dans ce cas.
Les futures règles de rôles/exclusions, le bootstrap et les mutations
administratives restent hors de cette reprise.

## Preuve Chrome et reproduction

Essai réalisé manuellement par le propriétaire le 16 septembre 2026 dans une
page réelle de Waar, sous Windows 10 x64, Chrome `152.0.0.0`,
Tampermonkey `5.5.0`. La capture fournie dans la conversation montre :

- découverte authentifiée réussie ;
- téléchargement de 3 122 octets depuis la route générique locale ;
- SHA-256 et import natif réussis ;
- module monté, bouton « Admin WAI » ouvert, identité synthétique 900001 et
  heartbeat visibles pour `0.1.0-poc.2`.

La sonde utilise les mêmes fonctions de transport et d’import que le gestionnaire
de production et le même module servi par les routes Fastify. Elle ne contient
pas le code admin. L’API locale utilise une base simulée et un credential public
de fixture : cet essai démontre l’exécution distante dans Tampermonkey avec la
page du jeu, **pas** l’autorisation sur PostgreSQL ni un déploiement HTTPS de l’API
candidate. Le mode d’injection détaillé de Tampermonkey n’a pas été relevé.

```bash
cd wai/server
npm ci
cd ..
node tools/module-probe.mjs
```

Installer manuellement `http://127.0.0.1:18765/probe.user.js` dans Tampermonkey,
ouvrir/recharger Waar puis cliquer « Tester le module distant WAI ». Les étapes
et les versions s’affichent dans la sonde. « Fermer la sonde » annule le signal,
retire le module et son timer. Désinstaller ensuite ce userscript de diagnostic
et arrêter le serveur par Ctrl+C. Il ne lit aucun stockage GM de WAI, n’appelle
pas l’API de production et n’effectue aucune action de jeu.

Firefox : non installé chez le propriétaire. Sur décision du propriétaire du
16 septembre 2026, cette recette est reportée après la validation de T1 et
l'engagement de T2. Aucune compatibilité Firefox n'est déclarée acquise.

## Vérifications automatisées et publication

Les tests couvrent l’absence de code admin dans l’artefact commun, le refus du
téléchargement direct non autorisé, la correspondance entre empreinte et octets,
le parcours découverte → code → preuve, les erreurs MIME/intégrité/redirection,
l’annulation, la réponse tardive et le démontage. JSDOM simule la frontière de
l’import natif ; ses tests ne remplacent pas la sonde Tampermonkey.

La fixture de la sonde utilise aussi `membership_identity`. Le test serveur
`module-probe.test.ts` instancie la sonde réelle et vérifie découverte, code,
empreinte et preuve, ainsi que le refus d'un credential inconnu. Une modification
de la sonde déclenche cette suite en CI. Ce contrôle ne remplace pas un essai
dans le navigateur.

```bash
cd wai
npm run build
npm run check
npm test
cd server
npm run check
```

La CI inclut les tests du gestionnaire dans `test:userscript`. Une modification
de `wai/modules/` déclenche les contrôles client, serveur et image Docker.
Le test de stack télécharge le module depuis l’image et compare son SHA-256
au descripteur. Docker n’est pas disponible localement ; cette preuve relève
de la CI candidate.

Pour publier une modification du module, modifier sa source, augmenter sa version
et celle du registre serveur dans le même commit, puis construire une image API
immuable. Toute évolution incompatible du contrat demande aussi un nouveau cœur.
Le rollback restaure le couple userscript/image API compatible. Les clients du
premier POC (schéma 1) refusent proprement le schéma 2. Aucun merge, tag ni
déploiement n’est déclenché par cette reprise.

## Références techniques

Le module 0.2.1 conserve son bouton « Administrer WAI » dans le panneau WAI,
mais ouvre sa vue dans `#contenu_connecte`, après `#menu_principal`. Retour,
navigation ou démontage restaurent les éléments natifs avec leur visibilité
initiale. L'événement générique `wai:content-view-opening` ferme la vue WAI
précédente (statistiques, simulation ou module) avant son remplacement.
Installer le cœur régénéré avec cette version pour assurer cette coordination.

- [Import dynamique natif](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import).
- [Transport GM et politique de redirection](https://www.tampermonkey.net/documentation.php?q=GM_xmlhttpRequest).
- [Contextes Tampermonkey](https://www.tampermonkey.net/documentation.php?q=sandbox).

`@require` et `@resource` préchargent leurs ressources sans attendre notre
découverte authentifiée ; ils ne répondent pas au besoin. Le registre embarqué
de la première version de #135 a été rejeté par le propriétaire. L’import distant
direct ne fournit pas les en-têtes d’authentification nécessaires. Le choix
GM → Blob → import natif est désormais étayé par l’essai Chrome ci-dessus ;
la documentation seule ne vaut pas preuve pour Firefox.
