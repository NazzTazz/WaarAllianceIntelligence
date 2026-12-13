# Activation WAI par MP

La connexion du compte technique refuse un CAPTCHA dans le formulaire de login.
Un CAPTCHA dans le formulaire d'inscription ne bloque pas cette connexion.

Le formulaire de login peut porter une preuve de travail : un élément muni des
attributs `challenge` (adresse du défi) et `name` (champ à renseigner). Le compte
technique lit alors le défi, le résout et joint la preuve au login, comme le fait
un navigateur. Sans cet élément, la connexion reste celle décrite ci-dessus.

- L'adresse du défi est lue dans le formulaire : même origine, HTTPS, sans
  paramètre, réponse JSON de 4 Ko au plus, aucune redirection suivie. Elle est
  appelée une fois, avant l'envoi des identifiants et sans session ouverte.
- Seul l'algorithme `PBKDF2/SHA-256` est accepté, avec un défi signé, non expiré,
  un coût de 100 000 itérations au plus et un préfixe de 4 caractères hexadécimaux
  au plus. La résolution est bornée à dix secondes.
- Tout écart (autre algorithme, défi non signé ou expiré, deux éléments, nom de
  champ absent ou déjà utilisé, réponse non JSON) refuse l'opération avant l'envoi
  des identifiants, avec le cooldown habituel.

Niveau de preuve : contrat vérifié le 13/12/2026 sur une version de Waar non
encore déployée ; il n'a pas encore été observé en production.

Le reçu d'envoi doit contenir le message exact signé par l'ID technique, dans
une seule discussion dont `.dm-participants` correspond au pseudo exact du joueur.
Le profil numérique est relu pour recouper ce pseudo. L'en-tête HTML observé ne
fournit pas d'ID participant : aucun ID n'est déduit d'un avatar ou d'un texte libre.
La confirmation recontrôle le reçu, y compris après un envoi incertain ; si le
reçu manque ou désigne un autre participant, aucun credential n'est créé.

`POST /v1/activation/request` réserve un challenge pour un Bearer candidat
de 32 octets aléatoires (64 caractères hexadécimaux). Ce token est distinct du
credential actif et n'autorise aucune collecte avant confirmation.
`POST /v1/activation/confirm` vérifie le code du MP, le joueur et son alliance,
puis crée le credential et son unique scope dans une transaction PostgreSQL.
Le code contient 128 bits aléatoires et expire après dix minutes. Seules les
empreintes SHA-256 du code et du credential sont persistées.

## Configuration opérateur

Désactivé par défaut (`WAI_ACTIVATION_ENABLED=0`), sans besoin de secrets Waar.
Avant la première promotion, conserver les paramètres ci-dessous dans
`/opt/wai/activation.env` (root, mode 0600). Le déploiement standard charge ce
fichier persistant et `compose.activation.yaml` automatiquement, dès la création
du conteneur. Voir la procédure de [MEMBERSHIP.md](MEMBERSHIP.md).
Créer hors Git `/opt/wai/secrets/waartools_pseudo` et `waartools_password`.
Garder le répertoire `0700 root`, les deux fichiers `0600` appartenant à l'UID/GID
du processus API (`1000:1000` pour `USER node` dans l'image actuelle). Les secrets
Compose issus de fichiers sont des bind mounts : leur option `mode` ne corrige
pas un propriétaire hôte incompatible. Le déploiement réapplique `1000:1000` et
`0600` aux deux fichiers WaarTools existants, sans modifier leur contenu ni les
autres secrets opérateur. Vérifier leur lisibilité dans la candidate
sans afficher leur contenu, puis fournir :

- `WAI_ACTIVATION_ENABLED=1` ;
- `WAI_WAARTOOLS_PLAYER_ID` : ID exact du compte technique, contrôlé au login ;
- La politique de blocage et les habilitations sont gérées dans PostgreSQL selon
  la procédure [ADMINISTRATION.md](ADMINISTRATION.md).

Les joueurs explicitement « Sans Alliance » sur Waar sont admis après preuve
par code, sans liste individuelle. Les exclusions restent prioritaires. L'ancienne
variable `WAI_ACTIVATION_SOLO_PLAYERS` est ignorée et peut être supprimée.
Toutes les alliances sont autorisées par défaut, même les nouvelles. Seules les
exclusions explicites sont refusées. L'ancienne variable `WAI_ACTIVATION_ALLIANCES`
est ignorée et peut être supprimée ; son absence ne refuse personne.
Le service reste désactivé tant que `WAI_ACTIVATION_ENABLED` ne vaut pas `1`.
Secrets via `_FILE` uniquement ;
cookies en mémoire. Les routes du jeu sont fixes, sauf l'adresse du défi de
preuve de travail, lue dans le formulaire de login ; les redirections sont HTTPS
et de même origine. Un login HTTP 200, un autre compte, un CAPTCHA ou un DOM inconnu refusent
l'opération. La reconnexion est coordonnée et limitée, avec cooldown après échec.

Pour couper les MP, remettre `WAI_ACTIVATION_ENABLED=0` et recréer l'API.
Conserver `WAI_MEMBERSHIP_ENABLED=1` pour la
[synchronisation des alliances](MEMBERSHIP.md), indépendante des envois.
Les credentials existants et le [fallback manuel](CREDENTIALS.md) restent actifs.
Modifier la politique dans `/opt/wai/activation.env` : elle est conservée lors
des promotions suivantes. Un fichier absent sur une installation configurée
bloque la promotion avant remplacement de l'API.

## Limites, états et rétention

Réservations PostgreSQL partagées avant accès à Waar : un challenge/joueur/minute,
cinq/joueur/heure, soixante globalement/heure, dix requêtes/IP/heure et
cinq/candidat/heure. Les demandes refusées consomment aussi ces plafonds.
Configurer ces valeurs via `WAI_ACTIVATION_LIMIT_PLAYER_MINUTE`,
`WAI_ACTIVATION_LIMIT_PLAYER_HOUR`, `WAI_ACTIVATION_LIMIT_GLOBAL_HOUR`,
`WAI_ACTIVATION_LIMIT_IP_HOUR` et `WAI_ACTIVATION_LIMIT_CANDIDATE_HOUR`
(entiers de 1 à 10000, à fournir explicitement au conteneur).
La reprise du même candidat ne renvoie aucun MP. Confirmation : trente/IP/minute,
quinze/candidat/minute et cinq codes erronés/challenge.
`trustProxy=false` ignore les en-têtes forwarding : derrière Caddy, les demandes
partagent volontairement son budget IP. Adapter cette politique avant une ouverture
à grande échelle via `WAI_ACTIVATION_TRUST_PROXY_IPS` (IP exactes du proxy séparées
par des virgules), après vérification de son nettoyage des en-têtes entrants.
Les valeurs booléennes, wildcard et nombres de hops sont refusés.

États : `pending`, `sending`, `sent`, `uncertain`, `consumed`, `expired`, `failed`.
Aucun rejeu après timeout/crash d'envoi : la preuve éventuellement reçue reste
utilisable, sinon attendre l'expiration. Le code brut ne peut être reconstitué.
Une confirmation répétée après perte de réponse réussit uniquement si le credential
et son scope sont encore actifs. Les révocations historiques ne sont jamais purgées.

Les nouveaux challenges purgent preuves et compteurs anciens. Programmer aussi
une purge quotidienne avec le rôle de migration pour les périodes sans demandes :

```sql
DELETE FROM wai_internal.activation_challenges WHERE expires_at < now() - interval '1 day';
DELETE FROM wai_internal.activation_limits WHERE started_at < now() - interval '1 day';
```

Ne journaliser ni Bearer, corps de requête, password, CSRF, code, cookies, HTML ou MP.
Les erreurs API ne consignent que leur type et l'identifiant de requête.

## Parcours joueur

L'onboarding démarre sans clic si le credential est absent ou si le credential
global historique reçoit 401 ou `forbidden_scope`. Un credential individuel
refusé n'est pas remplacé automatiquement ; les refus d'alliance et
vérifications en attente reprennent sans nouveau MP.
Depuis RC26, une attente d'appartenance après confirmation reste en
« Configuration » avec cinq reprises espacées de 30 secondes. Le candidat
confirmé est conservé localement pour terminer le register sans nouvelle
confirmation ni nouveau MP, y compris après fermeture ou expiration du code.
Ce marqueur local n'accorde aucun accès : le serveur revalide toujours le
credential avant son enregistrement définitif. Révocation et changement de
compte interrompent la finalisation.
Un credential
historique accepté ne déclenche aucun MP. Pendant le parcours automatique, la boîte
WAI affiche « Configuration » avec un indicateur animé, sans dialogue ni alerte.
Les refus `activation_account_blocked` et `activation_alliance_denied` affichent
leur message dans la boîte ; une réponse de refus n'est pas une panne API.
Les textes par défaut et leurs remplacements ciblés sont administrables.
Une seule tentative automatique est lancée par page. Les échecs sont conservés
dans GM pendant une minute (cinq minutes pour un refus) pour éviter les relances
à chaque navigation. Le bouton « Reprendre l’activation par MP » du panneau WAI
permet une reprise manuelle immédiate. Aucun menu du gestionnaire de userscripts
n'est enregistré. Une navigation reprend automatiquement le candidat en attente,
y compris après confirmation, sous les mêmes contrôles serveur.

Un challenge `failed` ou `expired`, conservé localement ou renvoyé par le serveur,
est remplacé automatiquement une seule fois par tentative. Un envoi `uncertain`
reste vérifié avec le même challenge, sans renvoi de MP.

GM conserve le
candidat et le challenge séparément pour reprendre sans remplacer un accès existant
après refus. Web Locks coordonne les onglets d'une même installation.
Les credentials activés ou importés sont stockés par ID joueur dans GM. La clé
globale historique reste un fallback de lecture, sans être écrasée par une nouvelle
activation : passer d'un compte à l'autre ne remplace plus son credential.
Le lecteur interroge `/messages` toutes les dix secondes, seulement dans l'onglet
visible, jusqu'au TTL. Il examine vingt discussions et trente messages/discussion
du HTML initial ; aucun historique AJAX n'est chargé. Auteur ID exact, challenge,
expiration et corps strict requis ; citations, liens et transferts refusés.

Si le MP manque dans cette fenêtre, reprendre via le bouton WAI et saisir le code dans
le dialogue. Après trois échecs de lecture, le parcours automatique affiche un message ;
la saisie reste disponible dans le parcours manuel. Le GET de la boîte peut modifier les
compteurs de lecture selon le jeu. Après register accepté et sauvegarde du credential,
un nettoyage séparé relit le MP exact et utilise l'action Waar « Quitter cette
discussion » côté joueur. Le compte bot n'est jamais utilisé pour le nettoyage.
Une discussion ambiguë, contenant plusieurs messages ou un lien inattendu reste
intacte. La copie WaarTools est conservée. Une panne de nettoyage conserve l'accès
et autorise une nouvelle tentative après navigation et register réussi.
Le bouton d'import du panneau reste disponible pour le token fourni par l'opérateur.

Le profil public prouve l'alliance à la demande et à la confirmation. Une absence
d'indicateur n'est jamais assimilée à un joueur solo. Un changement d'alliance ou
des installations actives dans une autre alliance imposent une revue opérateur.
Aucun scope historique n'est accumulé, aucun suivi continu d'appartenance promis.

## Avant ouverture

Les fixtures sont synthétiques : HTTP réel, CSRF/cookies, DOM réel, PostgreSQL 17.
Avant activation réelle sur la candidate, vérifier connexion, profil d'un membre,
destinataire exact et MP vers le seul joueur explicitement désigné par l'utilisateur.
Aucun secret, export HTML, ID réel ou message réel ne doit être committé.
Une recette locale verte ne vaut pas validation VPS ou envoi en production.
