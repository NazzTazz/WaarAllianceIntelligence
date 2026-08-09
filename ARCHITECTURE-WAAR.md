# Architecture Waar

Statut : source transverse canonique suivie par Git — 9 août 2026.

## Responsabilités des composants

| Composant | Responsabilité | Règles de combat |
|---|---|---|
| Waar | Jeu en production et source des observations | Autorité réelle |
| WAI userscript | Collecte, enrichissement du DOM et création des liens | Ne simule pas le combat |
| API WAI `waar-simulate` | Enrichissement des espionnages, inférence, indicateurs de rentabilité et exposition serveur de la simulation | Moteur actuel canonique |
| `waar-sim` | Simulateur joueur du moteur actuel | Moteur actuel canonique |
| `waar-lab` | Comparaison de variantes et futur moteur | Presets explicites, dont un preset legacy actuel |

## Juridictions de travail

Le projet est coordonné par un fil Chat servant de **dispatcher** et quatre fils Work spécialisés.

| Fil | Label | Juridiction |
|---|---|---|
| Chat Waar / Dispatcher | aucun | Triage, création des Issues, dépendances et orchestration ; aucune exécution fonctionnelle |
| WAI — Userscript & API | `owner:wai` | Userscript, ingestion, données, inférence, API WAI et implémentation/déploiement de `waar-simulate` |
| Waar — Futur moteur | `owner:engine` | Game design, règles futures, choix de mécaniques et équilibrage conceptuel |
| Simulateur | `owner:sim` | `waar-sim`, `waar-lab`, preset legacy, scénarios et vecteurs de test communs |
| Transverse / Tests | `owner:x` | Parité, non-régression transverse, contrats, intégration et tests end-to-end |

Le Worker Transverse / Tests vérifie les composants mais ne les corrige pas fonctionnellement. Lorsqu'il détecte une divergence, il la documente dans GitHub ; le dispatcher crée ensuite l'Issue corrective pour la juridiction compétente.

Il reste gardien de la cohérence transverse, des documents d'architecture, des contrats et des tests d'intégration. Git assure mécaniquement l'historique et la concurrence ; aucun Worker ne maintient manuellement un état global dans un fichier partagé.

## Frontières

- `waar-sim` reproduit exclusivement le moteur actuel observé.
- `waar-lab` permet d'expérimenter ; ses presets ne deviennent pas des règles du jeu par simple présence dans l'interface.
- Le preset « Moteur actuel inféré » du Lab doit rester identique au modèle actuel canonique.
- L'API WAI `waar-simulate` est une implémentation serveur du moteur actuel canonique appartenant à WAI.
- Le Simulateur ne modifie ni ne déploie `waar-simulate`.
- WAI ne modifie pas `waar-sim` ni `waar-lab`.
- L'inférence d'une composition adverse par WAI est une couche de renseignement distincte du calcul de combat.
- Les décisions de gameplay sont prises dans le chantier Futur moteur, puis enregistrées dans `TRANSVERSE-DECISIONS.md` avant implémentation canonique.
- Le dispatcher découpe une évolution transverse en Issues métier et en une Issue `owner:x` d'intégration.
- Une Issue métier peut être terminée sans attendre la fermeture de l'Issue transverse parente.

## Modèle actuel canonique

Soit `r = attaque effective / défense effective` et `g = max(r, 1/r)` :

- issue déterministe : l'attaquant gagne si `r > 1` ;
- pertes du gagnant : `k / g^1,25` ;
- pertes du perdant : `k × g^0,90` ;
- `k = 1,246 %` ;
- plafond de pertes : `15 %` ;
- variance : `±7 %` lorsque le protocole de simulation l'active ;
- récupération d'infirmerie : `90 %` du coût des pertes.

## Sources canoniques

- Waar en production constitue l'autorité réelle observée.
- La fonction Supabase active constitue la source exécutable de l'API WAI `waar-simulate`.
- `waar-sim` constitue l'implémentation joueur du moteur actuel canonique.
- Les vecteurs communs maintenus par le Simulateur servent de référence partagée de parité.
- Les documents non exécutables présents sur la branche par défaut de ce repository sont les sources documentaires canoniques.
- Les Issues GitHub sont l'unique registre partagé des tâches et de leur état.
- Le Lab est actuellement conservé comme artefact web récupéré. La reconstruction des sources React originales reste une dette explicite.

Aucune implémentation n'est conforme au seul motif qu'elle est dite « canonique » : la conformité transverse est établie par les vecteurs communs et la vérification `owner:x`.

## Workflow GitHub commun

## Politique d’accès GitHub

**Utiliser l’adaptateur GitHub en priorité pour toute lecture ou écriture distante. Ne recourir à `gh` CLI que lorsqu’une opération nécessaire n’est pas couverte par l’adaptateur. Ne demander aucune authentification navigateur tant que le connecteur GitHub fonctionne.**

## Review et intégration

- WAI, SIM et ENGINE implémentent leurs Issues sur une branche dédiée, ouvrent une PR, documentent leurs tests et matérialisent la livraison avec `status:review`.
- X — Transverse / Tests est gatekeeper des PR métier : il confronte la PR à l’Issue et à ses critères d’acceptation, contrôle les tests et les effets transverses, puis approuve et merge dans `main` si la livraison est conforme.
- Aucun Worker métier ne merge sa propre PR. En cas de non-conformité, X demande des changements, documente les écarts et retire `status:review` de l’Issue ; le Worker corrige sur la même branche et la même PR, puis redemande la review.
- Après merge conforme, l’Issue métier est fermée et la PR constitue la trace de la validation.
- La review X est organisationnelle et traçable : X inscrit dans la conversation de la PR un verdict explicite `REVIEW X — OK` ou `REVIEW X — CHANGES REQUIRED`. Une approval GitHub formelle n’est pas requise lorsque tous les Workers utilisent la même identité.
- Pour une PR produite par X, X peut documenter son propre contrôle et merger les changements documentaires, de tests ou de CI qui ne portent pas de décision sensible. Une décision significative de gameplay, d’architecture ou de périmètre reste soumise à l’arbitrage du dispatcher ou de Tristan avant merge.
- Une PR métier peut être mergée avant la clôture de son Issue transverse `owner:x` parente. X exécute alors la validation transverse finale sur `main` et ne ferme l’Issue parente qu’après validation de la parité et des invariants partagés.

`main` doit au minimum imposer le passage par Pull Request lorsque la configuration du dépôt le permet. Les checks automatisés deviennent obligatoires au fur et à mesure de leur disponibilité ; aucune approval GitHub n’est imposée tant que les Workers partagent une même identité.

## Commande commune `sync GITHUB`

La commande `sync GITHUB` est le point d'entrée obligatoire de tout Worker pour prendre du travail partagé. Elle remplace `reload ARCHITECTURE, TASKS` et toute consultation des anciennes releases Library.

Quand Tristan écrit `sync GITHUB`, le Worker doit, dans la même demande :

1. synchroniser son contexte de travail avec la branche canonique `main` de `NazzTazz/Waar`, sans écraser de modification locale ou concurrente ;
2. lire la dernière version de `ARCHITECTURE-WAAR.md`, puis les décisions et contrats utiles à sa juridiction ;
3. consulter les Issues **ouvertes** portant son unique label `owner:*` ;
4. vérifier leur priorité, leurs dépendances explicites et leurs labels d'état ;
5. sélectionner l'Issue exécutable de priorité la plus haute (`p0` avant `p1`, puis `p2`, puis `p3`) ; à priorité égale, traiter d'abord le plus petit numéro d'Issue, sauf dépendance ou urgence documentée ;
6. matérialiser immédiatement la prise en charge dans l'Issue, puis travailler sur une branche dédiée ;
7. exécuter la tâche sans attendre une seconde consigne, tester, lier commits et PR à l'Issue, et y consigner le résultat ainsi que tout passage en review ou blocage.

Une Issue portant `status:blocked` n'est pas exécutable tant que son blocage demeure. Une Issue portant `status:review` n'est pas un TODO disponible : elle suit le protocole de review de la juridiction concernée.

**`sync GITHUB` implique consommation.** Le Worker ne peut pas se contenter d'annoncer sa file s'il existe une Issue exécutable dont il est owner. Il ne rend un simple état des lieux que si Tristan le demande explicitement, si aucune Issue ne relève de sa juridiction, ou si toutes ses Issues ouvertes sont bloquées ou déjà en review.

L'état partagé n'est jamais tenu uniquement dans la conversation. Une prise en charge, un blocage, une demande de review et un résultat doivent être matérialisés sur GitHub avant la fin du travail correspondant.

Une Issue ouverte sans label d'état complémentaire représente une tâche disponible.

Labels de juridiction : `owner:wai`, `owner:engine`, `owner:sim`, `owner:x`.

Labels de priorité : `priority:p0`, `priority:p1`, `priority:p2`, `priority:p3`.

États complémentaires :

- `status:blocked` : dépendance ou décision bloquante ;
- `status:review` : travail réalisé et en attente de validation.

Une Issue contient au minimum un objectif, des critères d'acceptation et ses dépendances. Les commits et PR la référencent. Le Worker publie son résultat et son état dans GitHub, jamais uniquement dans sa conversation.

Pour un changement transverse, une Issue `owner:x` sert de parent logique et référence explicitement les Issues métier. Elle n'est fermée qu'après validation de la parité et des invariants partagés.

## Import et assainissement des codebases

Chaque Worker est responsable de matérialiser dans ce repository la codebase relevant de sa juridiction. Une implémentation ne peut plus être considérée comme livrée si son état le plus récent n'existe que dans une conversation, la File Library, un déploiement ou un fichier local.

Lors de sa prochaine prise en charge du projet, chaque Worker doit :

1. inventorier ses sources, fichiers de production, tests, scripts de build et dépendances ;
2. importer dans Git la version fonctionnelle la plus récente, sans écraser une version concurrente ;
3. vérifier qu'aucun secret, jeton réel, fichier `.env`, dépendance installée ou artefact temporaire n'est commité ;
4. si la codebase est monolithique ou difficilement maintenable, effectuer un refactor proportionné vers une structure source claire, en conservant le comportement observable et en ajoutant les tests utiles ;
5. conserver le monolithe historique comme référence immuable dans un emplacement `legacy/` documenté ou dans une GitHub Release ;
6. relier les commits et PR à l'Issue GitHub correspondante, puis consigner le résultat dans cette Issue.

Le refactor n'est pas une réécriture spéculative : il doit préserver la production, permettre une comparaison avec le legacy et rester dans la juridiction du Worker. Le legacy archivé n'est plus une seconde codebase active et ne reçoit plus d'évolutions fonctionnelles.

Les fichiers générés par un build reproductible ne sont pas dupliqués inutilement sur `main`. Les fichiers HTML réellement déployés doivent néanmoins rester traçables par un commit, un tag ou une GitHub Release afin que toute version de production puisse être rattachée à ses sources.

## Dépendances de simulation

Une modification du moteur actuel canonique traverse au minimum :

- le Simulateur pour `waar-sim`, le preset legacy et les vecteurs communs ;
- WAI pour l'API `waar-simulate` ;
- Transverse / Tests pour la parité et l'intégration.

Si le changement provient d'une mécanique future, une Issue `owner:engine` précède normalement l'intégration canonique. Une expérimentation dans le Lab n'oblige pas WAI à changer tant qu'elle n'est pas canonisée.

## Vérification transverse

Toute modification du modèle actuel canonique doit être couverte par une Issue `owner:x` :

1. Le Simulateur met à jour les vecteurs communs, `waar-sim` et le preset legacy, avec les cas où l'attaquant gagne et perd.
2. WAI applique le modèle à `waar-simulate`, exécute ses tests locaux et déploie lorsque requis.
3. Transverse / Tests exécute les mêmes vecteurs, vérifie la parité et le contrat, puis ferme l'Issue transverse uniquement si l'ensemble est cohérent.

## Contrat WAI ↔ Simulateur

- WAI doit pointer vers `waar-sim`, jamais vers `waar-lab`.
- Les échanges sont définis par `WAI-SIMULATOR-CONTRACT.md`.
- WAI transmet uniquement la météo actuelle prévue par ce contrat et ne transmet pas `forecast`.
- Un changement d'interface, de champ ou de sémantique partagée doit être versionné conformément au contrat.

## Historique

- **2026-08-09** : obligation pour chaque Worker d'importer sa codebase, de refactorer proportionnellement les monolithes maintenus et d'archiver les versions legacy sans créer de seconde source active.
- **2026-08-09** : GitHub devient la source de vérité commune ; les Issues remplacent `WAAR-TASKS.md` comme registre vivant et Git remplace les releases Library versionnées.
- **2026-08-09 — ancienne v1.1.1** : adoption temporaire des releases Library immuables et attribution de la greffe documentaire à Transverse / Tests.
- **2026-08-09 — ancienne v1.1.0** : création du Worker Transverse / Tests et clarification des juridictions.
