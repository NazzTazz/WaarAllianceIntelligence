# Séparation des modules et chargement dynamique WAI

Date : 16 septembre 2026.
Statut : proposition de design à évaluer après T2 ; aucune extraction métier
n'est engagée par cette note. Le périmètre de l'[issue #131](https://github.com/NazzTazz/WaarAllianceIntelligence/issues/131)
reste inchangé. Le suivi des travaux demeure dans les issues et PR.

## Intention et état actuel

Réduire le code chargé au démarrage et isoler les fonctions occasionnelles en
conservant un cœur fiable. Une fonction est téléchargée lorsqu'elle est utile
et, lorsque nécessaire, autorisée par le serveur. Disponibilité du code,
chargement à la demande et autorisation des opérations sont trois décisions
distinctes.

La [PR #135](https://github.com/NazzTazz/WaarAllianceIntelligence/pull/135) a introduit
le module admin distant et un gestionnaire limité à un module. Son mécanisme et
ses preuves sont décrits dans [ADMIN-MODULE-POC.md](ADMIN-MODULE-POC.md).
Les fonctions de collecte, d'activation et d'interface restent embarquées dans
le userscript. Le chargement distant a été démontré sous Chrome/Tampermonkey ;
la recette Firefox reste reportée, sans compatibilité déclarée acquise.

## Frontières proposées

| Composant | Responsabilité | Déclenchement proposé |
|---|---|---|
| Cœur permanent | Identité, stockage du credential par joueur, transport, loader, état minimal du panneau, reprise et import manuel de secours | Démarrage |
| Activation MP | Parcours de preuve d'identité et reprise d'une activation en cours | Installation nécessitant une activation, selon les règles existantes |
| Collecte et journal | Inspection, collecte, file persistante, synchronisation et indicateurs de prise en compte | Identité et contexte de collecte validés ; orchestration selon les pages et cycles nécessaires |
| Simulation | Actions et présentation des résultats WAI | Première utilisation d'une action de simulation |
| Statistiques | Vues et graphiques | Ouverture des statistiques |
| Administration | Vue et actions privilégiées | Découverte autorisée par le serveur ; ouverture de la vue selon le contrat retenu |

Le credential reste géré par le cœur : une interface de configuration peut
évoluer séparément, mais charger son gestionnaire ne doit pas nécessiter le
credential qu'il est censé fournir. Le cœur conserve de quoi afficher un échec,
proposer la mise à jour et importer un credential manuellement si un module
est indisponible.

Collecte, file et synchronisation forment initialement une seule unité métier.
Une navigation ne doit ni supprimer les lots en attente ni empêcher leur reprise.
Leur extraction doit préserver le contexte d'origine de chaque lot, la coordination
entre onglets et les garanties de T0.5. Le cœur publie les changements d'identité
et de contexte ; il ne réinterprète pas les observations.

Le module de simulation désigne l'intégration WAI. Cette séparation ne déplace
pas le simulateur public et ne crée pas une nouvelle implémentation des règles
de combat. Les statistiques consomment des capacités du cœur et de l'API ; elles
ne dépendent pas directement d'un module de collecte déjà monté.

## Transport et exécution

Pour les modules authentifiés, prolonger le mécanisme T1 :

1. Le cœur demande les descripteurs autorisés à l'API fixe.
2. Un déclencheur local choisit parmi ces descripteurs la fonction utile.
3. Le transport du cœur télécharge le code depuis un chemin construit avec
   l'identifiant et la version validés ; aucune URL arbitraire du descripteur
   n'est suivie. L'API vérifie à nouveau l'autorisation.
4. Le loader vérifie MIME, taille, empreinte SHA-256 et compatibilité du contrat,
   puis utilise Blob et import ES natif, comme dans T1.
5. Après vérification des exports et du contexte encore courant, le cœur monte
   le module avec ses seules capacités nécessaires.

Le Bearer reste dans le transport du cœur : origine API fixe, pas de cookie,
redirections refusées et URL finale contrôlée. Il n'est transmis ni au module,
ni au DOM, ni à une URL ou un pont accessible à la page. Les lectures du jeu
nécessitant la session Waar sont des opérations distinctes, bornées par le cœur ;
elles ne réutilisent pas le transport Bearer destiné à l'API WAI.

Les modules reçoivent des opérations nommées et limitées, plutôt qu'une primitive
« requête vers n'importe quelle URL ». L'hôte actuel n'expose que `getProof()` :
les capacités métier futures devront être définies et versionnées explicitement.
Le regroupement de plusieurs modules nécessitera aussi une évolution du contrat
de découverte, actuellement limité à un descripteur.

Le chargement de l'activation MP pose un cas de démarrage particulier : un
credential valide n'existe pas encore. Les routes T1 authentifiées ne peuvent
donc pas être utilisées telles quelles. Avant cette extraction, définir une
distribution publique du seul code d'activation, versionnée et limitée à la même
origine maîtrisée, ou conserver ce code embarqué. La disponibilité publique de
ce code n'accorde aucun droit : les endpoints d'activation conservent leurs
preuves, limites et refus. Ne jamais ouvrir les modules privilégiés pour résoudre
ce problème de démarrage.

Le SHA-256 lie le descripteur au code ; il ne constitue pas une signature
indépendante du serveur. Un module importé est du code WAI de confiance exécuté
dans le navigateur, pas du code tiers isolé par une sandbox. L'interface étroite
limite le couplage ; les endpoints restent la frontière d'autorisation.

## Cycle de vie et défaillances

Conserver un contrat court : version hôte, identité/contexte courant, racine DOM
si nécessaire, signal d'annulation, capacités et fonction de nettoyage. Aucun
effet de bord à l'import ; événements, timers et requêtes appartiennent au montage.
Le nettoyage est idempotent. Le loader mutualise les chargements concurrents d'un
même module et refuse les montages multiples.

Un changement de compte ou une perte d'autorisation annule les requêtes,
invalide les réponses tardives et retire la vue concernée. Un import natif déjà
engagé peut finir ; son résultat ne doit pas être monté dans un nouveau contexte.
La revalidation doit précéder la réactivation des actions au retour au premier
plan. Chaque opération serveur contrôle ses droits, même si le code a été copié
ou demeure en mémoire.

Une panne d'un module optionnel ne bloque pas les fonctions indépendantes.
Le cœur affiche un état compréhensible et propose une reprise bornée. Une panne
de collecte reste visible ; la file persistante n'est pas purgée. L'absence d'un
module ou son incompatibilité ne doit jamais être présentée comme un succès.

## Versions, publication et limites de complexité

Associer explicitement version du cœur/contrat hôte, version du module et
empreinte dans chaque release. Ne pas remplacer les octets d'une même version.
Lors d'une évolution, préciser si le serveur conserve une version compatible
pour les anciens cœurs ou exige leur mise à jour ; refuser proprement les autres
combinaisons. Tester les déploiements partiels et le rollback du couple
userscript/image API, y compris pour un onglet déjà ouvert.

Commencer sans cache persistant de code ni mise à jour automatique à chaud d'un
module actif. Toute politique de cache future doit distinguer octets disponibles
et autorisation fraîche. Les réponses administratives restent sans cache partagé
et sans persistance de données administratives côté client.

Maintenir quelques modules connus et autonomes, sans dépendances directes entre
eux, registre de plugins tiers, résolution de graphe ou bus d'événements général.
Les permissions Tampermonkey restent portées par les métadonnées du userscript ;
une nouvelle permission peut nécessiter une nouvelle version du cœur.

## Évaluation progressive

Terminer T2 dans son périmètre. Évaluer ensuite l'extraction des statistiques,
puis éventuellement de la simulation, avant le parcours MP et la collecte.
Cet ordre est une recommandation, pas un engagement de livraison.

Mesurer avant/après les octets et requêtes au démarrage, le délai de première
ouverture, les erreurs de chargement et le coût de maintenance du contrat.
Conserver une extraction seulement si le gain justifie ces coûts.

Pour chaque extraction, vérifier chargement uniquement au bon déclencheur,
refus des accès directs non autorisés, isolation des pannes, nettoyage, changement
de compte, retrait de droit, réponses tardives, versions incompatibles et rollback.
Les essais navigateur réels complètent les tests de transport et de cycle de vie ;
ils ne sont pas remplacés par une simulation JSDOM. Les garanties de collecte et
d'authentification existantes restent couvertes pendant la migration.
