# Distribution du userscript WAI

L'activation par MP démarre automatiquement si le credential est absent ou refusé,
quand l'opérateur l'a activée. La boîte WAI affiche « Configuration » pendant la
vérification puis le motif d'un éventuel refus. Le menu « Activer WAI via un message
privé » permet une reprise manuelle. Le provisionnement manuel décrit ci-dessous reste
un fallback. Voir [le protocole et les limites](../ops/wai/ACTIVATION.md).

Le livrable public est servi par `static.waar-tools.fr` et directement
installable dans Tampermonkey ou Greasemonkey. Il ne contient aucun jeton,
placeholder de secret ou configuration propre à un joueur. Le dépôt GitHub
privé n'est pas exposé aux utilisateurs.

## Installation

1. Installer
   `https://static.waar-tools.fr/wai/waar-wai-collector.user.js`.
2. Ouvrir Waar normalement.
3. Demander un token individuel à l'administrateur, après validation du compte et
   de l'alliance. Dans le menu du gestionnaire de userscripts, choisir
   « Configurer l’accès WAI » et coller ce token. WAI vérifie l'accès avec l'identité
   courante avant de sauvegarder dans GM, puis recharge la page.
4. Le panneau intégré à Waar indique ensuite l’état de connexion.

Sans token, le panneau affiche « Accès WAI à activer auprès de l’administrateur ».
Un import annulé ou refusé conserve l'accès précédent. Un second navigateur doit
recevoir son propre token, provisionné selon [la procédure opérateur](../ops/wai/CREDENTIALS.md).
Les credentials bruts restent uniquement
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

RC25 ajoute un contexte de collecte lié à la révision d'appartenance serveur.
Déployer la migration 0005 et l'API avant ce client ; en mode vérifié, une
ingestion sans contexte reçoit 426 et exige une mise à jour. Les anciennes files
GM restent conservées, sans réattribution à une nouvelle alliance. La procédure
et les précautions de rollback sont dans
[MEMBERSHIP.md](../ops/wai/MEMBERSHIP.md).

RC26 corrige la finalisation de l'activation MP avec cette API : une réponse
`membership_pending` lors de la confirmation ou du register final attend
30 secondes, au maximum cinq reprises. Après confirmation, le candidat confirmé
reste reprenable dans GM sans mémoriser le code MP ni renvoyer un message.
Le register serveur reste obligatoire avant d'enregistrer le credential du joueur.
Ce correctif du client fonctionne avec l'API RC25 déjà déployée.

Avant la première publication, créer l'enregistrement DNS
`static.waar-tools.fr` vers le VPS puis relancer **Deploy WAI candidate** avec
`finalize_candidate=true`. La racine du domaine répond volontairement `404` :
seuls les deux chemins de distribution WAI sont servis.
