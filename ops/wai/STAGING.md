# WAI staging

`staging.waar-tools.fr` sert l'API et les deux fichiers du userscript de test sur
le VPS. Le workflow [Deploy WAI staging](../../.github/workflows/deploy-wai-staging.yml)
est déclenché manuellement sur le commit à tester. Il utilise les secrets SSH de
l'environnement GitHub `wai-candidate` et un verrou de déploiement distinct.

Le workflow exécute les tests WAI, construit le userscript staging depuis les
sources, démarre une stack éphémère dans le runner, archive le commit exact,
déploie la stack et contrôle les trois URL
publiques. La version Tampermonkey contient le numéro d'exécution du workflow ;
les mises à jour arrivent depuis `staging.waar-tools.fr`.

Pour Operations, le script d'activation lit la version dans la meta staging
vérifiée par empreinte et la configure comme cible de l'API, avec l'URL du
userscript staging. La route et le userscript sont publiés avant le remplacement
de l'API, pour que la cible annoncée soit déjà disponible. Après le workflow,
vérifier que la meta publique et la
cible affichée dans Operations concordent. L'envoi MP WaarTools reste désactivé
en staging ; le diagnostic et l'état d'action indisponible peuvent y être testés
sans MP réel.

## Isolation

- Projet Compose `wai-staging`, volume `wai-staging-postgres-data`, réseau de
  données interne dédié, alias HTTP `wai-staging-api`.
- Secrets générés dans `/opt/wai-staging/secrets`. Ne pas copier la base ou les
  credentials de production.
- Releases dans `/opt/wai-staging/releases`, pointeur `/opt/wai-staging/current`.
- Fichiers statiques dans `/data/static/staging` du volume Caddy. La route
  staging est ajoutée au Caddyfile de la passerelle après validation.
- Le userscript a un nom, un namespace, des clés GM, des verrous navigateur,
  un domaine `@connect` et des URL de mise à jour distincts.
- L'activation par MP et la vérification automatique d'appartenance sont
  désactivées. Provisionner uniquement les joueurs de test sur staging :

  ```bash
  sudo env COMPOSE_PROJECT=wai-staging \
    /opt/wai-staging/current/ops/wai/provision-player.sh PLAYER_ID ALLIANCE_ID
  ```

  Le jeton affiché est à importer dans le bouton « Importer un accès fourni par
  l’administrateur » du userscript staging. Il ne donne aucun accès à la prod.

## Essai dans Tampermonkey

Installer `https://staging.waar-tools.fr/wai/waar-wai-collector.user.js` dans
Tampermonkey. Désactiver provisoirement le userscript de production dans le
navigateur de test : les deux injectent actuellement les mêmes éléments dans la
page Waar. L'assistant ne modifie pas les scripts Tampermonkey de l'utilisateur.

La base staging peut recevoir des rapports réels pendant les essais. Limiter
l'installation aux comptes de test et décider explicitement de sa conservation
ou de sa purge après validation. Aucun dump staging ne doit entrer dans Git.

Pour préparer une archive manuellement sous Windows, utiliser
`git -c core.autocrlf=false archive` afin de conserver les fins de ligne LF des
scripts Bash. Le workflow Linux n'a pas besoin de cette option.

## Retour arrière

Relancer le workflow sur un commit antérieur restaure l'API et publie un
userscript de ce commit avec un nouveau numéro de build. Le déploiement restaure
l'image API précédente si la vérification de santé échoue. Le volume de données
staging reste en place ; une migration de base déjà appliquée ne s'annule pas.
