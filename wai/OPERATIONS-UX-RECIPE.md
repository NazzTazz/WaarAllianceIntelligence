# Recette UX Operations

Cette recette accompagne l’onglet Operations de l’administration WAI. Les données
de `test/fixtures/operations-ux.html` sont entièrement synthétiques et ne sont
jamais chargées par le module distribué.

## Parcours couvert

- Les trois catégories restent visibles avec leur disponibilité propre. Le nombre
  affiché pour la catégorie active respecte la recherche courante ; les catégories
  non lues affichent « Non vérifié » et aucun faux total.
- La recherche et la pagination conservent un contexte stable. Ouvrir un détail ne
  déclenche aucune lecture et revenir replace le focus sur la même personne.
- Le détail expose les faits et les dates avant l’action. Les erreurs sans identité
  prouvée s’ouvrent comme un groupe « Erreurs non attribuées ».
- Un rappel demande confirmation du pseudo, de l’identifiant serveur et de la
  version cible. Son `request_id` reste stable lors du rejeu de la même intention.
  « Rappel envoyé » ne signifie jamais « Client mis à jour ».
- `uncertain`, `sending`, les échecs confirmés, la temporisation et les raisons
  d’indisponibilité ont des libellés distincts. Un envoi incertain invite à attendre
  la relecture serveur, pas à renvoyer immédiatement.
- La couverture des fantômes et des erreurs est présentée comme prospective ; une
  date inconnue reste inconnue. Une interruption connue de télémétrie est affichée.
- Tous les contrôles sont natifs, ont un nom accessible et un focus visible. La
  catégorie active est aussi portée par `aria-current`, donc pas par la couleur seule.

## Recette locale

Depuis `wai/`, installer les dépendances puis servir le dossier avec un serveur
HTTP local. Ouvrir `test/fixtures/operations-ux.html`, sans envoyer de MP :

1. à 1440 × 900, vérifier les trois catégories sur une ligne, la liste lisible et
   le détail sans défilement horizontal ;
2. à 390 × 844, vérifier les catégories empilées, les contrôles sur une colonne,
   les faits du détail sur une colonne et l’absence de défilement horizontal ;
3. naviguer avec Tab et Entrée, ouvrir Fixture Alpha, revenir et vérifier que le
   focus retourne sur Fixture Alpha ;
4. rechercher Fixture Beta, changer de catégorie et utiliser Précédent/Suivant ;
5. interrompre le module et vérifier que la vue injectée est retirée et que le
   contenu natif retrouve son état initial.

La fixture n’appelle aucune API et ne constitue ni une preuve d’envoi WaarTools,
ni une preuve d’intégration dans une session Waar authentifiée.

## Preuves et limites de cette passe

Le test `module-manager.test.mjs` monte le vrai module dans la structure
`#contenu_connecte`, exerce la navigation, le détail, le focus de retour, la
confirmation de destinataire, le rejeu idempotent, l’incertitude, la recherche et
le démontage. Les contrats serveur Operations restent couverts séparément par les
tests du serveur et PostgreSQL du SHA fonctionnel de départ.

La tentative initiale avec `agent-browser` a échoué avant ouverture de la fixture
(`CDP response channel closed`). Les captures ont ensuite été produites avec Edge
headless piloté par CDP, sur la fixture servie en HTTP local :

```text
node tools/capture-operations-ux.mjs 390 844 test/fixtures/operations-ux-390.png
→ {"innerWidth":390,"innerHeight":844,"scrollWidth":390}
node tools/capture-operations-ux.mjs 1440 900 test/fixtures/operations-ux-1440.png
→ {"innerWidth":1440,"innerHeight":900,"scrollWidth":1425}
```

Les mesures démontrent l’absence de défilement horizontal de la page. La barre de
sections conserve son défilement interne prévu sur le viewport étroit : Tab déplace
le focus vers les onglets hors champ et les fait défiler, tandis qu’un geste
horizontal donne accès aux mêmes onglets au toucher. Les captures
vérifient la composition dans un conteneur qui reproduit la grille `.col-12` de
Waar. Aucune session Waar
authentifiée ni compte de recette WaarTools n’était disponible : les autres styles
hérités du jeu, la navigation réelle, le transport MP réel et son destinataire de
test restent à vérifier en staging. Aucun MP réel n’a été envoyé.
