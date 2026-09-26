# Contrat d’administration WAI — tranche 2

Statut : contrat actif de l’administration WAI.

## Frontière d’autorisation

Toutes les routes exigent le Bearer d’une installation active. Le serveur résout
son joueur avec `wai_internal.membership_identity` puis relit son rôle PostgreSQL
à chaque requête. Un credential historiquement partagé, un compte bloqué ou un
joueur sans rôle reçoit `403`. Le rôle, le joueur et l’alliance envoyés par le
client ne confèrent aucun droit.

Le gestionnaire de modules expose au module une capacité `request(operation,
options)` limitée à `/v1/modules/:module/api/:operation`, sur l’origine API fixe,
avec `GET` ou `POST`, sans cookie ni redirection. Le Bearer reste dans le cœur.

| Capacité | Administrateur | Mainteneur |
|---|:---:|:---:|
| Lire joueurs, alliances, messages, historique et statistiques d’usage | oui | oui |
| Bloquer/débloquer un joueur ordinaire | oui | oui |
| Interdire/réadmettre une alliance | oui | oui |
| Modifier les deux messages par défaut | oui | oui |
| Bloquer/débloquer un compte privilégié | non | oui |
| Attribuer ou retirer Administrateur/Mainteneur | non | oui |

Le dernier mainteneur non bloqué est protégé sous verrou transactionnel contre
la rétrogradation, le retrait de rôle et le blocage, y compris en concurrence.
Une alliance interdite ne retire pas l’administration à un responsable ; un
blocage individuel la retire.

## Lecture

`GET /v1/modules/wai-admin/api/state`

Paramètres :

- `section` obligatoire : `players`, `alliances`, `messages`, `roles` ou
  `history` ;
- `q` facultatif, 80 caractères au plus ;
- `status` facultatif : `all`, `blocked` ou `allowed` ;
- `cursor` facultatif : index décimal opaque pour le client ;
- `limit` facultatif, de 1 à 50, défaut 25.

Réponse `200` :

```json
{
  "ok": true,
  "schema_version": 1,
  "actor": { "player_id": 900001, "role": "maintainer" },
  "counts": { "blocked_players": 1, "denied_alliances": 1, "responsibles": 2 },
  "defaults": {
    "account_blocked": { "body": "…", "version": "2" },
    "alliance_denied": { "body": "…", "version": "1" }
  },
  "section": "players",
  "items": [],
  "next_cursor": null
}
```

Les joueurs exposent ID, nom connu facultatif, alliance connue facultative,
blocage, override facultatif, rôle facultatif et version d’accès. Les alliances
exposent ID, nom facultatif, interdiction, override et version. Les rôles exposent
ID, nom, rôle, version et blocage. L’historique expose acteur, action, cible,
avant/après, date et identifiant de requête. Les messages sont du texte brut.

### Statistiques d’usage

`GET /v1/modules/wai-admin/api/analytics` renvoie les totaux de combats et
d’espionnages enregistrés, leurs séries quotidiennes sur 30 jours par défaut, le nombre de
joueurs associés et celui des joueurs actifs sur 30 jours. Les jours représentent
la **réception par WAI** : un ancien rapport importé aujourd’hui est compté
aujourd’hui. Les compteurs proviennent des événements acceptés, sans compter les
doublons ni les conflits.

La série `daily` compte également `snapshots` : événements acceptés d’armée et
de mine. `traffic` fournit par jour `total`, `in`, `out`, `errors` ;
`total = in + out + errors`. `in` compte les écritures métier réussies et `out`
les lectures ou calculs réussis. `errors` inclut les réponses HTTP 4xx/5xx,
notamment les échecs d’authentification. Les sondes de santé et les requêtes
`OPTIONS` sont exclues. `served` compte séparément les estimations réussies,
les simulations historiques et les réponses Stats détaillées (`evolution_detail`) ; les statuts
automatiques ne sont pas des consultations Stats.

La migration `0008_api_traffic.sql` crée cinq compteurs globaux
quotidiens. Aucun chemin demandé, corps, jeton, IP ou identifiant d’appelant
refusé n’y est stocké. Ces deux séries commencent au déploiement ; les
ingestions peuvent être reconstituées depuis les événements antérieurs.

La migration `0009_api_recent_error.sql` ajoute l’horodatage de la dernière
erreur au compteur global. La réponse admin expose `recentErrors10m` : vrai
si une réponse API 4xx/5xx a été observée durant les dix dernières minutes.
La carte « Hits API » colore son total en rouge dans ce cas. Aucun détail
sur la requête refusée n’est conservé pour cet indicateur.

La migration `0010_api_traffic_minute.sql` ajoute les agrégats API par minute,
conservés 48 heures. `activity` contient 60 minutes consécutives, zéros inclus :
`traffic` (Total, In, Out, Erreurs), `ingestions` (espionnage, combat,
snapshots) et `served` (estimation, simulation historique, Stats). Les ingestions proviennent des
événements acceptés et de leur heure de réception. Les chiffres en tête des
trois cartes portent sur ces mêmes 60 minutes. Les comptes API par minute
commencent au déploiement de cette migration ; aucun historique quotidien
n’est artificiellement réparti entre les minutes antérieures.

La migration `0011_estimate_traffic.sql` ajoute la métrique `estimate` aux
compteurs quotidiens et par minute. Les lignes `simulation` restent disponibles
pour lire l'historique sans le réattribuer aux estimations.

Le paramètre `days` accepte `7`, `30` ou `90` et ne modifie que les séries
quotidiennes de la vue détaillée. Les totaux de rapports portent toujours sur
toute la base. Les trois cartes de vue d’ensemble affichent l’activité par
minute sans axes, avec une échelle indépendante par courbe ; leur ouverture
montre les comptes par jour, les axes et le choix de période.
Ce choix se présente comme trois boutons `7 j`, `30 j`, `90 j`, avec la période
active visible comme dans les statistiques du joueur.
Le module admin 0.6.1 réunit le retour, le contexte du graphe et ces périodes
dans une barre unique. Les cartes de synthèse sont entièrement ouvrables et le
survol des graphes détaillés affiche le jour et toutes les séries du point.

Avec `player_id=<entier positif>`, la même route renvoie la fiche du joueur :
rapports, requêtes authentifiées par jour, versions du client déclarées via le
statut WAI et adresses IP observées au cours des 30 derniers jours. L’historique
des requêtes et des versions commence à la mise en service de cette collecte ;
les rapports déjà présents restent inclus dans les totaux. `ip_capture_enabled`
indique si une liste explicite de proxys de confiance permet de distinguer
l’adresse du client de celle de Caddy.

La route relit le rôle administrateur à chaque appel. Elle renvoie
`Cache-Control: private, no-store` et `Vary: Authorization, Origin` ; aucun
compteur global ni fiche joueur n’est disponible sans autorisation.

## Mutations

`POST /v1/modules/wai-admin/api/mutate`

Corps commun :

```json
{
  "request_id": "1d35dc77-85bb-4e8d-bb08-c9809607b907",
  "action": "player_access",
  "target_id": 900003,
  "expected_version": "4",
  "blocked": true,
  "message": "Texte facultatif"
}
```

Actions :

- `player_access` : `target_id`, `blocked`, `message` facultatif ;
- `alliance_access` : `target_id`, `blocked`, `message` facultatif ;
- `default_message` : `key` (`account_blocked` ou `alliance_denied`) et `body` ;
- `role` : `target_id` et `role` (`administrator`, `maintainer` ou `null`).

`request_id` rend une mutation rejouable. Le même identifiant avec le même corps
rend la réponse enregistrée ; avec un autre corps, il reçoit `409
idempotency_conflict`. `expected_version` réalise la concurrence optimiste. Une
version périmée reçoit `409 version_conflict` et impose une nouvelle lecture.

Réponse `200` : `{ "ok": true, "result": { … } }`. La mutation, l’incrément de
version, l’audit et la réponse idempotente sont écrits dans la même transaction.

## Erreurs et limites

### Operations (issue #157)

`GET /v1/modules/wai-admin/api/operations` relit le rôle serveur et renvoie une
cible de release optionnelle, les observations de version datées, les parcours
d'acquisition incomplets et les erreurs HTTP associées. `category` vaut
`updates`, `ghosts` ou `errors` ; `q` filtre les identités connues ; `period`
vaut `24h` ou `7d` ; `limit` (1–50) et un `cursor` opaque paginent en SQL
les `items` de la catégorie demandée. `total` et les KPI portent sur le même
filtre `q` que la liste. La période sélectionne les comptes affichés pour
`errors`, avec décompte 24 h et 7 jours, distribution 4xx/5xx et cinq exemples
récents bornés par compte. La répartition par route, statut et code d'application
retourne les 20 groupes les plus fréquents et le total explicite des autres.
Pour `errors`, `total` compte uniquement les comptes dont l'identité est prouvée ;
`total_groups` compte aussi le groupe consultable non attribué, signalé par
`unattributed_group`. Les décomptes 4xx/5xx des items sont des nombres JSON.
Le curseur garde une borne de création et la dernière identité parcourue : une
nouvelle ligne n'entre pas au milieu d'une pagination ; un changement de statut
sur une ligne existante peut modifier les compteurs lors d'une nouvelle lecture.
`availability` distingue chaque catégorie non lue, indisponible ou consultable.
Une cible valide sans transport WaarTools garde le diagnostic de versions, avec
`reminder_available=false` et `reason=service_disabled`.
Les catégories peuvent se chevaucher. Les compteurs ne s'additionnent pas.
Sans cible de release, aucune version n'est classée à jour et aucun rappel n'est
disponible. Une version observée correspond à un compte, pas à chaque appareil.

`POST /v1/modules/wai-admin/api/operations-reminder` prend `request_id` UUID,
`player_id` et `target_version` relue dans la liste. Le serveur revérifie rôle,
version, credential actif, blocage et temporisation. Le même identifiant garde
son résultat sans nouveau MP ; un identifiant réutilisé avec une autre intention
reçoit `409 idempotency_conflict`. Après `sent` ou `uncertain`, une nouvelle
intention humaine reçoit `429` et `Retry-After` durant 24 heures. Une réserve
WaarTools occupée donne aussi `429` avec délai ; l'intention est auditée `failed`
sans envoi. L'état `sending` abandonné après
120 secondes devient `uncertain`. Le message contient une référence opaque
d'opération afin qu'un ancien MP identique ne serve pas de preuve.
L'audit des rappels conserve acteur, destinataire, cible, état et code borné
sans purge automatique dans cette tranche, afin que l'identifiant reste
rejouable sans nouvel MP. Une future rétention exigera de conserver au moins
une empreinte d'intention et son résultat. Il ne contient ni contenu MP ni HTML Waar.

La collecte des erreurs est prospective. Elle conserve pendant 7 jours UTC
uniquement l'heure, le code 400–599, la méthode, le patron de route, le code
d'application borné quand il est connu, l'identifiant de requête et le joueur
dont l'identité a été prouvée par le serveur dans la requête. Elle ne stocke ni
URL concrète, query string, corps, IP ou token. Les réponses sans identité
prouvée restent non attribuées, y compris un 401 avec token inconnu. Une erreur
associée à un compte ne démontre pas que le joueur l'a causée. Les compteurs
globaux existants restent distincts. La couverture expose la date de démarrage
de la migration et la dernière interruption d'écriture détectée puis rétablie ;
une panne de base empêche d'y inscrire l'interruption avant le rétablissement.
Les événements détaillés et compteurs globaux sont écrits séparément sans faire
échouer la réponse métier ; une panne entre écritures peut donc créer un écart
entre ces séries. Le journal serveur signale l'échec d'écriture.

Le KPI « Utilisateurs fantômes » ne compte que les envois de challenge confirmés
sans credential lié et premier snapshot `army`/`mine` reçu. Les envois incertains
sont affichés séparément. La migration reprend uniquement des credentials et
snapshots historiques démontrables : les challenges déjà purgés et leurs dates
d'envoi ne sont pas reconstruits. Une preuve de livraison obtenue après un POST
incertain a sa propre date de confirmation ; elle ne fabrique pas une date
d'envoi. La couverture des envois démarre avec la
migration `0012_operations.sql` ; ce KPI n'est donc pas exhaustif sur l'histoire
antérieure.
Une transition `sending` inscrit déjà une trace sans preuve d'envoi. Si le
processus s'interrompt puis que le challenge est purgé, la réconciliation
après 120 secondes la classe « envoi non confirmé », hors KPI confirmé.
Un credential lié à une installation inscrit aussi un parcours manuel durable.
Le premier snapshot postérieur au credential termine ce parcours. Si un MP
confirmé arrive après le credential, un snapshot postérieur au MP termine le
parcours sans déplacer artificiellement la date du credential ; un parcours
déjà terminé ne redevient pas fantôme lors d'une activation ultérieure.

| HTTP / code | Sens |
|---|---|
| `400 bad_request` | schéma, identifiant, curseur ou texte invalide |
| `401 unauthorized` | Bearer absent, inconnu ou révoqué |
| `403 module_forbidden` | identité ambiguë, sans rôle ou compte bloqué |
| `403 admin_role_required` | capacité réservée au mainteneur |
| `409 version_conflict` | version modifiée depuis la lecture |
| `409 idempotency_conflict` | `request_id` réutilisé avec un autre corps |
| `409 last_maintainer` | dernier mainteneur utilisable protégé |

Messages et overrides sont du texte brut de 2 000 caractères au plus. Un override
vide est stocké comme `null`. Les réponses sont `private, no-store`, varient sur
`Authorization, Origin`, ne contiennent aucune note interne et ne sont jamais
persistées côté client.

## Stockage et transition

Une migration append-only crée les rôles, accès joueurs, accès alliances,
messages par défaut, requêtes idempotentes et audits dans `wai_internal`. L’API
reçoit seulement les privilèges SQL nécessaires. Le bootstrap du premier
mainteneur est une commande opérateur explicite, idempotente et auditée qui
exige une identité
déjà authentifiée ; aucun rôle n’est attribué au démarrage ou par pseudo.

Les exclusions explicites des anciennes variables sont importées avant leur
retrait. L’absence dans l’ancienne allowlist ne crée aucun blocage. Après
transition, `WAI_ADMIN_MODULE_ENTITLEMENTS`,
`WAI_ACTIVATION_EXCLUDED_PLAYERS` et `WAI_ACTIVATION_DENIED_ALLIANCES` sont
refusées au démarrage afin qu’elles ne deviennent pas une seconde autorité.
