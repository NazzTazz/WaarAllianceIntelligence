# Vue statistiques chargée à la demande

La première tranche de l'issue #137 déplace la vue d'historique détaillé dans
`modules/stats.mjs`. À cette étape, les mini graphiques du panneau, la
composition de l'armée, l'activation MP, la collecte et la file persistante
restaient dans le userscript. La collecte a ensuite été extraite dans la
tranche décrite par [`DYNAMIC-COLLECTOR.md`](DYNAMIC-COLLECTOR.md).

## Cible des modules

« Module de menu » désigne seulement une vue facultative annoncée dans le
catalogue puis chargée à son ouverture. Le collecteur est un autre type de
module : il doit être annoncé pour le joueur autorisé, chargé automatiquement
après l'association du compte et exécuté en arrière-plan, sans entrée de menu.
Son code, les chemins de collecte et le contrat d'ingestion sortiront du
userscript livré. Le cœur conserve l'identité, l'activation et l'association
par MP, la gestion du credential et le transport contrôlé des modules. La
répartition précise de la file persistante et de ses reprises doit préserver
les lots déjà stockés lors d'un changement de version, de compte ou d'alliance.
Le schéma 3 de la première tranche ne chargeait encore que les modules de
menu. La tranche suivante implémente le module de fond ; voir
[`DYNAMIC-COLLECTOR.md`](DYNAMIC-COLLECTOR.md).

Le retrait des chemins API du userscript livré limite leur exposition avant
autorisation ; ce n'est pas une protection contre un joueur autorisé qui
inspecte le module téléchargé ou forge une requête. La découverte, le
téléchargement du code et chaque opération doivent être autorisés côté serveur
selon le joueur, l'alliance et la capacité accordée. La validation actuelle du
lot contrôle sa structure, son credential et son contexte d'alliance ; elle ne
prouve pas l'authenticité des valeurs observées dans Waar. Une garantie contre
la falsification des rapports demanderait une preuve vérifiable indépendamment
du navigateur, si Waar en fournit une. Les données client restent donc des
observations attribuées à leur contributeur.

## Contrat et compatibilité

Le client précédent demande `GET /v1/modules` et reçoit toujours le schéma 2 :
zéro ou un descripteur administratif. Le nouveau client demande aussi
`GET /v1/modules?schema=3` au démarrage et à la revalidation, pour afficher les
entrées de menu des modules autorisés, sans télécharger leur code. La réponse
contient le module administratif s'il est autorisé et le descripteur `wai-stats`
pour un credential actif. Un descripteur de menu porte un identifiant, une
version, une empreinte, un libellé et un contrat hôte. Le serveur recontrôle le
credential sur la route de code. Il ne déduit jamais un chemin de fichier des
paramètres HTTP.

Le cœur construit l'URL de téléchargement avec l'identifiant et la version
validés, refuse les redirections et vérifie MIME, taille, SHA-256 et exports avant
l'import ES natif. Le module reçoit une racine DOM, un signal d'annulation, le
pseudo d'affichage et des opérations nommées vers sa propre route API. Le module
statistiques reçoit en plus `requestDetail(period)`, qui accepte six périodes
connues et appelle l'API de statut par le cœur. Le credential reste dans le cœur ;
le module ne reçoit ni Bearer ni URL de requête arbitraire. Chaque endpoint reste
responsable de son autorisation, même si le code du module a déjà été téléchargé.
Chart.js chargé par Tampermonkey peut vivre dans un contexte différent du
module ES téléchargé. Depuis `wai-stats` 0.1.1, le module dessine lui-même ses
trois graphiques en SVG lorsque Chart.js n'est pas visible. Cette correction
ne demande pas de nouvelle version du userscript.
Le module 0.1.2 affiche au survol le jour ou l'heure et les valeurs des séries,
comme le tooltip indexé de Chart.js, pour les trois graphiques SVG.
Le module 0.1.3 adapte le tracé SVG à la largeur de chaque carte et élargit les
barres horaires des combats, sans modifier l'agrégation des données.

Le contrat hôte du module admin reste 2. Celui de la vue statistiques est 3 ;
son identifiant, sa version et son empreinte sont immuables pour une release.
Une nouvelle version annoncée par l'API est chargée à la prochaine ouverture,
sans publier un nouveau userscript. Un nouveau module de menu peut être annoncé
par le serveur sous le contrat hôte 3 et disposer d'une entrée sans modification
du cœur. Les modules nécessitant une nouvelle permission Tampermonkey ou une
nouvelle capacité hôte demandent, eux, une version du cœur.
Un ancien client peut continuer à appeler l'ancienne découverte pendant un
déploiement partiel. Publier l'image API compatible avant le userscript rc.30 ;
un rollback du client vers rc.29 conserve sa découverte schéma 2. Un rollback de
l'API seule pendant que rc.30 est actif fait échouer la vue statistiques avec un
message, sans bloquer collecte ni activation.

L'ouverture ou la fermeture invalide les requêtes tardives. Une nouvelle
ouverture redemande le descripteur et le code ; aucun cache persistant de code
n'est créé. La vue ouverte est revalidée au retour au premier plan et toutes
les 30 secondes. Une incompatibilité ou perte d'accès démonte le module et
affiche un refus avec reprise possible. Les droits de lecture restent contrôlés
par l'API de statut.

La découverte donne déjà la forme nécessaire à des permissions par joueur : elle
n'annonce que les modules autorisés, puis les endpoints contrôlent chaque
opération. Cette tranche n'ajoute pas de politique de permissions administrable :
les statistiques sont disponibles à tout credential actif. La simulation est
encore embarquée et son éventuel refus granulaire demanderait un contrôle sur
l'API de simulation, puis une adaptation de sa présentation.

## Données et présentation

La vue résume les dernières valeurs observées d'armée offensive, défensive et
de production nette, puis les combats enregistrés sur la période. Les graphiques
conservent leurs séries antérieures et la sélection de 24 h à 56 jours. La
mention « données observées par WAI » évite de présenter une absence de points
comme une activité nulle ou un état actuel garanti. Aucun nouvel indicateur
déduit de données privées n'est ajouté.

## Mesures et recette

Mesure locale sur le build non minifié rc.29 → rc.30, avant publication :

| Artefact | Avant | Après | Écart |
|---|---:|---:|---:|
| Userscript brut | 169 441 o | 172 600 o | +3 159 o |
| Userscript gzip | 41 074 o | 41 179 o | +105 o |
| Module statistiques | 0 o | 12 057 o | téléchargé seulement à l'ouverture |

Le socle générique compense ici les octets extraits de la vue. Le gain est dans
la distribution des versions et des nouveaux modules, et dans le fait que le
code de la vue n'est téléchargé qu'à l'ouverture. Chart.js 4.5.1 reste un
`@require` téléchargé au démarrage par Tampermonkey, notamment pour la composition de l'armée. Sa
suppression ou son remplacement demande une passe distincte et une mesure réelle
en navigateur. Les tests JSDOM vérifient que la vue n'est pas téléchargée avant
le clic, son affichage et son nettoyage ; ils ne prouvent pas l'import Blob sous
la CSP de Waar. La recette Chrome/Tampermonkey sur le couple API et userscript
rc.30, et l'essai Firefox encore reporté, restent à consigner avant déploiement.

## Ère en cours

Le serveur limite l'historique à l'ère Waar en cours (`wai_internal.eras`) et
réduit `period.bucketCount` pour que l'axe ne commence jamais avant elle. Un
combat est daté par son rapport, et non par sa seule collecte : un ancien rapport
relu après le changement d'ère reste exclu. Le module n'a pas à connaître la date.
