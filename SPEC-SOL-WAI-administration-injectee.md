# Spec Sol — Administration injectée et appartenance vérifiée

Statut : tranche suivante, spécifiée le 15 septembre 2026 avec le propriétaire.
Décision de distribution révisée le 16 septembre 2026 : userscript unique,
panneau d'informations commun et interfaces fournies par le serveur.
Cette spec ne demande ni déploiement ni tag automatique. Elle succède à la recette
et à la publication RC24 de l'onboarding automatique par MP.

## 1. Résultat attendu

L'administration de WAI se fait **dans Waar**, par une vue fournie par le serveur
et affichée par l'unique userscript WAI. Le VPS ne sert **aucune page
d'administration autonome** : il expose des fragments HTML authentifiés et les
routes nécessaires aux opérations. Le navigateur reste sur Waar.

Le userscript public ne doit pas révéler que l'administration s'opère par son
intermédiaire : aucun écran, libellé, rôle, nom de route ou branche conditionnelle
spécifique à l'administration dans ses sources embarquées ou son artefact. Il
contient seulement un panneau d'informations et un mécanisme générique de
navigation et de formulaires. Le serveur fournit le contenu selon les droits.

Les changements d'alliance deviennent transparents. Le compte WaarTools permet
au serveur de vérifier l'appartenance réelle, sans nouveau MP ni intervention
du joueur à chaque mouvement. La preuve initiale d'identité reste acquise.

Respecter [AGENTS.md](AGENTS.md), [le workflow](DEVELOPMENT-WORKFLOW.md),
[le périmètre](PROJECT-BOUNDARIES.md) et
[les invariants VPS](VPS-MIGRATION-ARCHITECTURE.md).

## 2. Décisions produit validées

- Un seul userscript, identique pour tous les joueurs ; aucun compagnon privé.
- Un conteneur `#wai-message` en bas de la barre WAI reçoit les annonces du serveur.
  Le serveur y ajoute le lien **Admin WAI** pour les titulaires autorisés.
- Les écrans et actions d'administration sont définis côté serveur ; aucun
  téléchargement de JavaScript administratif ni chargeur de modules dans le client.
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

## 6. Panneau commun et surface injectée

### Distribution et parcours

Le userscript place `#wai-message` en bas de sa barre. Il appelle `GET /v1/panel`
(le `/panel` discuté avec le propriétaire, sous le préfixe API existant) par
`GM.xmlHttpRequest`, avec le Bearer de l'installation courante dans l'en-tête
Authorization. Le serveur retourne un fragment `text/html; charset=utf-8` :

- joueur ordinaire : annonces/informations uniquement, ou `204 No Content` ;
- administrateur ou mainteneur autorisé : informations et lien **Admin WAI**.

Une réponse vide masque le conteneur. Les annonces sont une fonction ordinaire
du panneau, pas un prétexte contenant des marqueurs administratifs cachés. Leur
édition peut rester une configuration opérateur pour cette tranche ; aucun
éditeur d'annonces supplémentaire n'est requis.

Le lien reçu porte un `href` vers l'endpoint administratif et un attribut
générique `data-wai-view`. Le client intercepte ce lien, charge son fragment par
XHR authentifiée et l'affiche dans une surface générique intégrée à Waar. Le même
mécanisme peut ouvrir le détail d'une annonce. La fermeture restitue l'interface
du jeu, comme pour Stats ; elle ne navigue pas vers une page sur le VPS.

Les formulaires reçus portent `data-wai-form`, une destination `action` et une
méthode. Un gestionnaire générique sérialise les champs, transmet la requête et
affiche le fragment de résultat. Les lectures utilisent GET, les mutations POST,
avec corps `application/x-www-form-urlencoded` et limites serveur explicites.
Les champs de confirmation, de version de ligne et d'idempotence sont fournis
par le serveur. Une confirmation sensible est une étape rendue par le serveur ;
aucune mutation au simple chargement d'un lien. Bloquer les doubles soumissions
côté client et dédupliquer les mutations côté serveur.

Les noms des endpoints administratifs ne sont présents que dans les fragments
autorisés. Le client ne possède ni registre d'actions administratives, ni liste
de rôles, ni test `isAdmin`. Les champs et libellés spécifiques sont absents du
bundle, de ses métadonnées, ressources, cartes de sources et messages de console.
Le serveur ne renvoie aucune capacité administrative, même désactivée, dans les
réponses ordinaires destinées aux joueurs sans droits.

Cette décision remplace la proposition de module JavaScript séparé évoquée dans
la PR #130. Cette PR est une maquette visuelle : sa validation ne vaut pas recette
du protocole, de l'authentification ou des contrôles serveur.

### Contrat de rendu et de transport

- Les fragments sont des gabarits serveur ; pseudos, messages et autres valeurs
  variables sont échappés. Les messages de refus restent du texte brut.
- Avant insertion, appliquer un assainisseur éprouvé avec liste positive de
  balises et attributs : texte, tableaux, liens, formulaires et champs nécessaires.
  Interdire scripts, attributs `on*`, `iframe`, `object`, `embed`, `base`, SVG,
  styles libres et ressources externes. Classes et attributs `data-wai-*` admis
  sont définis par le contrat générique. Aucun `eval` ni script distant exécuté.
- Limiter les fragments aux conteneurs WAI et préfixer leurs identifiants ; ne pas
  laisser leur contenu détourner les sélecteurs, formulaires ou objets du client.
  Le filtrage HTML ne remplace jamais les autorisations serveur.
- Résoudre les destinations relatives contre l'origine de l'API, jamais contre
  Waar. Accepter uniquement HTTPS, l'origine API configurée et le préfixe `/v1/`,
  sans credentials dans l'URL. Refuser les destinations externes, `javascript:`,
  `data:`, ainsi que `formaction`/`formmethod` non prévus par le contrat.
- Les requêtes de fragments et formulaires refusent les redirections ; utiliser
  le mode de transport Tampermonkey qui le garantit et le tester avant livraison.
  Ne pas se contenter de vérifier l'URL finale après l'envoi d'un Bearer. Les
  endpoints retournent directement le résultat, sans redirection après POST.
- Aucun Bearer dans une URL, un attribut HTML, un champ caché ou les logs. Il
  reste dans le stockage GM du userscript. Pas de pont via `postMessage`,
  `unsafeWindow` ou événement DOM exposant le credential ou un proxy XHR arbitraire.
- Réponses personnalisées avec `Cache-Control: private, no-store`, sans cache
  CDN ; aucune liste ou fragment privilégié persisté dans GM ou localStorage.
  Les réponses d'erreur suivent les mêmes règles ; aucun corps serveur inattendu
  n'est inséré comme HTML. Versionner le contrat générique via un en-tête de
  réponse ; une version non prise en charge ferme la vue et demande une mise à jour.

### Identité, révocation et visibilité

`/v1/panel` résout l'identité individuelle depuis le Bearer et la base. Un
`source_player_id` envoyé par le client ne choisit jamais le titulaire du rôle.
Un credential historique partagé peut recevoir les annonces, mais aucun lien,
fragment ou droit administratif tant que son identité n'est pas prouvée de façon
individuelle et non ambiguë. Chaque endpoint de lecture ou mutation refait les
contrôles d'identité, de blocage individuel et de rôle ; connaître l'URL ou copier
un formulaire n'accorde aucun droit.

Le panneau et les droits administratifs restent consultables malgré une alliance
interdite ou une vérification d'appartenance en attente, conformément à la section
3. Ils n'accordent aucun accès aux données de jeu suspendues. Un blocage individuel
retire le lien et interdit l'administration. Un Bearer invalide ou révoqué reçoit
401 ; une opération administrative non autorisée reçoit 403.

Rafraîchir le panneau et, lorsqu'elle est ouverte, revalider la vue au plus toutes
les 30 secondes pendant l'utilisation, ainsi qu'au retour au premier plan avant
de réactiver ses actions. Le contrôle de vue utilise son endpoint générique de
revalidation fourni par le serveur ; il ne dépend pas d'un rôle codé dans le client
et préserve les saisies si l'accès reste permis. En cas de refus, retirer la vue,
ses données et ses actions. En cas d'échec de revalidation, masquer la vue et
suspendre les actions jusqu'à réussite, avec reprise temporisée.

À chaque changement de compte ou identité devenue incertaine, vider immédiatement
le panneau et la vue, annuler les requêtes en vol et changer la génération du
contexte client. Ignorer toute réponse d'une ancienne génération, même si son
annulation est arrivée trop tard. Les requêtes serveur restent rattachées à
l'identité du Bearer ; appliquer la frontière transactionnelle de la section 5.

La garantie concerne le userscript public et son fonctionnement chez un joueur
ordinaire. Elle ne promet pas le secret face à un responsable qui reçoit le HTML,
ni face au code de la page qui peut observer le DOM injecté. La spec et la maquette
publiques révèlent déjà le concept ; aucune réécriture de cet historique n'est
demandée. L'absence de références dans le client est une contrainte de distribution,
jamais la protection des routes.

### Écrans administratifs fournis par le serveur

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

Le serveur compose ces écrans selon les capacités vérifiées. Le client applique
uniquement le contrat générique de rendu, transport et cycle de vie ci-dessus.

## 7. API, stockage et audit

`GET /v1/panel` est le point d'entrée commun. Sol propose les noms des routes de
fragments et d'opérations en gardant les conventions du dépôt ; elles ne sont
jamais ajoutées comme constantes dans les sources du userscript.
Capacités requises :

- état d'accès du joueur et panneau d'informations, accessibles avec credential
  valide même lorsque les données de jeu sont suspendues ; les capacités
  administratives restent résolues côté serveur et composent les fragments ;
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
14. Artefact public : aucun écran, rôle, lien, route, ressource ou branche propre
    à l'administration ; contrôler le graphe des imports et les fichiers de
    release, pas seulement une recherche du mot « admin ». Même fichier installé
    pour les trois rôles ; aucune récupération de code exécutable supplémentaire.
15. Panneau : annonces pour tous, 204 sans contenu, lien Admin WAI uniquement si
    autorisé. Tester un credential partagé, un ID client usurpé, une alliance
    interdite et un compte bloqué. Pas de préchargement administratif ordinaire.
16. Navigation et formulaires : tests sous Tampermonkey sur Chrome et Firefox,
    avec la CSP du jeu ; Bearer envoyé uniquement à l'API, aucun nouvel onglet VPS,
    confirmations, erreurs, pagination, versions concurrentes et doubles clics.
17. Fragments hostiles : scripts, attributs événements, ressources externes,
    détournement de formulaire/identifiants, URL externe et redirection refusés.
    Vérifier l'absence d'envoi de credential, pas seulement l'absence de rendu.
18. Révocation et changement de compte : panneau et vue retirés, requêtes tardives
    ignorées, aucune donnée privilégiée persistée. Panne réseau et retour au
    premier plan ne réactivent pas une vue sans revalidation. Contrat inconnu
    refusé proprement. Vérifier `no-store` sur succès et erreurs.

Livrer en PR(s) cohérentes avec documentation opérateur, sources modulaires et
userscript régénéré ensemble. Les preuves réelles de recette restent hors Git ;
les tests et fixtures utilisent exclusivement des données synthétiques.
