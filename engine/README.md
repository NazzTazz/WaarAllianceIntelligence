# ENGINE — inventaire et dette

Statut : inventaire initial lié à l’Issue #5, réalisé le 9 août 2026.

## Conclusion

Aucune codebase, aucun prototype exécutable et aucun artefact legacy appartenant à la juridiction `owner:engine` n’a été retrouvé.

ENGINE porte aujourd’hui le game design du futur moteur et les choix de mécaniques. Il ne possède pas encore d’implémentation. Ce constat évite d’archiver artificiellement sous ENGINE des outils qui appartiennent au Simulateur.

## Emplacements et sources vérifiés

- branche canonique `main` de `NazzTazz/Waar` ;
- documents canoniques `ARCHITECTURE-WAAR.md`, `TRANSVERSE-DECISIONS.md` et `WAI-SIMULATOR-CONTRACT.md` ;
- recherche dans le repository sur les termes et chemins liés à ENGINE, au moteur V2, aux matrices, à ExtraBall et au legacy ;
- artefacts de travail disponibles dans le workspace partagé ;
- projet local `waar-lab/` ;
- HTML autonome `Waar Replica Lab v0.2`.

### Éléments explicitement exclus

| Élément | Classement | Motif |
|---|---|---|
| `waar-lab` | `owner:sim` | Outil d’expérimentation et de comparaison ; l’architecture attribue sa codebase au Simulateur. |
| `Waar Replica Lab v0.2` | `owner:sim` | Réplique et calibration du moteur actuel, sans règles futures. |
| `waar-sim`, presets legacy et vecteurs | `owner:sim` | Référence exécutable du moteur actuel. |
| API `waar-simulate` | `owner:wai` | Implémentation serveur du modèle actuel. |
| Idées discutées de moteur V2 et d’ères multiples | `owner:engine` | Matière de conception non stabilisée ; ce ne sont pas encore des artefacts exécutables ni des décisions canoniques. |

Aucun snapshot ENGINE n’est donc commité ni publié en Release à ce stade.

## Dette existante

### Dette structurelle

1. Il n’existe pas de spécification ENGINE versionnée du moteur V2.
2. Les statuts « idée », « hypothèse à tester », « paramètre de Lab » et « règle décidée » ne disposent pas encore d’un format de passage explicite.
3. Il n’existe pas encore de protocole formalisé pour évaluer des variantes entre ères sans modifier trop de variables simultanément.
4. La frontière de promotion d’un concept ENGINE vers une expérimentation SIM, puis vers une décision transverse, doit être rendue reproductible.

### Choix de game design encore ouverts

Les sujets suivants ne sont pas traités comme de la dette technique et ne deviennent pas canoniques par leur mention ici :

- matrices de contres et asymétries entre unités ;
- ExtraBall, sa probabilité, sa puissance et son ordre de résolution ;
- moral, variance, pertes et infirmerie du futur moteur ;
- paramètres administrables par ère ;
- durée, chevauchement et règles des ères simultanées ;
- modalités du vote communautaire ;
- métriques et seuils permettant de conserver, corriger ou abandonner une expérimentation.

## Plan de remboursement priorisé

### P1 — Spécification du moteur V2

Issue #12 : spécification proposée dans [`V2-SPEC.md`](V2-SPEC.md), avec modèle paramétrique, ordre d’évaluation, invariants, paramètres et exemples reproductibles.

Cette étape reste documentaire côté ENGINE. Le document est une proposition expérimentale et ne canonise aucune valeur. Une implémentation dans `waar-lab` devra faire l’objet d’une Issue `owner:sim` distincte.

### P2 — Protocole des ères glissantes

Issue #13 : protocole proposé dans [`ERAS-PROTOCOL.md`](ERAS-PROTOCOL.md), avec cycle standard/expérimental, porte de population, budget de variation, métriques, garde-fous communautaires et cadre de vote.

Les valeurs chiffrées du protocole restent marquées `PROPOSÉ` jusqu’à validation administrative et enregistrement d’une décision transverse.

### Promotion vers l’implémentation

Un concept suit l’ordre suivant :

1. proposition ENGINE explicitement marquée comme non canonique ;
2. arbitrage de game design et paramètres retenus ;
3. enregistrement des décisions stabilisées dans `TRANSVERSE-DECISIONS.md` ;
4. Issue SIM pour l’expérimentation dans le Lab ;
5. Issue transverse si une exigence de parité ou d’intégration apparaît ;
6. seulement après validation, découpage vers les composants de production compétents.

## Exécution

Ce répertoire ne contient volontairement aucun code. Il n’existe donc aucune commande de build ou d’exécution ENGINE à documenter pour cet inventaire.

La première future codebase ENGINE ne devra être créée que si ENGINE acquiert réellement un artefact exécutable distinct des simulateurs. Les décisions conceptuelles restent documentaires tant que ce seuil n’est pas franchi.
