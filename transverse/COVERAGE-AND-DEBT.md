# Couverture transverse et dette

État après l'alignement du moteur réel fusionné le 14 août 2026.

## Matrice de traçabilité

| Invariant | Source normative | Implémentations | Preuve automatisée | Dette restante |
|---|---|---|---|---|
| Statistiques, multiplicateurs et pertes | référence externe vérifiée le 2026-08-14, `TRANSVERSE-DECISIONS.md` | API, public, preset courant du Lab | vecteurs canoniques et scénarios victoire/défaite | taux météo exact non exposé ; accès moteur non garanti |
| Indépendance WAI / Waar | `PROJECT-BOUNDARIES.md` | architecture, workflow, CI et documentation | absence de source privée et de dépendance de build/runtime | contrôler toute future intégration ou proposition de miroir |
| Contrat WAI → simulateur | `WAI-SIMULATOR-CONTRACT.md` | construction URL WAI, hydratation public, API | tests URL/UI et scénarios | formaliser un schéma JSON unique si le contrat grossit |
| Source ↔ userscript distribué | `wai/src/` et `DEVELOPMENT-WORKFLOW.md` | userscript assaini committé | `build:check`, tests de build et CI | aucune édition directe tolérée |
| Ingestion et cloisonnement WAI | migrations et contrats Supabase | trois Edge Functions | Node, pgTAP et intégration HTTP/DB locale | smoke tests distants restent manuels |
| Intégrité des snapshots | `simulator/docs/LEGACY.md` | `simulator/legacy/` | `SHA256SUMS` | archives non représentatives du moteur courant |
| Distribution WAI | `wai/DISTRIBUTION.md` | tag, workflow Release, build configuré hors Git | version/tag, ascendance, SRI Chart.js | injection et diffusion privées restent manuelles |

## Couverture acquise

- le userscript est découpé en modules et régénéré de façon déterministe ;
- les effectifs et modificateurs connus sont la source du calcul, le score agrégé
  restant une observation de contrôle ;
- moral réel, caserne, boost, météo, arrondi des pertes et coût d'infirmerie sont
  couverts ;
- le public et le Lab exécutent les scénarios communs ;
- les migrations reconstruisent une base vide et les trois Edge Functions sont
  testées contre une pile locale ;
- la CI couvre désormais vecteurs, scénarios, public, Lab, WAI et Supabase.

## Dette priorisée

### P0 — prévenir les divergences

- conserver les commandes de génération et de vérification dans chaque PR WAI ;
- maintenir les règles transverses atomiquement sur toutes les implémentations ;
- refuser toute correction directe d'un artefact ou d'un snapshot historique.

### P1 — réduire la duplication du moteur

- étudier un noyau partagé consommable par l'API JavaScript et le front TypeScript,
  sans coupler le navigateur au runtime Supabase ;
- conserver les vecteurs comme arbitre pendant cette extraction.

### P1 — météo exacte

- remplacer les catégories estimées si Waar expose le taux d'impact réel ;
- versionner alors le corpus et documenter la compatibilité des anciens rapports.

### P2 — exploitation

- ajouter des smoke tests contrôlés pour staging ;
- rattacher chaque déploiement Vercel et Supabase à un commit ou un tag ;
- élargir les fixtures DOM lorsque de nouvelles pages Waar sont collectées.

Le suivi opérationnel appartient aux Issues et pull requests GitHub. Ce document
est une photographie de couverture, pas une file de tâches parallèle.
