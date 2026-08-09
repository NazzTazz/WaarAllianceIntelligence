# ENGINE — protocole des ères glissantes

Statut : **proposition expérimentale v0.1**, liée à l’Issue #13.

Ce document définit un cadre testable pour ouvrir régulièrement une ère récente, comparer une variante au jeu de référence et décider sur des données comparables. Il ne canonise ni calendrier commercial, ni règle de gameplay, ni seuil de population. Toutes les valeurs chiffrées marquées `PROPOSÉ` doivent être validées par Tristan ou l’administration avant une expérimentation réelle.

## 1. Objectifs et invariants

Le protocole poursuit quatre objectifs :

1. permettre à un nouveau ou ancien joueur de rejoindre une progression récente ;
2. conserver une référence stable pendant qu’une variante est testée ;
3. éviter de disperser une petite communauté entre trop de mondes ;
4. rendre chaque expérimentation attribuable à une hypothèse précise.

Les invariants proposés sont :

- au plus **deux ères actives simultanément** tant qu’une décision transverse n’augmente pas cette limite ;
- une ère **standard** et une ère **expérimentale** pendant la phase normale de chevauchement ;
- progression, armées, ressources, alliances et classements strictement séparés par ère ;
- aucun transfert de puissance ou de ressources entre ères ;
- une expérimentation préenregistrée avant l’ouverture et non retouchée en cours d’ère, hors correctif de sécurité ou d’intégrité ;
- une règle n’est pas canonique parce qu’elle a été testée ou préférée par un vote.

## 2. Cycle de référence

### 2.1 Cadence proposée

| Paramètre | Valeur `PROPOSÉ` | Rôle |
|---|---:|---|
| Durée d’une ère | 16 semaines | fournir une montée, un milieu et une fin observables |
| Décalage entre deux ouvertures | 8 semaines | garantir l’accès régulier à une ère récente |
| Chevauchement | 8 semaines | comparer deux cohortes actives sans dépasser deux ères |
| Ères simultanées | 2 maximum | limiter la fragmentation |
| Alternance | standard, expérimentale, standard, expérimentale | maintenir une référence récente face à chaque variante |
| Gel de configuration | de J0 à la clôture | préserver l’interprétabilité |

Après la rampe initiale, une nouvelle ère ouvre au moment où la plus ancienne ferme :

| Semaine | Ère standard | Ère expérimentale |
|---:|---|---|
| 0–8 | S1 seule | aucune |
| 8–16 | S1 | E1 |
| 16–24 | S2 | E1 |
| 24–32 | S2 | E2 |

Une fermeture archive les résultats et rend l’ère non jouable. Elle ne migre aucune progression vers l’ère suivante.

### 2.2 Porte de population

Le maximum de deux ères n’est pas un objectif de remplissage. Une seconde ère n’ouvre que si la population observée permet deux cohortes exploitables.

Définitions :

- `WAU` : joueurs uniques ayant effectué au moins une action significative sur sept jours ;
- `Pmin` : population hebdomadaire minimale visée par ère ;
- `R` : ratio de joueurs actifs susceptibles de rejoindre la nouvelle ère, estimé sur les lancements précédents.

Règle de lancement proposée :

```text
ouvrir une seconde ère si WAU × R >= Pmin
et si WAU × (1 - R) >= Pmin
```

`Pmin = 25` joueurs actifs hebdomadaires par ère est un **seuil d’amorçage PROPOSÉ**, pas une décision canonique. Tant que la condition n’est pas satisfaite, une seule ère standard reste active et les variantes sont testées dans `waar-lab` plutôt qu’en production.

Si deux mesures hebdomadaires consécutives passent sous `Pmin` dans une ère active, aucune troisième ouverture n’est anticipée : la prochaine ouverture expérimentale est reportée ou remplacée par une standard.

## 3. Standard et expérimental

### 3.1 Ère standard

Une ère standard utilise le dernier profil canonique validé avant son ouverture. Son profil est gelé et versionné. Elle sert :

- de point d’entrée prévisible ;
- de contrôle pour les métriques de progression et de rétention ;
- de référence lorsque l’ère expérimentale modifie une mécanique.

Une correction de bug peut être appliquée en cours d’ère si elle restaure le profil annoncé. Toute modification intentionnelle de gameplay attend l’ère suivante.

### 3.2 Ère expérimentale

Une ère expérimentale porte exactement une hypothèse principale, formulée avant J0 :

```text
Si [mécanique ou famille de coefficients] change de A vers B,
alors [métrique primaire] évoluera dans [direction attendue],
sans franchir [garde-fous].
```

Chaque expérience publie avant l’ouverture :

- le profil standard de comparaison ;
- la mécanique modifiée et ses valeurs ;
- la métrique primaire et les métriques de garde-fou ;
- la fenêtre d’analyse ;
- les critères `adopter`, `retester` et `rejeter` ;
- les événements d’instrumentation nécessaires ;
- les biais connus, notamment taille et ancienneté des cohortes.

### 3.3 Budget de variation

Pour préserver l’attribution causale, une ère expérimentale modifie :

- soit **une famille de mécanique** cohérente, par exemple la matrice de contres ;
- soit au plus **deux coefficients liés** d’une même loi, par exemple base et plafond des pertes.

Elle ne combine pas dans la même hypothèse un nouveau moteur de combat, une nouvelle économie, une nouvelle progression et une nouvelle règle d’alliance. Une correction transversale nécessaire au fonctionnement est enregistrée séparément et peut invalider la comparaison si son effet est substantiel.

## 4. Comparabilité et fenêtres d’analyse

Les cohortes standard et expérimentale sont comparées à âge d’ère égal : J0–J7 face à J0–J7, puis J0–J28 face à J0–J28. Une semaine calendaire de fin d’ère ne doit pas être comparée directement à une semaine de lancement.

Le rapport final sépare :

- nouveaux joueurs ;
- joueurs revenus après au moins 30 jours d’inactivité ;
- joueurs déjà actifs avant l’ouverture ;
- joueurs présents dans une seule ère et joueurs présents dans les deux.

Une expérience ne conclut pas à partir du seul classement final. La décision tient compte des métriques quantitatives, des incidents d’intégrité et d’un questionnaire court identique pour les deux cohortes.

## 5. Métriques normatives

### 5.1 Activité et rétention

Une **action significative** est une attaque, un espionnage, une construction, un achat d’unité ou une action d’alliance. Une simple connexion ne suffit pas.

| Domaine | Mesures minimales |
|---|---|
| Activation | part des inscrits réalisant une action significative sous 24 h |
| Rétention | D1, D7, D14 et D28 par cohorte d’inscription |
| Activité | DAU, WAU, actions par joueur actif, tours consommés par joueur actif |
| Retour | joueurs réactivés et rétention D7 après retour |
| Charge | temps médian entre première et dernière action du jour, présence dans une ou deux ères |

### 5.2 Distribution des Glwaares

À J7, J14, J28 puis à la clôture, le rapport expose :

- médiane, quartiles, P90 et P99 des Glwaares ;
- coefficient de Gini ;
- part des Glwaares détenue par les 1 %, 5 % et 10 % premiers ;
- écart entre le 10e et le 50e percentile ;
- mobilité de rang entre deux mesures successives.

Les comptes manifestement administratifs ou de test sont exclus par une liste versionnée. Les comptes secondaires ordinaires ne sont pas retirés silencieusement : ils forment une coupe séparée si leur identification est fiable.

### 5.3 Concentration des classements et alliances

Le rapport mesure :

- part du top 10 occupée par les mêmes joueurs d’une mesure à l’autre ;
- écart de score entre rangs 1, 10, 25 et médiane ;
- part des joueurs actifs et des Glwaares dans les trois premières alliances ;
- taille médiane et maximale des alliances ;
- proportion de joueurs sans alliance ;
- fréquence des changements d’alliance.

### 5.4 Critères de décision

Chaque expérience définit ses seuils avant J0. À défaut de seuil spécifique validé, la grille suivante s’applique comme cadre, sans automatiser la décision :

| Résultat | Condition |
|---|---|
| Adopter | métrique primaire améliorée et aucun garde-fou substantiellement dégradé |
| Retester | signal favorable mais échantillon insuffisant, effet instable ou biais majeur |
| Rejeter | métrique primaire dégradée, garde-fou franchi ou coût comportemental disproportionné |
| Inconclusif | instrumentation incomplète ou changement concurrent empêchant l’attribution |

La taille d’effet et l’intervalle d’incertitude sont publiés avec le nombre brut de joueurs ; un pourcentage isolé n’est pas une preuve.

## 6. Garde-fous de communauté

### 6.1 Fragmentation

- deux ères actives maximum ;
- porte `Pmin` avant toute ouverture parallèle ;
- report automatique d’une expérimentation si la standard ne conserve pas sa population minimale projetée ;
- aucune segmentation supplémentaire par mode, vitesse ou serveur pendant ce protocole initial.

### 6.2 Double corvée

- aucun bonus de puissance inter-ères ;
- aucune récompense quotidienne exigeant de jouer dans plusieurs ères ;
- progression et classements non additionnés ;
- communication explicite : participer à une seule ère est un parcours complet ;
- mesure séparée des joueurs présents dans les deux ères et de leur charge d’activité.

### 6.3 Avantage cumulatif

- aucun transfert d’or, population, armée, Glwaare ou capacité d’alliance ;
- aucune priorité d’inscription fondée sur le rang passé ;
- les récompenses historiques éventuelles sont cosmétiques et sans effet de combat ou d’économie ;
- les variantes expérimentales ne débloquent pas un avantage permanent sur la standard suivante.

## 7. Vote communautaire et administration

Le vote porte sur une **orientation compréhensible**, pas sur des coefficients fins. Exemples admissibles :

- « renforcer les contres entre unités » ;
- « réduire la volatilité des pertes » ;
- « ralentir la concentration du classement ».

Ne sont pas soumis tels quels au vote : une matrice 4×4 complète, un exposant numérique isolé ou un seuil antifraude.

Processus proposé :

1. ENGINE publie deux ou trois orientations, leurs effets attendus et leurs risques ;
2. les joueurs ayant atteint le seuil d’activité publié votent une fois ;
3. l’administration choisit les coefficients dans les bornes annoncées et peut écarter une option pour sécurité, coût ou intégrité ;
4. le profil exact et l’hypothèse sont publiés avant J0 ;
5. le résultat du vote reste consultatif tant qu’une décision transverse ne le rend pas contraignant ;
6. après l’ère, résultats quantitatifs et ressenti sont publiés séparément avant arbitrage.

L’éligibilité, le mode de scrutin et les mesures anti-multi-comptes sont annoncés avant l’ouverture du vote et restent identiques pendant celui-ci.

## 8. Effets fonctionnels attendus

Cette section décrit les conséquences de game design ; elle ne choisit pas leur implémentation technique.

| Domaine | Effet attendu | Invariant |
|---|---|---|
| Comptes | une identité peut participer à chaque ère active | aucune progression partagée |
| Armées et ressources | état propre à l’ère | aucun transfert |
| Alliances | création et adhésion propres à l’ère | aucun pouvoir inter-ères |
| Classements | classement indépendant et archive finale | aucun score global de puissance |
| Historique | résultats d’ère consultables après clôture | archives non jouables |
| Données | chaque événement porte `eraId`, `eraType` et `rulesetVersion` | aucune agrégation sans dimension d’ère |
| Récompenses | distinction historique ou cosmétique possible | aucun avantage futur |

Les choix de schéma de compte, stockage, routage, interface, instrumentation et migration doivent être découpés en Issues pour les juridictions compétentes après validation du protocole.

## 9. Dossier minimal d’une expérience

Chaque ère expérimentale possède un manifeste versionné contenant au minimum :

```json
{
  "eraId": "e-example-001",
  "eraType": "experimental",
  "rulesetVersion": "engine-v2-profile/x.y.z",
  "startsAt": "ISO-8601",
  "endsAt": "ISO-8601",
  "controlEraId": "s-example-001",
  "hypothesis": "texte préenregistré",
  "changedParameters": ["chemins explicites"],
  "primaryMetric": "métrique et direction",
  "guardrails": ["métriques et seuils"],
  "populationGate": { "metric": "WAU", "pMin": 25 },
  "decisionRule": { "adopt": "...", "retest": "...", "reject": "..." },
  "status": "proposed"
}
```

Le statut suit `proposed → approved → running → completed → adopted|retest|rejected|inconclusive`. Seul `approved` autorise l’ouverture. Le manifeste final référence les résultats, incidents et décisions ; il ne réécrit pas l’hypothèse initiale.

## 10. Promotion et découpage ultérieur

1. ENGINE maintient la proposition et le manifeste d’expérience.
2. Tristan ou l’administration valide le calendrier, la porte de population, l’orientation et les coefficients.
3. Les décisions stabilisées sont consignées dans `TRANSVERSE-DECISIONS.md`.
4. Le dispatcher crée les Issues d’implémentation pour comptes, données, jeu, simulateur et tests transverses selon leurs juridictions.
5. X vérifie l’instrumentation, les invariants de séparation et la comparabilité avant l’ouverture.
6. Après clôture, ENGINE produit un verdict argumenté ; une adoption suit à nouveau le circuit de décision et d’intégration.

Cette v0.1 satisfait un cadre de conception et d’évaluation. Elle ne déclenche à elle seule ni création d’ère, ni changement de production, ni modification de contrat WAI–Simulateur.
