# Distribution sûre du userscript WAI

Le dépôt et les GitHub Releases ne contiennent que le livrable assaini avec
`REPLACE_WITH_WAI_TOKEN`. Un userscript configuré est dérivé localement d'un tag
WAI exact et reste dans `dist/`, intégralement ignoré par Git.

## Dépendance front

Chart.js est verrouillé à `4.5.1` dans `package.json` et `package-lock.json`.
`npm run deps:verify` contrôle que l'URL `@require` désigne cette version exacte,
porte le fragment SRI `#sha384-…` compris par le gestionnaire de userscripts et
compare le fichier npm au même SHA-384. La ressource réellement chargée est donc
refusée si ses octets divergent. Toute désynchronisation bloque `npm run check`.

## Créer la release assainie

Après review et merge par X, créer le tag `wai-v<version>` sur le commit destiné
à la production. Le workflow `WAI release` récupère l’historique de `main`, refuse
tout commit tagué qui n’y est pas intégré, reconstruit et teste le userscript,
puis crée la GitHub Release et y joint uniquement le livrable avec placeholder.
Un tag dont le nom ne correspond pas à la version de `wai/package.json` échoue.

## Configurer hors Git

Depuis le checkout du tag publié, en remplaçant `<version>` par la version exacte
de `package.json` :

```bash
npm ci
npm run build
WAI_RELEASE_TAG='wai-v<version>' \
WAI_TOKEN='<credential distribué par l’administrateur>' \
npm run release:build
```

La commande exige un token composé uniquement de caractères sûrs pour une
chaîne JavaScript (`A-Z`, `a-z`, chiffres, `.`, `_`, `~`, `+`, `/`, `=`, `-`),
remplace exactement un placeholder et écrit le résultat avec le mode
`0600`. Elle n'affiche jamais le secret. Le fichier `dist/*.configured.user.js`
peut être distribué par le canal privé prévu, mais ne doit être ni commité, ni
joint à une Release, ni conservé comme artefact CI.

Chaque déploiement doit donc noter le tag `wai-v<version>` dont il dérive ; le tag,
la Release et leur livrable assaini constituent la trace reproductible.

Le fichier source `waar-nazz-collector.user.js` doit avoir été produit par
`npm run build`. Une release ne corrige jamais cet artefact directement : elle
revient aux modules de `src/`, régénère, vérifie, puis crée un nouveau commit et un
nouveau tag si nécessaire.
