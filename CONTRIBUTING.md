# Contribuer

Le workflow complet et normatif est décrit dans
[`DEVELOPMENT-WORKFLOW.md`](DEVELOPMENT-WORKFLOW.md). Cette page en est la
checklist courte.

Toute contribution respecte aussi la frontière définie dans
[`PROJECT-BOUNDARIES.md`](PROJECT-BOUNDARIES.md) : WAI est indépendant de Waar et
ne redistribue aucun élément privé du jeu.

## Avant de modifier

1. Partir de `main` et créer une branche dédiée.
2. Identifier toutes les surfaces concernées par le changement.
3. Vérifier la source de vérité applicable et le niveau de preuve avant de
   recopier une constante ou une règle métier.

## Pendant le changement

- Modifier les sources modulaires, jamais un artefact généré isolément.
- Pour WAI, modifier `wai/src/`, puis exécuter `npm run build` dans `wai/` et
  committer le userscript régénéré avec ses sources.
- Ajouter une migration Supabase au lieu de réécrire une migration fusionnée.
- Garder `simulator/legacy/` immuable.
- Répercuter toute règle de combat sur l'API, le simulateur public, le preset
  courant du Lab, les vecteurs, les scénarios et la documentation concernés.
- Ne jamais ajouter de secret, jeton configuré, fichier `.env` ou donnée réelle.

## Avant la PR

Exécuter les commandes correspondant au périmètre dans la matrice de
`DEVELOPMENT-WORKFLOW.md`. Au minimum, un changement WAI exécute `npm run build`,
`npm run check` et `npm test`; un changement simulateur exécute ses tests, les
scénarios et son build.

La PR explique le pourquoi, le comportement modifié, les migrations éventuelles
et les commandes réellement exécutées. Elle cible `main` et n'est fusionnée
qu'après résolution des reviews et validation de la CI.
