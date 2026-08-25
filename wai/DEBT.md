# Dette technique WAI

État après la modularisation et l'alignement moteur du 14 août 2026.

## Dette active

1. **Fixtures DOM limitées** — le Journal synthétique couvre le trajet principal,
   mais chaque nouvelle page ou variante AJAX doit recevoir une fixture minimale.
2. **Météo exacte indisponible** — WAI collecte la catégorie visible, pas le taux
   d'impact interne. Le simulateur applique donc les facteurs estimés documentés.
3. **Déploiement Supabase explicite** — migrations et fonctions sont reproductibles
   et testées localement, mais staging et production nécessitent encore des smoke
   tests et identifiants opérateur.
4. **Distribution privée du credential** — la Release reste assainie ; l'injection
   et la remise du userscript configuré demeurent une opération hors Git.
5. **Dépendances runtime distantes** — Chart.js est verrouillé et protégé par SRI,
   mais reste chargé depuis un CDN ; les fonctions Deno utilisent aussi des imports
   npm distants.
6. **Duplication du calcul de combat public** — Fastify et la compatibilité
   Supabase partagent désormais `shared/simulation.js`, mais l'interface publique
   applique encore les mêmes vecteurs sans paquet runtime commun.

## Dette remboursée

- le userscript est découpé par responsabilité dans `src/runtime/` ;
- le moteur serveur canonique est sorti de l'arborescence Supabase historique ;
- la CI sélectionne les suites selon les composants réellement modifiés ;
- sa génération est déterministe et contrôlée par le build, les tests et la CI ;
- schéma, migrations, RLS et trois Edge Functions sont reproductibles ;
- auth, cloisonnement, concurrence, idempotence, conflits et rollback sont testés
  contre une pile Supabase locale ;
- moral, Caserne, boost et météo connus sont conservés dans les snapshots et
  appliqués par la simulation ;
- les données réelles ont été remplacées par des fixtures synthétiques.

## Priorités

### P0 — conserver les garanties acquises

- ne jamais éditer `waar-wai-collector.user.js` directement ;
- ne jamais réécrire une migration fusionnée ;
- maintenir API, public, Lab, vecteurs et contrat dans une même PR métier.

### P1 — élargir la non-régression

- ajouter des fixtures par page Waar et par erreur réseau ;
- couvrir les migrations d'alliance et les séries temporelles longues ;
- formaliser des smoke tests staging reproductibles.

### P2 — réduire la dépendance aux runtimes externes

- évaluer l'embarquement de Chart.js au build ;
- étudier un noyau partagé du calcul sans coupler front et Edge Functions.

Les chantiers opérationnels sont suivis dans les Issues GitHub. Ce document reste
un inventaire de dette, pas une liste de tâches concurrente.
