# CI du projet WAI

## Objectif

Une CI rouge doit identifier la surface ou le contrat en défaut sans dépendre
d'un compte Waar, d'un secret de production ou d'un navigateur authentifié.

## Workflow `Simulator and WAI checks`

Déclenché par les changements du simulateur, de WAI, du contrat et des documents
normatifs. Il exécute quatre jobs avec Node.js 22 :

| Job | Vérifications |
|---|---|
| `canonical vectors` | corpus `simulator/vectors/` et combats déterministes |
| `waar-sim build and tests` | tests unitaires, scénarios public/Lab et build Vite |
| `waar-lab build and tests` | tests du modèle et de l'interface, typecheck et build |
| `WAI tests and checks` | régénération, parité source/artefact, intégrité Chart.js, tests userscript et contrats serveur |

## Workflow `WAI Supabase`

Déclenché lorsque `wai/supabase/**` ou ses dépendances changent. Il démarre une
pile Supabase locale, reconstruit la base depuis les migrations, exécute pgTAP,
sert les Edge Functions et lance les tests HTTP/DB d'authentification, de
cloisonnement, de concurrence, d'idempotence, de conflit et de rollback.

## Workflow `WAI release`

Déclenché par un tag `wai-v*`. Il vérifie que le tag correspond à la version de
`wai/package.json` et pointe sur un commit intégré à `main`, puis reconstruit et
teste le userscript avant de publier uniquement l'artefact assaini.

## Hors CI

- déploiement automatique des migrations ou fonctions en production ;
- injection d'un jeton WAI dans un userscript ;
- actions dans le jeu ou données réelles de joueurs ;
- validation du taux météo exact, non exposé par l'interface Waar ;
- smoke tests authentifiés sur les environnements distants.

La procédure complète et les commandes locales figurent dans
`DEVELOPMENT-WORKFLOW.md`.
