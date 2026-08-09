# Contrat WAI ↔ Simulateur

Statut : contrat versionné `1.0.0` — 9 août 2026.

## Cible

WAI ouvre le simulateur du moteur actuel à l'adresse `https://waar-sim.vercel.app/`. Il ne pointe pas vers `waar-lab`.

## Paramètres d'URL reconnus

| Paramètre | Type | Sens |
|---|---|---|
| `auto` | `0 \| 1` | Lance une simulation unique après hydratation |
| `target` | chaîne | Nom affiché de la cible |
| `report` | entier positif | Identifiant du rapport, utilisé notamment pour la graine |
| `a-soldier`, `a-lancer`, `a-archer`, `a-knight` | entier ≥ 0 | Armée attaquante |
| `b-soldier`, `b-lancer`, `b-archer`, `b-knight` | entier ≥ 0 | Armée défenseuse |
| `a-morale`, `b-morale` | nombre positif | Multiplicateurs de moral |
| `a-bonus`, `b-bonus` | nombre positif | Multiplicateurs de combat |
| `a-barracks-level` | entier ≥ 0 | Niveau connu de caserne, informatif |
| `b-npc` | `0 \| 1` | Active la composition automatique PNJ |
| `b-population` | entier ≥ 0 | Population servant au calcul PNJ |
| `weather` | identifiant météo | Météo actuelle pour une simulation immédiate |

Les paramètres inconnus sont ignorés pour préserver la compatibilité ascendante.

## Météo

- WAI transmet uniquement la météo actuelle.
- WAI ne transmet aucune prévision.
- Le paramètre historique `forecast` est retiré du contrat et ne doit pas être généré.
- Le simulateur connaît les effets des climats et peut indiquer les climats favorables ; le joueur recherche lui-même leur prochain créneau.

## API `waar-simulate`

La fonction accepte jusqu'à cent requêtes `{ attacker_id, target_id, viewed_report_id? }` et renvoie une entrée par clé de requête. Elle applique une authentification par jeton de collecteur dans le corps de la fonction ; `verify_jwt` demeure donc désactivé.

Le champ `model` de chaque simulation expose les constantes appliquées. Les exposants canoniques sont :

- `winnerRatioExponent: 1.25` ;
- `loserRatioExponent: 0.90`.

## Évolution

- Les changements additifs sont autorisés en `1.x`.
- La suppression ou le changement de sens d'un champ exige une nouvelle version majeure.
- Les anciennes URL valides doivent continuer à s'hydrater autant que raisonnablement possible.
