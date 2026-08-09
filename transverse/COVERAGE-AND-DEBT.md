# Couverture transverse et dette

État constaté le 9 août 2026 à partir de `main`, de la PR ENGINE #14 fusionnée et des PR ouvertes #11, #15 et #19.

## Matrice de traçabilité

| Invariant | Source normative | Implémentations / actifs | Preuve actuelle | Dette et owner |
|---|---|---|---|---|
| Loi canonique des pertes | `ARCHITECTURE-WAAR.md`, `TRANSVERSE-DECISIONS.md` | vecteurs et tests SIM de #11 ; `wai/supabase/functions/waar-simulate/simulator.js` de #19 | six tests SIM annoncés ; constantes WAI relues | même corpus non exécuté contre les deux côtés : #20 (`owner:x`) |
| Contrat d'URL WAI → `waar-sim` | `WAI-SIMULATOR-CONTRACT.md` | génération des liens WAI dans #19 ; snapshot `waar-sim` dans #11 | vérification manuelle des paramètres et de l'absence attendue de `forecast` | isoler les deux côtés : #9 et #18 ; smoke test : #21 |
| Intégrité des snapshots SIM/Lab | architecture et règles d'import | `simulator/legacy/` et `simulator/SHA256SUMS` dans #11 | contrôle X : 12 empreintes cohérentes et 3 divergentes sur les prototypes historiques ; correction demandée sur #11 | régénération des empreintes : #11 (`owner:sim`) ; reconstruction maintenable : #8 et #9 |
| Ingestion et API WAI | architecture, contrat | trois Edge Functions et SQL partiel dans #19 | test DOM userscript synthétique ; tests serveur absents | schéma, RLS et tests serveur : #16 (`owner:wai`) |
| Non-régression userscript | comportement RC0.12 importé par #19 | userscript monolithique et fixture DOM | test X : syntaxe valide et 1/1 test DOM passant ; identités réelles résiduelles à assainir sur #19 | assainissement : #19 ; couverture et modularisation : #18 (`owner:wai`) ; trajet inter-composants : #21 |
| Futur moteur | décisions transverses après arbitrage ENGINE | aucune codebase ENGINE, constat documenté par #14 | pas de comportement exécutable à tester | spécification : #12 ; ères : #13 (`owner:engine`) ; ouvrir une Issue X lors de la promotion d'une règle |
| Politique d'accès GitHub | architecture, PR #15 | tous les Workers | diff documentaire relu | fusion/review de #15 ; aucun test logiciel nécessaire |

## Limites actuelles

- Les imports SIM et WAI sont encore des PR ouvertes : leurs commandes ne sont pas disponibles sur `main`.
- La PR SIM #11 doit corriger trois empreintes SHA-256 avant intégration.
- La PR WAI #19 doit remplacer les identités réelles résiduelles de son test par des valeurs synthétiques.
- Les résultats SIM et WAI ne sont pas comparés automatiquement sur un même corpus.
- Le contrat d'URL est documenté mais n'a pas de test de bout en bout.
- Les tests des Edge Functions, de l'authentification, de l'isolation d'alliance et de l'idempotence n'existent pas encore.
- Le userscript est encore un livrable monolithique ; plusieurs comportements DOM et réseau restent difficiles à isoler.
- Aucune mécanique ENGINE n'est assez stabilisée et implémentée pour justifier un test transverse.
- Aucun ancien actif X autonome n'a été retrouvé. Cette absence est documentée ; aucun legacy fictif n'est créé.

## Plan priorisé

### P0 — Parité du moteur actuel

Issue #20, `owner:x`, après fusion de #11 et #19.

- charger les vecteurs SIM comme corpus unique ;
- exécuter les implémentations SIM et WAI ;
- comparer issue, taux, plafond, constantes et infirmerie ;
- signaler toute correction à l'owner métier concerné.

### P1 — Contrat WAI → simulateur

Issue #21, `owner:x`, après #9, #18 et #20.

- construire une URL depuis WAI ;
- hydrater `waar-sim` sans compte réel ni secret ;
- vérifier les champs de contrat, la compatibilité additive et l'absence de `forecast`.

### P1/P2 — Rendre les composants testables

Travail métier nécessaire avant l'intégration :

- #9 et #10 chez SIM pour isoler le calcul et versionner les scénarios ;
- #16 et #18 chez WAI pour tester le serveur et modulariser le userscript ;
- #8 chez SIM pour reconstruire le Lab.

X relit et intègre les preuves ; X ne réalise pas ces corrections fonctionnelles.

### Plus tard — Promotion du moteur futur

Lorsqu'une décision issue de #12 ou #13 est stabilisée, le dispatcher ouvre une Issue d'intégration `owner:x` reliant la spécification ENGINE, le preset SIM, les vecteurs et les éventuels consommateurs WAI.
