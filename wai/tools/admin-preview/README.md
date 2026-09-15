# Maquette locale de l’administration injectée

Depuis la racine du dépôt, avec Node.js :

```sh
node wai/tools/admin-preview/serve.mjs
```

Ouvrir http://127.0.0.1:4175 dans le navigateur. Arrêter avec Ctrl+C.

Cette maquette autonome propose les sections Joueurs, Alliances, Messages,
Responsabilités et Historique dans un décor de jeu reconstitué. Toutes les
données sont fictives. Les décisions restent en mémoire et disparaissent au
rechargement ; aucune requête ne part vers Waar ou l’API WAI.

Le sélecteur « Voir comme » simule les trois niveaux de responsabilité. Il ne
constitue pas un mécanisme d’authentification ou d’autorisation. Les messages de
refus peuvent être prévisualisés dans une boîte WAI et personnalisés par cible.
Toutes les alliances et les joueurs solo sont admis par défaut.

Le serveur écoute uniquement sur la boucle locale et sert quatre fichiers
explicitement autorisés. Il ne fait pas partie du serveur VPS, du build ou du
userscript distribué. Cette PR prépare la revue de l’interface ; l’intégration
réelle, les contrôles serveur et la distribution séparée du module privilégié
restent à implémenter après revue technique.
