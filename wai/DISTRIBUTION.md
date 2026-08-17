# Distribution du userscript WAI

Le livrable publié par GitHub est directement installable dans Tampermonkey ou
Greasemonkey. Il ne contient aucun jeton, placeholder de secret ou configuration
propre à un joueur.

## Installation

1. Installer l’artefact `waar-nazz-collector.user.js` d’une GitHub Release
   `wai-v<version>`.
2. Ouvrir Waar normalement.
3. WAI détecte le joueur et son alliance depuis le DOM, crée un credential local
   pour cette installation et l’enregistre automatiquement auprès de l’API.
4. Le panneau intégré à Waar indique ensuite l’état de connexion.

Aucun fichier personnalisé, code d’invitation ou ajout manuel en base n’est
nécessaire. Un second navigateur crée un second credential indépendant autorisé
pour le même couple joueur/alliance. Les credentials bruts restent uniquement
dans le stockage GM du navigateur ; l’API n’en conserve que le SHA-256.

## Release

Après review et merge, créer le tag `wai-v<version>` correspondant exactement à
`wai/package.json`. Le workflow **WAI release** reconstruit et teste le
userscript, vérifie que le commit est intégré à `main`, puis publie l’artefact
généré.

Chart.js reste verrouillé à `4.5.1` et protégé par son empreinte SHA-384. Toute
divergence entre les sources modulaires, l’artefact, la dépendance ou le tag
bloque la release.

La migration API et la route `POST /v1/register` doivent être déployées avant
de publier le userscript qui les utilise.
