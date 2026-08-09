# ENGINE — spécification paramétrique du moteur V2

Statut : **proposition expérimentale v0.1**, liée à l’Issue #12.

Ce document spécifie une famille de moteurs de combat calculables et reproductibles. Il ne décrit pas le moteur de production actuel et ne canonise aucune valeur d’équilibrage. Toute valeur marquée `EXEMPLE` sert uniquement à vérifier le calcul.

## 1. Niveaux de maturité

Chaque profil et chaque paramètre porte un statut explicite :

| Statut | Sens | Peut devenir le moteur du jeu ? |
|---|---|---|
| `idea` | intuition non formalisée | non |
| `hypothesis` | règle calculable à tester | non |
| `experiment` | profil versionné utilisable dans le Lab | non |
| `decided` | décision de game design validée et inscrite dans `TRANSVERSE-DECISIONS.md` | pas encore |
| `canonical` | règle intégrée par les juridictions compétentes et validée transversalement | oui |

La présence d’un champ dans le schéma signifie seulement que le moteur sait le représenter. Elle ne vaut ni choix de gameplay ni validation d’une valeur.

## 2. Invariants du modèle

Les invariants suivants définissent la forme de la V2 proposée :

1. Une simulation consomme deux armées, un profil complet, un contexte et une graine.
2. Les quatre unités initiales sont identifiées par des clés stables : `soldier`, `pikeman`, `archer`, `knight`. Le schéma accepte d’autres clés sans changer l’algorithme.
3. Toutes les matrices utilisent l’ordre déclaré dans `unitOrder`. La ligne est l’unité source de l’attaquant ; la colonne est l’unité cible du défenseur.
4. Un profil est autosuffisant : aucun coefficient implicite ni valeur cachée n’est permis.
5. Une même entrée, un même profil et une même graine produisent exactement le même résultat.
6. Le résultat contient une trace intermédiaire permettant d’expliquer scores, contres, ExtraBalls, moral, variance, issue, pertes et récupération.
7. Les quantités d’unités sont des entiers positifs ou nuls. Les scores restent des nombres réels jusqu’à l’étape de pertes.
8. Un profil invalide échoue explicitement ; le moteur ne corrige jamais silencieusement une matrice ou un coefficient.
9. Les règles de départage, d’arrondi et de tirage pseudo-aléatoire sont déclarées dans le profil.
10. Le preset du moteur actuel demeure hors de cette spécification V2 et sous responsabilité SIM.

## 3. Entrées

```json
{
  "profileId": "engine-v2-example",
  "seed": "combat-0001",
  "attacker": {
    "units": { "soldier": 100, "pikeman": 0, "archer": 0, "knight": 0 },
    "moral": 1
  },
  "defender": {
    "units": { "soldier": 100, "pikeman": 0, "archer": 0, "knight": 0 },
    "moral": 1
  },
  "context": {}
}
```

- `seed` est obligatoire dès qu’un mode stochastique est actif.
- `moral` est une donnée de contexte normalisée. Le calcul automatique éventuel du moral est décrit par le profil.
- `context` est réservé aux variables nommées par le profil ; un champ inconnu doit être rejeté ou ignoré selon `validation.unknownFields`.

### 3.1 Structure complète d’un profil

Tous les champs ci-dessous sont obligatoires afin d’interdire les valeurs par défaut cachées. Les matrices carrées suivent exactement `unitOrder`.

```json
{
  "schemaVersion": "engine-v2-profile/0.1",
  "profileId": "engine-v2-example",
  "profileVersion": "0.1.0",
  "status": "experiment",
  "unitOrder": ["soldier", "pikeman", "archer", "knight"],
  "units": {
    "soldier": { "attackPower": 1, "defensePower": 1, "lossWeight": 1, "cost": 1 },
    "pikeman":  { "attackPower": 1, "defensePower": 1, "lossWeight": 1, "cost": 1 },
    "archer":   { "attackPower": 1, "defensePower": 1, "lossWeight": 1, "cost": 1 },
    "knight":   { "attackPower": 1, "defensePower": 1, "lossWeight": 1, "cost": 1 }
  },
  "counter": [
    [1, 1,    1, 1],
    [1, 1, 0.75, 1],
    [1, 1.5,  1, 1],
    [1, 1,    1, 1]
  ],
  "extraBall": {
    "mode": "expected",
    "chance": [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 1],
      [0, 0, 0, 0]
    ],
    "power": [
      [0, 0, 0,   0],
      [0, 0, 0,   0],
      [0, 0, 0, 0.5],
      [0, 0, 0,   0]
    ]
  },
  "moral": {
    "mode": "disabled",
    "metric": "unitCount",
    "exponent": 1,
    "min": 1,
    "max": 1,
    "zeroMetricPolicy": {
      "ownZero": "max",
      "bothZero": "neutral"
    }
  },
  "resolution": {
    "mode": "deterministic",
    "tiePolicy": "defender",
    "steepness": 4
  },
  "losses": {
    "baseRate": 0,
    "winnerExponent": 1,
    "loserExponent": 1,
    "cap": 0,
    "drawRate": 0,
    "rounding": "round"
  },
  "variance": {
    "score": 0,
    "loss": 0
  },
  "infirmary": {
    "recoveryRate": 0,
    "rounding": "round"
  },
  "rng": {
    "algorithm": "mulberry32",
    "seedHash": "fnv1a32"
  },
  "validation": {
    "unknownFields": "reject"
  }
}
```

Ce profil est celui des exemples E1 à E4, pas une proposition d’équilibrage. Lorsqu’un mode rend un champ inactif, le champ reste présent et documenté pour que l’export soit structurellement stable.

## 4. Profil paramétrique

### 4.1 Catalogue des unités

Pour chaque unité `u` :

- `attackPower[u]` : puissance offensive de base par unité ;
- `defensePower[u]` : puissance défensive de base par unité ;
- `lossWeight[u]` : exposition relative lors de la répartition des pertes ;
- `cost[u]` : valeur unitaire utilisée pour chiffrer les pertes et l’infirmerie.

Toutes ces valeurs sont finies et positives, sauf `cost` qui peut être nul dans un profil de test.

### 4.2 Matrice de contres

`counter[i][j]` est le multiplicateur de l’unité attaquante `i` contre l’unité défensive `j`.

- `1` : interaction neutre ;
- supérieur à `1` : favorable à l’attaquant ;
- entre `0` et `1` : défavorable ;
- `0` : l’unité source n’apporte aucune puissance contre cette cible.

Pour une armée défensive non vide, sa part de cible est :

```text
targetShare[j] = defender.units[j] / sum(defender.units)
```

La puissance offensive contrée d’une unité source est :

```text
counterFactor[i] = sum_j(targetShare[j] * counter[i][j])
attackContribution[i] = attacker.units[i] * attackPower[i] * counterFactor[i]
counteredAttack = sum_i(attackContribution[i])
```

La défense de base est :

```text
baseDefense = sum_j(defender.units[j] * defensePower[j])
```

Cette définition rend la matrice sensible à la composition adverse sans créer artificiellement une interaction par paire d’unités.

### 4.3 ExtraBall

ExtraBall est un apport offensif conditionnel. Deux matrices de même dimension sont requises :

- `extraBallChance[i][j]` dans `[0, 1]` ;
- `extraBallPower[i][j]`, multiplicateur de la puissance offensive de base ajouté par succès.

Pour chaque unité source individuelle de type `i`, le moteur tire au plus un ExtraBall :

```text
for i in unitOrder:
  for sourceIndex from 0 to attacker.units[i] - 1:
    j = categoricalTarget(targetShare, rng)
    triggered = Uniform01(rng) < extraBallChance[i][j]
    if triggered:
      successes[i][j] += 1

extraBallContribution[i][j] =
  successes[i][j] * attackPower[i] * extraBallPower[i][j]

extraBallAttack = sum_i(sum_j(extraBallContribution[i][j]))
```

Le premier tirage choisit une cible représentative de la composition adverse ; le second teste la cellule ExtraBall correspondante. Cela évite de multiplier artificiellement chance et puissance moyennes. Les sources sont parcourues selon `unitOrder`, puis par indice croissant.

En mode `expected`, aucun tirage n’est effectué :

```text
successes[i][j] =
  attacker.units[i] * targetShare[j] * extraBallChance[i][j]
```

Les succès restent alors réels. Le résultat agrège `successes[i][j]` et les contributions par cellule ; il n’est pas nécessaire de sérialiser un événement par unité.

### 4.4 Moral

Le moral multiplie le score de chaque camp après contres et ExtraBall, avant variance.

Modes permis :

- `disabled` : multiplicateur `1` ;
- `input` : valeur `army.moral` bornée par `min` et `max` ;
- `ratio` : calcul à partir du rapport d’une métrique déclarée.

Pour `ratio` :

```text
raw = (opponentMetric / ownMetric) ^ exponent
moralMultiplier = clamp(raw, min, max)
```

`metric` vaut `unitCount`, `basePower` ou `cost`. `zeroMetricPolicy` est obligatoire, même lorsque le moral est désactivé :\n\n- si `ownMetric = 0` et `opponentMetric > 0`, `ownZero` vaut `max` (retourner `max`) ou `reject` (profil/entrée invalide) ;\n- si les deux métriques valent `0`, `bothZero` vaut `neutral` (retourner `1`) ou `reject` ;\n- sinon la formule `ratio` ci-dessus s’applique normalement.\n\nToute autre valeur de politique est invalide. Une armée vide perd avant tout calcul de ratio ; deux armées vides constituent une entrée invalide. Une armée non vide peut néanmoins avoir une métrique `cost` nulle, d’où cette politique explicite.

### 4.5 Variance

Deux canaux indépendants sont disponibles :

- `scoreVariance` : appliquée avant la résolution ;
- `lossVariance` : appliquée aux taux de pertes.

Pour une amplitude `a` dans `[0,1]` :

```text
factor = 1 - a + 2 * a * Uniform01(rng)
```

L’ordre fixe des tirages est :

1. choix de cible puis déclenchement ExtraBall, par `unitOrder` et indice d’unité ;
2. variance du score attaquant ;
3. variance du score défenseur ;
4. tirage de résolution, uniquement en mode logistique ;
5. variance des pertes du gagnant ;
6. variance des pertes du perdant.

Une amplitude nulle et un mode déterministe ne consomment aucun tirage pour leur étape.

Pour l’échange reproductible entre implémentations, un profil doit nommer `rng.algorithm` et `rng.seedHash`. Le premier profil d’interopérabilité utilisera `mulberry32` avec une graine texte convertie en entier non signé par `FNV-1a-32`. Toute substitution d’algorithme constitue un nouveau profil et doit produire une nouvelle série de vecteurs.

### 4.6 Résolution

Scores avant résolution :

```text
attackerScore = (counteredAttack + extraBallAttack) * attackerMoral * attackerScoreVariance
defenderScore = baseDefense * defenderMoral * defenderScoreVariance
ratio = attackerScore / defenderScore
```

Modes permis :

- `deterministic` : comparaison stricte des scores ;
- `logistic` : victoire attaquante tirée avec la probabilité ci-dessous.

```text
pAttacker = 1 / (1 + exp(-steepness * ln(ratio)))
```

Le profil déclare `tiePolicy` : `attacker`, `defender` ou `draw`. En mode logistique, `ratio <= 0` est interdit après validation des armées non vides et des puissances positives.

### 4.7 Pertes

La famille de pertes initiale est paramétrée par :

- `baseRate` : taux à rapport équilibré ;
- `winnerExponent` ;
- `loserExponent` ;
- `cap` ;
- `rounding` : `floor`, `round` ou `ceil`.

Avec `g = max(ratio, 1 / ratio)` :

```text
winnerRate = min(cap, baseRate / g ^ winnerExponent)
loserRate = min(cap, baseRate * g ^ loserExponent)
```

En cas de `draw`, le profil doit déclarer `drawRate`. Chaque taux reçoit ensuite son canal de variance et est borné dans `[0, cap]`.

Les pertes sont réparties dans chaque armée selon l’exposition :

```text
exposure[u] = units[u] * lossWeight[u]
share[u] = exposure[u] / sum(exposure)
rawLoss[u] = totalUnits * sideLossRate * share[u]
loss[u] = rounding(rawLoss[u])
loss[u] = min(loss[u], units[u])
```

Si l’arrondi indépendant ne correspond pas au total arrondi attendu, les unités résiduelles sont distribuées par plus fort reste, puis par `unitOrder`. Cette règle garantit un total stable.

### 4.8 Infirmerie

Pour chaque type :

```text
recovered[u] = recoveryRounding(loss[u] * recoveryRate)
permanentLoss[u] = loss[u] - recovered[u]
recoveredValue[u] = recovered[u] * cost[u]
```

`recoveryRate` est dans `[0,1]`. La récupération ne modifie jamais l’issue du combat déjà résolue. Le résultat expose séparément pertes brutes, unités récupérées, pertes permanentes et valeurs correspondantes.

## 5. Ordre d’évaluation normatif

```text
simulate(input, profile):
  validate(input, profile)

  if stochasticStageEnabled(profile):
    normalizedSeed = seedHash(
      utf8(input.seed),
      profile.rng.seedHash
    ) as uint32
    rng = seededRng(normalizedSeed, profile.rng.algorithm)
  else:
    normalizedSeed = null
    rng = null

  if attacker is empty: return defender win with zero combat losses
  if defender is empty: return attacker win with zero combat losses

  targetShares = compositionShares(defender)
  counteredAttack = applyCounterMatrix(attacker, targetShares, profile)
  extraBall = resolveExtraBall(attacker, targetShares, profile, rng)

  attackerMoral = resolveMoral(attacker, defender, profile)
  defenderMoral = resolveMoral(defender, attacker, profile)

  attackerScore = (counteredAttack + extraBall.score) * attackerMoral
  defenderScore = baseDefense(defender, profile) * defenderMoral

  attackerScore *= drawScoreVariance(rng)
  defenderScore *= drawScoreVariance(rng)

  outcome, ratio = resolve(attackerScore, defenderScore, profile, rng)
  sideRates = lossRates(outcome, ratio, profile)
  sideRates *= drawLossVariance(rng)

  grossLosses = allocateLosses(sideRates, armies, profile)
  infirmary = recover(grossLosses, profile)

  return outcome + scores + ratio + grossLosses + infirmary + auditTrace
```

La trace contient au minimum le profil et sa version, la graine texte, `rng.seedHash`, la graine normalisée non signée sur 32 bits (`normalizedSeed`) ou `null` lorsqu’aucune étape stochastique n’est active, `rng.algorithm`, les parts de composition, les facteurs de contres, les succès et contributions ExtraBall agrégés par cellule, les multiplicateurs de moral et variance, le tirage logistique éventuel, les scores, le ratio, les taux et les arrondis.

## 6. Paramètres administrables et choix ouverts

| Domaine | Paramètres administrables | Choix de game design encore ouverts |
|---|---|---|
| Unités | puissances, coûts, exposition | valeurs et rôles définitifs |
| Contres | matrice complète | asymétrie, amplitude, cellules actives |
| ExtraBall | chance, puissance, mode aléatoire/espérance | existence, granularité et équilibre |
| Moral | mode, métrique, exposant, bornes | activation et finalité |
| Résolution | déterministe/logistique, pente, égalité | niveau d’aléa accepté |
| Pertes | taux, exposants, plafond, arrondi | forme de loi définitive |
| Variance | amplitudes, algorithme RNG | emplacement et amplitude |
| Infirmerie | taux et arrondi | récupération en unités ou autre économie |

Aucune valeur de cette table n’est `decided` à la date de cette version.

## 7. Profil EXEMPLE non canonique

Les quatre exemples ci-dessous utilisent :

- toutes les puissances et tous les poids à `1` ;
- toutes les cellules de contre à `1`, sauf `archer → pikeman = 1,5` et `pikeman → archer = 0,75` ;
- ExtraBall nul, sauf `archer → knight` avec chance `1` et puissance `0,5` dans l’exemple 4 ;
- moral et variances désactivés ;
- résolution déterministe ;
- égalité en faveur du défenseur ;
- pertes désactivées pour isoler la résolution.

### E1 — égalité

`100 soldier` attaquent `100 soldier`.

- attaque : `100` ;
- défense : `100` ;
- ratio : `1` ;
- résultat : défenseur, par `tiePolicy`.

### E2 — contre favorable

`100 archer` attaquent `100 pikeman`.

- facteur de contre : `1,5` ;
- attaque : `150` ;
- défense : `100` ;
- ratio : `1,5` ;
- résultat : attaquant.

### E3 — contre défavorable

`100 pikeman` attaquent `100 archer`.

- facteur de contre : `0,75` ;
- attaque : `75` ;
- défense : `100` ;
- ratio : `0,75` ;
- résultat : défenseur.

### E4 — retournement par ExtraBall

`100 archer` attaquent `120 knight`.

- attaque après contres : `100` ;
- défense : `120` ;
- 100 succès ExtraBall forcés, bonus unitaire `0,5` : `50` ;
- attaque finale : `150` ;
- ratio : `1,25` ;
- résultat : attaquant.

Sans ExtraBall, la même entrée donne un ratio de `0,833333…` et une victoire du défenseur. Le retournement est donc isolé.

## 8. Compatibilité attendue avec `waar-lab`

Cette section décrit une interface de passage, pas une implémentation SIM.

Un preset Lab compatible doit pouvoir :

1. importer/exporter l’intégralité du profil, son `profileId`, sa version, son statut et son schéma ;
2. préserver l’ordre des unités et toutes les matrices ;
3. sélectionner une graine et restituer la trace normative ;
4. exécuter les exemples E1 à E4 sans conversion implicite ;
5. signaler visuellement `hypothesis` ou `experiment` et ne jamais présenter ce profil comme moteur actuel ;
6. conserver le preset legacy dans un espace distinct, sans héritage automatique de coefficients V2.

L’implémentation, l’UI, la persistance et les tests du Lab relèvent d’une Issue `owner:sim` séparée.

## 9. Validation et promotion

Pour promouvoir un profil :

1. ENGINE versionne une hypothèse et ses vecteurs ;
2. Tristan ou l’administration arbitre les choix de gameplay ;
3. les choix stabilisés sont ajoutés à `TRANSVERSE-DECISIONS.md` avec statut `decided` ;
4. SIM implémente un preset expérimental dans une Issue distincte ;
5. X vérifie schéma, reproductibilité et vecteurs ;
6. une canonisation éventuelle est découpée vers les composants concernés.

Cette version ne stabilise aucune valeur de gameplay. Elle n’entraîne donc aucune modification de `TRANSVERSE-DECISIONS.md`.
