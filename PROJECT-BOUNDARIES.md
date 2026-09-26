# Périmètre et indépendance de WAI

Statut : document normatif du dépôt.

## Principe

Waar Alliance Intelligence (WAI) est un outil poweruser indépendant destiné aux
joueurs de Waar. Ce dépôt contient exclusivement WAI et ses composants :
userscript, API, stockage, simulateurs, tests et documentation.

Waar est un jeu externe. Son code, son infrastructure, sa gouvernance et son cycle
de publication ne font pas partie de ce projet. WAI ne doit jamais devenir un
monorepo du jeu ni dépendre de son dépôt privé pour fonctionner, être construit ou
être testé.

## Accès ponctuel au moteur Waar

Un accès autorisé aux sources ou aux paramètres du moteur Waar peut servir à
contrôler la conformité du simulateur. Cet accès est un privilège ponctuel,
révocable et non contractuel. Il ne constitue :

- ni une dépendance technique de WAI ;
- ni un droit de redistribution ;
- ni une garantie d'accès futur ;
- ni une autorité sur le développement ou l'exploitation de Waar.

Le dépôt conserve uniquement les règles dérivées nécessaires à WAI, leur date et
leur niveau de preuve, sous forme de décisions, vecteurs, scénarios et tests. Il ne
publie pas les sources privées, dumps, secrets, données de joueurs ou autres
éléments confidentiels consultés pour les vérifier.

## Niveaux de preuve

Toute affirmation sur le comportement de Waar emploie l'un des statuts suivants :

| Statut | Signification |
|---|---|
| vérifié le `<date>` | confronté à une source autorisée ou à des paramètres actifs à cette date |
| observé | constaté depuis l'interface ou des résultats accessibles au joueur |
| inféré | déduit d'observations, avec une incertitude documentée |
| expérimental | hypothèse ou variante confinée au Lab |

Une règle vérifiée n'est pas réputée éternellement actuelle. Si l'accès au moteur
n'est plus disponible, WAI conserve la dernière version vérifiée, sa date et ses
preuves reproductibles ; toute évolution non confirmée reste observée, inférée ou
expérimentale.

## Conséquences d'architecture

- Aucun build, test ou déploiement WAI ne requiert l'accès au dépôt privé de Waar.
- Le userscript observe et enrichit l'interface accessible au joueur ; il
  n'automatise aucune action de jeu. L'activation WAI autorise uniquement la
  connexion du compte technique, l'envoi d'un MP de preuve d'identité et sa
  lecture par l'installation concernée, ainsi que la lecture des profils et du
  classement nécessaires à la vérification périodique de l'alliance.
  L'administration Operations autorise en outre un rappel MP individuel de mise à
  jour du client, déclenché explicitement par un opérateur et contrôlé côté serveur.
  Elle n'autorise aucune attaque,
  espionnage ou action économique.
- L'API, les simulateurs et le Lab appartiennent à WAI. Ils reproduisent un modèle
  documenté de Waar sans intégrer son moteur.
- Les vecteurs et scénarios versionnés sont l'arbitre reproductible entre les
  implémentations WAI.
- Une indisponibilité de Waar ou de ses sources doit produire un état explicite,
  jamais une règle inventée présentée comme certaine.

## Miroir éventuel

Un éventuel clone de conservation ou miroir « source de vérité » du code de Waar
doit être explicitement autorisé, isolé dans un dépôt distinct, privé et soumis à
ses propres règles d'accès et de rétention. Il ne rejoint pas ce dépôt et ne change
pas l'indépendance de WAI.

## Vocabulaire

| Terme | Désigne |
|---|---|
| Waar | le jeu externe |
| WAI | Waar Alliance Intelligence, l'outil poweruser indépendant |
| simulateur public | une composante de WAI destinée aux joueurs |
| Lab | une composante WAI de vérification et d'expérimentation |
| moteur Waar | une référence externe éventuellement consultable, jamais un composant WAI |
