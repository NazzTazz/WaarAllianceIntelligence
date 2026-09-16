# Appartenance vérifiée — tranche 0.5 P0 de #131

Un credential individuel existant prouve l'identité selon son rattachement en
base. WaarTools vérifie l'alliance ; une déclaration cliente ne constitue jamais
une preuve. Les nouvelles installations accomplissent toujours leur propre MP.

## Migration et configuration

La migration append-only `0005_verified_membership.sql` ajoute les rattachements
individuels, les preuves et les réservations de travail. Les tokens historiquement
liés à plusieurs joueurs, même dans des scopes inactifs, restent ambigus : accès
automatique refusé, sans conversion ni révocation globale. Utiliser l'audit et le
provisioning individuel de [CREDENTIALS.md](CREDENTIALS.md). Un token individuel
préexistant reste une identité existante ; ceci ne refait pas l'audit de la
légitimité de tous les accès historiques.

Après instruction de promotion : appliquer les migrations avec les outils
existants, déployer l'API, puis publier le userscript RC25. L'API précède le client.
Aucun tag ni déploiement n'est déclenché par cette PR.
L'overlay de [l'activation](ACTIVATION.md) contient :

- `WAI_MEMBERSHIP_ENABLED=1` : vérification indépendante de l'envoi des MP ;
- `WAI_MEMBERSHIP_TTL_SECONDS=900` : validité, de 1 à 900 secondes ;
- `WAI_MEMBERSHIP_INTERVAL_SECONDS=1` : espacement global des opérations du
  compte technique, de 1 à 60 secondes.

Depuis un checkout de release préparé, image immuable et secrets/configuration
opérateur déjà présents (aucun secret en argument) :

```sh
# Créer seulement si absent, root, mode 0600 : /opt/wai/activation.env
# Renseigner les paramètres existants avant la première promotion :
# WAI_ACTIVATION_ENABLED=1
# WAI_MEMBERSHIP_ENABLED=1
# WAI_MEMBERSHIP_TTL_SECONDS=900
# WAI_MEMBERSHIP_INTERVAL_SECONDS=1
# WAI_WAARTOOLS_PLAYER_ID=<ID technique>
# Conserver aussi les limites et les IP proxy configurées.
sudoedit /opt/wai/activation.env
# Puis suivre la promotion standard ; deploy.sh charge automatiquement ce fichier.
ops/wai/diagnose.sh
```

Conserver la variable d’ID technique. Migrer les exclusions RC24 avec la procédure
[ADMINISTRATION.md](ADMINISTRATION.md), puis retirer leurs anciennes variables.
L’exclusion individuelle prime sur l’alliance ; toutes les autres alliances et
les solos explicitement vérifiés sont admis. Les refus administrés s’appliquent
au prochain appel, sans attendre l’expiration de preuve.

La promotion standard charge `/opt/wai/activation.env` avec l'overlay dès sa
première commande Compose, y compris pour restaurer l'image précédente en cas
d'échec. Le fichier persiste hors des checkouts ; les variables temporaires du
shell ne remplacent pas sa politique. Il contient des paramètres, jamais les
secrets de connexion. `WAI_RUNTIME_CONFIG` permet un chemin explicite pour les
environnements isolés.
Une installation manuelle sans secrets Waar peut conserver le mode historique.
Si un fichier explicitement désigné manque, si des secrets Waar existent sans
ce fichier, ou si l'API active utilise déjà la politique, la promotion refuse de
retomber silencieusement en mode manuel. Migrer la configuration existante dans
ce fichier avant la première promotion de RC25. Ne jamais désactiver les
vérifications pour masquer une panne de WaarTools.
Pour couper seulement les MP, conserver `WAI_MEMBERSHIP_ENABLED=1` et mettre
`WAI_ACTIVATION_ENABLED=0` ; les secrets de connexion restent nécessaires.

## Contrats

En mode sync, register/status/ingest/simulate résolvent l'identité du Bearer en
base et exigent une preuve valide. Un autre ID demandé ou un credential partagé
reçoit 403 ; un token inconnu/révoqué reçoit 401.

Register conserve `registered:false` et renvoie le scope **vérifié**, avec
`membership_revision` (chaîne décimale). Il ne crée aucun credential et
n'appelle jamais l'ancien RPC de registration. Le statut annonce le contrat
serveur 6 et le client minimum `3.0.0-rc.25` en mode sync ; le mode manuel
conserve le contrat historique 5.

Une différence déclarée, une preuve absente ou périmée impose une lecture Waar.
Register peut indiquer une alliance différente de celle déclarée : le client
ne reprend les données que si sa session concorde. Status/ingest d'une autre
alliance reçoivent 409 `membership_context_changed` ; simulate utilise le scope
courant. La collecte périodique réinterroge register.

L'enveloppe ingest reste en schema 2 avec ce champ supplémentaire :

```json
{
  "collection_context": {
    "source_player_id": 910001,
    "alliance_key": "id:910100",
    "membership_revision": "1"
  }
}
```

Joueur/alliance doivent concorder avec l'enveloppe et la révision avec la preuve.
La révision change à chaque mouvement, même lors d'un retour dans une alliance
déjà visitée. Un lot périmé reçoit 409 `collection_context_stale`, sans mutation.
Sans contexte, un ancien client reçoit 426 `client_update_required` ; déclarer
une version récente ne contourne pas ce contrôle. RC25 fonctionne aussi avec
le mode manuel, sans prétendre à une preuve automatique.

## Concurrence et panne

Réservation persistante : bail global pour le compte technique, espacement
configurable, bail par joueur et jeton opaque. Activation et vérification
utilisent le même budget d'accès. Le délai HTTP total est borné à 60 secondes ;
le bail expire après 120 secondes. Aucun verrou SQL pendant la lecture Waar.
Un résultat après perte de bail est ignoré.

Échec : backoff partagé de 30 secondes, doublé jusqu'à dix minutes.
`503 membership_pending`, avec `Retry-After:30`, affiche « Configuration » sans
diagnostic technique au joueur. Le client conserve le credential GM, retire les
données injectées et contrôle au prochain cycle éligible (deux minutes, onglet
visible), puis reprend sans MP. Les exclusions ont leurs codes/messages 403 et
un contrôle temporisé de déblocage. Une révocation reste définitive, sans
remplacement automatique du token.

La transition coordonne les installations individuelles avec credential et scope
actifs. Aucun token révoqué, installation sans scope actif ou scope explicitement
révoqué n'est réactivé. `membership_retired` distingue une alliance retirée par
la synchronisation d'une révocation. Les recettes opérateur `SET active=false`
effacent ce marqueur, même sur une ancienne alliance déjà inactive.

Autorisation et opération de données partagent une transaction courte, le verrou
joueur et des verrous de lecture sur credential/scopes. Transition ou révocation
attendent cette transaction : une opération admise avant elles peut terminer ;
la suivante utilise les nouveaux droits. Une réponse déjà livrée n'est pas effacée.
Les générations du client rejettent les réponses devenues anciennes.

## Files et historique

Les rapports gardent leur alliance d'origine et l'accès personnel existant.
Aucun rapport n'est déplacé ou partagé rétroactivement.

Chaque entrée GM contient l'événement et une copie du contexte de collecte.
Anciennes révisions, autres contextes et anciennes files sans contexte restent
conservés. De nouveaux lots sûrs peuvent passer devant eux. Le panneau indique
les contributions retenues ; une file pleine suspend la nouvelle collecte, sans
suppression. Web Locks coordonne enqueue/flush entre onglets.

Depuis rc.29, les anciens lots sans contexte (ou sans révision, mais portant
le même joueur et la même alliance) peuvent être repris depuis le panneau.
Le joueur confirme explicitement l'absence de changement d'alliance depuis
leur collecte. Après vérification de l'accès courant, WAI sauvegarde ces lots
dans GM sous une clé `:legacy-backup:<timestamp>`, puis leur associe le contexte
confirmé. Un échec de sauvegarde interdit la reprise. Un échec réseau conserve
la file pour retry ; seul l'ACK permet son retrait. La sauvegarde locale reste
disponible après l'envoi. Aucun lot marqué en quarantaine par le serveur,
portant une révision connue ou un autre joueur/alliance n'est repris ainsi.

La revue opérateur vérifie l'origine et choisit un traitement explicite.
Cette tranche n'ajoute pas d'import historique automatisé : **ne pas modifier
leur contexte pour les réémettre sous la nouvelle alliance**. Conserver les
files GM ; aucune exportation dans Git, CI ou une discussion de PR.
Un commit suivi d'une perte réseau est acquitté par retry idempotent tant que
la révision reste courante ; après mouvement, le lot reste retenu pour revue.

## Sauvegarde, rollback et preuve

Les nouvelles tables font partie des sauvegardes PostgreSQL existantes.
Pas de code MP, cookie, CSRF ou HTML dans ces tables/logs.
Ne pas supprimer les tables ni réécrire les migrations pour revenir à N-1.

Le provisioning manuel reste le secours. **Geler la collecte avant un rollback
vers l'ancienne API**, qui ignore la révision et les nouvelles vérifications.
Réconcilier les lots/écritures avant reprise, conserver files GM et preuves.
Les garanties de l'ancien mode manuel et du nouveau mode vérifié diffèrent.

Recette automatisée : PostgreSQL 17 vide, rôle applicatif restreint, deux
instances API, véritable adaptateur contre serveur Waar HTTP synthétique
(login, CSRF, cookies, profils), puis client GM maintenu → API → base.
Tester mouvements/solos, lots, exclusions, panne/reconnexion, concurrence,
révocation et rollback transactionnel. Ces essais ne prouvent pas une recette
sur le VPS réel ; aucune session ou donnée privée du jeu n'est requise.
