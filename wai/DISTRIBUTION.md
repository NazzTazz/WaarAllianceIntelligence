# Distribution du userscript WAI

Le livrable public est servi par `static.waar-tools.fr` et directement
installable dans Tampermonkey ou Greasemonkey. Il ne contient aucun jeton,
placeholder de secret ou configuration propre à un joueur. Le dépôt GitHub
privé n'est pas exposé aux utilisateurs.

## Installation

1. Installer
   `https://static.waar-tools.fr/wai/waar-nazz-collector.user.js`.
2. Ouvrir Waar normalement.
3. WAI détecte le joueur et son alliance depuis le DOM, crée un credential local
   pour cette installation et l’enregistre automatiquement auprès de l’API.
4. Le panneau intégré à Waar indique ensuite l’état de connexion.

Aucun fichier personnalisé, code d’invitation ou ajout manuel en base n’est
nécessaire. Un second navigateur crée un second credential indépendant autorisé
pour le même couple joueur/alliance. Les credentials bruts restent uniquement
dans le stockage GM du navigateur ; l’API n’en conserve que le SHA-256.

Le userscript déclare une URL `@updateURL` dédiée aux métadonnées et une URL
`@downloadURL` pour le livrable complet. Tampermonkey compare `@version` puis
télécharge automatiquement la nouvelle version depuis le domaine public.

## Release

Après review et merge, créer le tag `wai-v<version>` correspondant exactement à
`wai/package.json`. Le workflow **WAI release** reconstruit et teste le
userscript, vérifie que le commit est intégré à `main`, publie atomiquement le
userscript et ses métadonnées sur le VPS, vérifie leurs octets via les URL
publiques, puis conserve une GitHub Release privée comme trace et secours.

Chart.js reste verrouillé à `4.5.1` et protégé par son empreinte SHA-384. Toute
divergence entre les sources modulaires, l’artefact, la dépendance ou le tag
bloque la release.

La migration API et la route `POST /v1/register` doivent être déployées avant
de publier le userscript qui les utilise.

Avant la première publication, créer l'enregistrement DNS
`static.waar-tools.fr` vers le VPS puis relancer **Deploy WAI candidate** avec
`finalize_candidate=true`. La racine du domaine répond volontairement `404` :
seuls les deux chemins de distribution WAI sont servis.
