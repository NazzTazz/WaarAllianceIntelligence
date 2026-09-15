# Spec Sol — Administration injectée et appartenance vérifiée

Statut : tranche suivante, spécifiée le 15 septembre 2026 avec le propriétaire.
Cette spec ne demande ni déploiement ni tag automatique. Elle succède à la recette
et à la publication RC24 de l'onboarding automatique par MP.

## 1. Résultat attendu

L'administration de WAI se fait **dans Waar**, par une vue injectée par le
userscript, comme la vue Stats. Le VPS ne sert **aucune page d'administration** :
il expose seulement les routes JSON nécessaires et conserve les décisions.

Les changements d'alliance deviennent transparents. Le compte WaarTools permet
au serveur de vérifier l'appartenance réelle, sans nouveau MP ni intervention
du joueur à chaque mouvement. La preuve initiale d'identité reste acquise.

Respecter [AGENTS.md](AGENTS.md), [le workflow](DEVELOPMENT-WORKFLOW.md),
[le périmètre](PROJECT-BOUNDARIES.md) et
[les invariants VPS](VPS-MIGRATION-ARCHITECTURE.md).

## 2. Décisions produit validées

- Deux rôles privilégiés : **Administrateur** et **Mainteneur**.
- Seul un mainteneur nomme ou retire des administrateurs et des mainteneurs.
- Le premier mainteneur est le joueur **958**, désigné par le propriétaire.
- Les rôles sont liés à l'ID joueur ; ils ne dépendent ni de son alliance ni
  d'un navigateur particulier.
- **Toutes les alliances sont autorisées par défaut**, y compris les nouvelles.
  On retire l'autorisation au cas par cas en cas d'abus.
- Les solos sont autorisés après authentification, sauf blocage individuel.
- Un blocage individuel prime sur la décision concernant l'alliance.
- Chaque motif possède un texte par défaut, avec override facultatif par joueur
  bloqué ou par alliance interdite. Retirer l'override rétablit le défaut.
- Une interdiction touche aussi les installations déjà activées, dès le prochain
  appel API. Le déblocage rétablit l'accès sans nouveau MP.
- Pendant l'onboarding et les vérifications d'appartenance, afficher simplement
  **Configuration** avec un indicateur animé. Aucun dialogue automatique.
- Les détails des incidents de session WaarTools vont dans les logs opérateur,
  pas dans une alerte au joueur. Réessayer automatiquement avec temporisation.
- Un refus d'accès ne doit jamais être présenté comme « Erreur API » ou
  « API indisponible » lorsque le serveur a correctement répondu.

## 3. Responsabilités et amorçage

| Opération | Joueur | Administrateur | Mainteneur |
|---|---|---|---|
| Consulter ses capacités et son état d'accès | oui | oui | oui |
| Accéder à la vue Administration | non | oui | oui |
| Autoriser/interdire une alliance | non | oui | oui |
| Bloquer/débloquer un joueur ordinaire | non | oui | oui |
| Modifier les textes par défaut et overrides | non | oui | oui |
| Consulter l'historique administratif | non | oui | oui |
| Attribuer/retirer les deux rôles privilégiés | non | non | oui |

Garde-fous de mise en œuvre :

- Les droits sont vérifiés côté serveur pour chaque opération ; masquer un
  bouton ne constitue pas une autorisation.
- Un administrateur ne doit pas pouvoir neutraliser un mainteneur par un blocage
  individuel. Réserver les blocages de comptes privilégiés aux mainteneurs.
- Empêcher transactionnellement la suppression, rétrogradation ou le blocage du
  dernier mainteneur utilisable, y compris avec deux requêtes concurrentes.
- L'interdiction d'une alliance suspend les données de jeu, mais ne doit pas
  supprimer à elle seule l'accès administratif d'un titulaire authentifié.
  Cela permet de corriger une interdiction sans ajouter une interface sur le VPS.
  Le blocage individuel continue de s'appliquer ; le dernier mainteneur est protégé.
- Prévoir une commande opérateur idempotente pour amorcer le rôle du joueur 958
  sur un compte déjà authentifié. Pas d'endpoint public « devenir mainteneur »,
  pas d'attribution par pseudo, pas de rôle déclaré par le client.
- Garder l'ID de bootstrap dans les instructions opérateur ; ne pas recopier de
  données de compte réel dans les fixtures. Employer des IDs synthétiques en tests.
- Le bootstrap ne réattribue pas le rôle à chaque démarrage après une révocation
  volontaire. Documenter une récupération opérateur explicite et auditée.

## 4. Autorisation et messages

### Modèle de décision

Les décisions administratives deviennent la source de vérité en PostgreSQL :

1. Credential révoqué ou inconnu : refus d'authentification existant.
2. Compte bloqué : refus individuel et message correspondant.
3. Appartenance à vérifier : état Configuration, sans droit supposé.
4. Alliance courante interdite : refus d'alliance et message correspondant.
5. Sinon : accès autorisé dans le périmètre serveur courant.

Une alliance sans enregistrement d'interdiction est autorisée. Un joueur sans
enregistrement de blocage n'est pas bloqué. Ne pas transformer une absence dans
l'ancienne allowlist en interdiction lors de la migration.

Le blocage administratif est **distinct de la révocation du credential**.
Bloquer suspend les usages ; débloquer ne ressuscite jamais un credential
révoqué. Les installations encore valides retrouvent leur accès automatiquement.

### Textes

Deux défauts globaux au minimum : `account_blocked` et `alliance_denied`.
L'override individuel ne remplace que le motif individuel ; l'override alliance
ne remplace que le motif alliance. Si les deux s'appliquent, utiliser le premier.

Texte brut, sans HTML ni Markdown exécutable, rendu avec `textContent`.
Valeur vide après trim : suppression de l'override. Un défaut global ne peut pas
être vide. Prévoir une limite explicite commune au client et au serveur
(proposition : 2 000 caractères), des retours à la ligne et un aperçu.

Une réponse de refus contient un code stable et le message public résolu par le
serveur. Ne jamais renvoyer une note interne à la place du message public.
Les modifications prennent effet au prochain appel, y compris sur les refus
déjà affichés : le client continue un contrôle léger temporisé de son état.

## 5. Changement d'alliance transparent

### Identité durable, appartenance révisable

Le MP prouve la maîtrise du compte joueur. La lecture serveur via WaarTools
prouve son alliance actuelle. Un client peut signaler un changement mais ne
peut jamais accorder lui-même un périmètre.

Déclencheurs de vérification :

- changement déclaré par le client ;
- appartenance absente ou preuve périmée côté serveur ;
- vérification périodique pendant l'utilisation, mutualisée entre installations.

Cadence proposée : preuve valable au maximum 15 minutes, configurable côté
serveur. Une déclaration différente invalide l'usage de la preuve précédente
et impose une vérification immédiate. Le serveur ne dépend pas du signalement
du client pour finir par constater un départ.

### Transition

1. Suspendre les échanges de données d'alliance et afficher Configuration.
2. Résoudre l'ID joueur, son profil et son alliance via l'adaptateur WaarTools.
   Accepter le solo seulement sur un indicateur explicite du jeu.
3. Sous verrou par joueur, remplacer les périmètres de ses installations actives
   par l'appartenance vérifiée, puis évaluer les interdictions en base.
4. Reprendre sans saisie ni nouvelle preuve MP si autorisé ; sinon afficher le
   message de refus. Conserver la preuve d'identité pour permettre le déblocage.

Ne pas réactiver une installation révoquée. Ne pas créer une installation à
partir d'une simple lecture de profil public. Une nouvelle installation doit
toujours accomplir la preuve MP ; un credential historique encore valide peut
servir de preuve d'identité existante selon son rattachement serveur.

Remplacer de manière coordonnée les refus actuels « un scope actif existe dans
une autre alliance » dans `activation.ts` et `activation_confirm` : ajouter une
migration, ne jamais éditer la migration 0004 partagée. Le nouveau mécanisme ne
doit pas rouvrir l'ancien RPC de provisioning non prouvé au rôle applicatif.

### Données et concurrence

- Un seul périmètre courant par joueur et installation ; aucun cumul d'alliances.
- Les rapports gardent leur alliance d'origine. Changer d'alliance ne les partage
  jamais rétroactivement avec la nouvelle.
- Conserver les règles existantes d'accès personnel aux rapports collectés par
  le joueur ou le concernant ; ne pas confondre cet accès avec celui d'alliance.
- Une requête tardive d'un ancien onglet ne doit ni rétablir l'ancien scope ni
  déposer un lot dans la mauvaise alliance. Rattacher les lots au contexte de
  collecte ; en cas de contexte périmé, refuser la publication sans reclassifier
  silencieusement les données. Préserver la file locale jusqu'à décision sûre.
- Une requête de données doit appliquer l'autorisation courante au moment de son
  exécution. Les requêtes commencées avant une décision administrative suivent
  une frontière transactionnelle documentée ; ne pas promettre d'effacer une
  réponse déjà livrée au navigateur.
- Éviter les connexions et scrapes concurrents : coordination interprocessus en
  base, cache de preuve par joueur, backoff et quota global sur WaarTools.
- Si la preuve ne peut être renouvelée, ne pas continuer indéfiniment à servir
  une ancienne alliance. Garder Configuration et réessayer automatiquement,
  sans afficher au joueur un diagnostic technique du bot.

## 6. Surface injectée

Réutiliser l'intégration de la vue Stats : entrée **Administration WAI**, vue
native à la page, fermeture restaurant l'interface Waar, sans nouvel onglet VPS.

Sections proposées :

1. **Joueurs** : recherche par ID/pseudo connu, état, blocage/déblocage, override.
2. **Alliances** : recherche, autorisation par défaut, exclusions, override.
3. **Messages** : édition des deux textes par défaut et aperçu.
4. **Responsabilités** : titulaires et gestion des rôles, mutations mainteneur seul.
5. **Historique** : décisions datées, auteur, cible, anciennes/nouvelles valeurs.

Pagination et recherche bornées. Afficher les ID pour lever les homonymies ; ne
pas utiliser le pseudo comme clé. Confirmer les mutations sensibles avec une
description de la cible et de l'effet. Éviter les doubles soumissions et détecter
les éditions concurrentes (version de ligne ou équivalent).

Les capacités proviennent du serveur. Une révocation de rôle retire les actions
et ferme la vue au prochain contrôle ; une requête forgée doit déjà être refusée.
Le changement de compte Waar invalide toute vue, requête et donnée privilégiée
de l'ancien compte. Ne pas laisser de liste administrative en cache visible.

## 7. API, stockage et audit

Sol propose les noms précis des routes en gardant les conventions du dépôt.
Capacités requises :

- état d'accès et capacités du joueur, accessible avec credential valide même
  lorsque les données de jeu sont suspendues ;
- signalement/revérification de l'appartenance, sans droit issu du corps client ;
- lecture/mutation des exclusions, messages et rôles ;
- historique administratif paginé.

Tous les handlers exigent le Bearer WAI, résolvent l'identité via la base et
appliquent les contrôles de rôle côté serveur. Les credentials historiques
éventuellement partagés ne doivent pas permettre d'usurper un mainteneur en
changeant `source_player_id` : exiger une installation individuelle prouvée pour
les opérations privilégiées ou un rattachement équivalent non ambigu.

Prévoir des tables séparées pour rôles, exclusions/overrides, défauts de message,
preuves d'appartenance et journal administratif. Les noms sont laissés à Sol.
Privilèges SQL minimaux, migrations append-only, reconstruction PostgreSQL vide.

Chaque mutation écrit son audit dans la même transaction : auteur résolu côté
serveur, cible, action, avant/après, date et identifiant de requête. Aucun Bearer,
code MP, cookie, mot de passe ni corps HTML du jeu dans cet historique ou les logs.
Limiter l'audit aux informations administratives WAI nécessaires.

Les exclusions en base remplacent les variables d'exclusion
`WAI_ACTIVATION_DENIED_ALLIANCES` et `WAI_ACTIVATION_EXCLUDED_PLAYERS` de RC24.
Conserver les exclusions explicites existantes lors de cette transition ;
l'ancienne allowlist `WAI_ACTIVATION_ALLIANCES` est déjà ignorée.
Documenter le retrait des variables devenues sans effet. Ne pas attribuer une autorisation implicite aux
comptes techniques : WaarTools reste exclu de l'onboarding ordinaire.

## 8. Compatibilité et exploitation

- Partir de main après les corrections RC24 ; conserver leur login et leurs
  permissions de secrets, leurs credentials GM par joueur et la reprise des
  challenges échoués. Aucun accès au code privé de Waar n'est requis.
- Documenter les changements de contrat et la version minimale client. Ne pas
  incrémenter arbitrairement une version puis annoncer RC23 compatible sans test.
- Les anciens clients ne peuvent contourner les exclusions ou conserver un scope
  obsolète. Si une mise à jour est nécessaire, la signaler explicitement.
- Garder le provisioning manuel comme secours opérateur ; aucune console web VPS.
- Documenter migrations, bootstrap 958, sauvegarde, restauration et rollback.
- Ne pas générer une nouvelle preuve MP à chaque interdiction, panne ou changement
  d'alliance. Les quotas d'envoi protègent toujours le compte technique.
- Ne pas taguer ni déployer par simple effet du merge de cette tranche.

## 9. Recette obligatoire

1. Joueur ordinaire : aucun menu admin ; appels directs admin refusés.
2. Administrateur : exclusions/messages utilisables ; toute mutation de rôle
   refusée, même forgée. Pas de blocage d'un mainteneur.
3. Mainteneur : nomination/révocation des deux rôles ; dernier mainteneur protégé,
   y compris lors de mutations simultanées. Bootstrap idempotent et audité.
4. Nouvelle alliance inconnue : autorisée sans intervention. Solo : idem.
5. Alliance interdite : nouvelles et anciennes installations bloquées au prochain
   appel ; message par défaut puis override ; reprise automatique au déblocage.
6. Blocage joueur prioritaire, suppression d'override, texte contenant du HTML
   affiché littéralement. Modification visible pendant un refus déjà en cours.
7. Credential révoqué : aucun déblocage administratif ne le ressuscite.
8. Alliance A vers B, A vers solo, solo vers B : aucun clic ni nouveau MP,
   scopes remplacés pour toutes les installations actives, rôles conservés.
9. Changement non signalé : détecté au renouvellement serveur. Appartenance
   déclarée mensongère ou ambiguë : aucun nouveau droit.
10. Ancien onglet/lot et requêtes concurrentes : aucun partage entre A et B ;
    accès personnel aux rapports conforme aux règles existantes.
11. WaarTools indisponible/session expirée : Configuration et reprise temporisée,
    diagnostic sans secret dans les logs, aucune alerte technique au joueur.
12. Changement de compte dans le navigateur : aucune donnée/action admin résiduelle.
13. Test bout en bout de la vue injectée, API et PostgreSQL ; migrations depuis
    une base vide ; suites requises par AGENTS.md et CI verte avant livraison.

Livrer en PR(s) cohérentes avec documentation opérateur, sources modulaires et
userscript régénéré ensemble. Les preuves réelles de recette restent hors Git ;
les tests et fixtures utilisent exclusivement des données synthétiques.
