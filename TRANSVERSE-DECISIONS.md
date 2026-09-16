# Décisions transversales WAI

## 2026-09-13 — Provenance obligatoire des compositions simulées

Statut : décidé à partir du contrat WAI et d'un cas de régression reproductible ;
aucune donnée joueur réelle n'est conservée dans le dépôt.

- Une composition adverse affichée par WAI provient exclusivement des pertes de
  RC accessibles et explicitement rattachés à la cible.
- Le rattachement utilise l'identifiant du participant lorsqu'il existe, puis le
  nom normalisé uniquement lorsque le RC ne fournit aucun identifiant pour ce camp.
- Une population espionnée sans perte de combat exploitable ne permet pas de
  fabriquer une composition équilibrée ou PNJ : la composition reste inconnue et
  aucune simulation chiffrée n'est produite.
- Un preset ou une inférence, même très confiante, n'est jamais qualifié d'exact.
- Le paramètre historique `defender_mode: "npc"` peut encore imposer la population
  pour compatibilité, mais il ne contourne plus l'inférence fondée sur les RC.

## 2026-08-28 — Propriété personnelle et partage d'alliance des rapports

Statut : décidé.

- Un RE ou RC personnel reste accessible à son collecteur après tout changement
  d'alliance.
- Un joueur impliqué dans un rapport peut y accéder indépendamment du scope dans
  lequel il a été collecté.
- Le scope actif borne uniquement le partage entre alliés et l'ingestion des
  nouvelles observations.
- Une installation ne conserve qu'un scope actif par joueur ; l'enregistrement
  d'une nouvelle alliance remplace le précédent.
- Le `alliance_key` historique d'un rapport n'est jamais réécrit : rejoindre une
  alliance ne lui transmet aucun historique issu d'un autre scope.

## 2026-08-14 — Indépendance de WAI vis-à-vis de Waar

Statut : décidé.

- Le dépôt `WaarAllianceIntelligence` héberge exclusivement WAI et ses composants.
- Waar est un produit externe ; son code, son infrastructure et sa gouvernance ne
  font pas partie de WAI.
- L'accès au moteur Waar est ponctuel, autorisé, révocable et non contractuel. Il
  sert uniquement à vérifier des comportements dérivés et datés.
- Aucun build, test, déploiement ou fonctionnement de WAI ne dépend du dépôt privé
  de Waar.
- Les sources privées, dumps, secrets et données réelles consultés ne sont jamais
  redistribués dans WAI.
- Un éventuel miroir du code Waar serait isolé dans un dépôt distinct et soumis à
  une autorisation propre.

Le document normatif complet est `PROJECT-BOUNDARIES.md`.

## 2026-08-13 — WAI devient le parent du simulateur

Statut : décidé.

- Le simulateur public est un sous-projet de WAI.
- L'interface web est déployée sur Vercel.
- Les fonctions publiques côté serveur sont déployées sur Supabase.
- Le userscript WAI transmet la météo actuelle observée en JSON.
- Le simulateur réalise ses simulations parallèles pour les météos et expose un bouton de simulation.
- Les paramètres de combat ne sont pas éditables par l'utilisateur.

## 2026-08-13 — Paramètres exposés

Le simulateur conserve :

- l'armée du camp A ;
- l'armée du camp B lorsqu'elle est connue ;
- la répartition PNJ automatique lorsqu'une population est fournie ;
- la caserne, le boost et le moral du camp A ;
- la météo actuelle transmise par WAI.

Le camp B est une cible : ses paramètres privés, sa caserne, son boost et son moral ne sont pas inventés.

## 2026-08-14 — Loi du moteur de combat actuel

Statut : vérifié le 2026-08-14 par consultation autorisée de `ArmeeService`, `CombatService`, `AllianceService` et des paramètres SQL alors disponibles.

- attaque : somme des attaques unitaires × météo × moral × caserne × boost ;
- défense : somme des défenses unitaires × météo × moral × boost ;
- caserne : `1,03 + niveau × 0,005` (ou `1` sans alliance) ;
- ratio de pertes `r ≤ 1` : `r × 0,022 / 1,7` ;
- ratio de pertes `r > 1` : `min(-1/(r+7) + 0,147 ; 0,07) / 1,7` ;
- plafond effectif de pertes : `0,07 / 1,7`, soit environ 4,118 % ;
- arrondi unitaire : tirage entier entre le plancher et le plafond de `perte × 1000`, puis choix du plancher ou plafond de la perte comme dans `calculateUnitLoss` ;
- soin d'infirmerie : coût d'achat divisé par `1,1`, puis tronqué (remise de 10 % dans `InfirmerieService`).

Les multiplicateurs d'événement attaque, défense et pertes du défenseur valent actuellement `1` dans le dump SQL de production. Ils ne sont pas assimilés à des constantes historiques.

Les mêmes règles sont appliquées par simulator/waar-sim et par wai/supabase/functions/waar-simulate.
Cette vérification datée ne crée ni dépendance au dépôt privé de Waar ni garantie
que le moteur externe restera inchangé.

## 2026-08-09 — Contrat météo

Statut : décidé.

- WAI transmet la météo actuelle lorsqu'elle est connue.
- WAI ne transmet pas les prévisions.
- Le simulateur peut comparer les météos via ses simulations parallèles.
- Le libellé météo public ne révèle pas le taux d'impact exact stocké côté serveur. Les facteurs par catégorie restent donc une estimation documentée (0,75 pour une météo sévère, 0,875 pour une météo modérée).
- La recherche d'un créneau favorable reste à la charge du joueur.

## 2026-08-13 — Dépôt et collaboration

Statut : décidé.

- GitHub est la source de vérité du code et de la documentation.
- Le dépôt a pour nom `NazzTazz/WaarAllianceIntelligence` ; le nom historique
  `NazzTazz/Waar` ne désigne pas le périmètre du projet.
- Les branches et les PR suivent le workflow GitHub habituel.
- Les anciennes répartitions par workers, juridictions et labels d'appartenance ne font plus partie du modèle du projet.

## 2026-08-14 — Sources modulaires et artefacts

Statut : décidé.

- `wai/src/userscript.meta.js` et `wai/src/runtime/*.js` sont les sources maintenues du userscript.
- `wai/waar-wai-collector.user.js` est un artefact généré, assaini et committé pour distribution ; il n'est jamais modifié directement.
- Toute évolution du userscript modifie les sources, exécute `npm run build`, puis committe ensemble sources et artefact.
- `npm run build:check`, `npm run check` et la CI bloquent toute divergence.
- Les sorties `dist/`, les userscripts configurés, les secrets et les données réelles restent hors Git.
- Les snapshots legacy et les migrations déjà partagées ne sont pas réécrits.

Le workflow complet est fixé dans `DEVELOPMENT-WORKFLOW.md` et résumé pour les agents dans `AGENTS.md`.

## 2026-09-16 — Identité durable et appartenance vérifiée

Statut : décidé pour la tranche 0.5 P0 de l'issue #131 ; promotion explicite requise.

- Le serveur résout l'identité du credential individuel et vérifie l'alliance
  via WaarTools ; une déclaration cliente ne confère aucun droit.
- Les mouvements remplacent les scopes des installations actives, sans nouveau
  MP, sans réactivation des révocations ni partage rétroactif des rapports.
- Une preuve expirée/ambiguë suspend les données en « Configuration » et reprend
  avec temporisation. Les exclusions restent prioritaires sur les installations
  déjà activées.
- Une révision de contexte lie les lots à leur collecte ; les lots périmés ou
  sans contexte restent en GM pour revue. L'ancien client ne peut pas les publier
  en mode vérifié.
- Les tests utilisent un serveur HTTP synthétique et PostgreSQL réel ; aucune
  règle du moteur Waar ni recette VPS réelle n'est déclarée par ce changement.
