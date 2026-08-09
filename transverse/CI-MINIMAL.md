# Proposition de CI minimale

Cette proposition décrit la première CI utile ; elle ne déploie aucun workflow tant que les imports et commandes ne sont pas fusionnés et stabilisés.

## Objectif

Exécuter les preuves déjà utiles avec Node.js 20, sans secret, navigateur réel, Supabase distant ni déploiement. Une CI rouge doit désigner clairement le composant ou l'invariant transverse en défaut.

## Étape 1 — Tests propres aux composants

Sur pull request et sur `main` :

1. job `sim-unit` si `simulator/**` ou un contrat de simulation change :
   - `npm test` dans `simulator/` ;
2. job `wai-unit` si `wai/**` ou un contrat WAI change :
   - `npm ci` puis `npm test` dans `wai/`.

Chaque job possède son propre cache npm et ne dépend d'aucun secret.

## Étape 2 — Parité transverse

Après réalisation de #20, ajouter un job `canonical-parity` déclenché si l'un de ces chemins change :

- `simulator/vectors/**` ;
- les modules de calcul SIM ;
- `wai/supabase/functions/waar-simulate/**` ;
- `ARCHITECTURE-WAAR.md` ;
- `TRANSVERSE-DECISIONS.md` ;
- `WAI-SIMULATOR-CONTRACT.md`.

Le job exécute une commande racine unique, par exemple `npm run test:parity`, et ne déploie rien.

## Étape 3 — Smoke test du contrat

Après #9, #18 et #21, ajouter un job sans navigateur complet qui :

- génère une URL de simulation via le module WAI ;
- hydrate le parseur de paramètres de `waar-sim` ;
- vérifie le scénario obtenu et l'absence de `forecast`.

Un navigateur headless ne sera ajouté que si l'hydratation ne peut raisonnablement pas être testée au niveau module. Les parcours Waar authentifiés restent hors CI tant qu'une fixture sûre et stable n'existe pas.

## Ce qui n'entre pas dans la CI initiale

- appels aux déploiements Vercel ou Supabase ;
- secrets de production ;
- données, comptes ou rapports Waar réels ;
- reconstruction systématique des bundles legacy ;
- matrice de versions Node ou multi-OS ;
- tests visuels lourds.

## Séquence de mise en place

1. fusionner et stabiliser les commandes de #11 et #19 ;
2. exécuter séparément les tests SIM et WAI ;
3. réaliser #20 et activer la parité ;
4. réaliser #9 et #18 ;
5. réaliser #21, puis seulement évaluer le besoin d'un navigateur headless.

Ce séquencement garde la CI lisible : unités métier d'abord, invariant transverse ensuite, smoke test contractuel enfin.
