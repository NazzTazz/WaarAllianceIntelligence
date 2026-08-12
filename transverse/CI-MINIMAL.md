# CI du projet WAI

## Objectif

Exécuter les tests sans secret, navigateur réel, compte Waar ou déploiement distant. Une CI rouge doit indiquer le composant ou le contrat en défaut.

## Jobs actuels

- le simulateur vérifie ses vecteurs, ses scénarios et son build ;
- WAI vérifie le userscript et ses modules ;
- les changements du contrat déclenchent les vérifications concernées.

## Parité à protéger

Les chemins importants sont :

- simulator/waar-sim/** ;
- wai/supabase/functions/waar-simulate/** ;
- wai/src/** ;
- WAI-SIMULATOR-CONTRACT.md ;
- ARCHITECTURE-WAI.md ;
- TRANSVERSE-DECISIONS.md.

## Hors CI

- secrets de production ;
- appels aux déploiements Vercel ou Supabase ;
- données réelles de joueurs ;
- snapshots historiques comme source d'exécution principale ;
- tests visuels lourds ou navigateur authentifié.
