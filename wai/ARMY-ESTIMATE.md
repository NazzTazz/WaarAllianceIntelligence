# Estimation d'armée adverse

Décision métier : [issue #150](https://github.com/NazzTazz/WaarAllianceIntelligence/issues/150).

WAI transforme les rapports d'espionnage et les pertes des combats accessibles au
joueur en une estimation des quatre quantités adverses. Une population issue d'un
espionnage donne l'échelle ; les pertes des combats donnent les proportions.
Sans espionnage ou sans pertes exploitables, la composition reste inconnue.
L'interface affiche séparément la date d'observation de l'espionnage et celles
des combats utilisés, le nombre de combats, le niveau de confiance et une borne
indicative à 95 % pour chaque quantité. Cette borne de Wilson porte sur les
pertes observées : elle suppose la population espionnée exacte et ne couvre pas
les biais propres aux combats. Elle ne confirme jamais une composition inférée
comme un fait observé.

Le module `wai-estimate` est découvert après authentification et téléchargé à
l'installation de son hôte contextuel. Le module possède le repérage des rapports,
les icônes cible, le bloc latéral et ses styles ; le userscript ne connaît que le
chargement générique des modules contextuels. Son opération nommée `calculate` reçoit le joueur autorisé et la
cible ; le serveur recalcule le scope, isole les observations personnelles et
d'alliance, puis renvoie seulement l'estimation et sa provenance. Il ne lit pas
l'armée du demandeur et ne calcule pas d'issue de combat. Une icône de calcul
alignée avec l'accusé de réception dans le titre des rapports du Journal ouvre
un bloc dédié dans la barre latérale WAI sans masquer le Journal. Le calcul
commence directement pour la cible du rapport ; aucune saisie de cible ni entrée
de menu ne permet de lancer une estimation libre. Les sources et observations sont
repliées par défaut. Les symboles
d'unités sont repris d'un rapport de combat présent dans la page, avec repli sur
des icônes intégrées lorsqu'aucun rapport ne fournit de symbole. La décoration du Journal n'appelle pas l'API d'estimation :
seul le clic demande le calcul. Les accusés de réception des rapports restent
visibles ; les indicateurs dérivés d'une estimation automatique sont retirés.

Le lien vers `https://sim.waar-tools.fr/` ne contient aucun paramètre. Le joueur
recopie chaque quantité s'il choisit de simuler. WAI ne copie ni n'envoie ces
valeurs au simulateur. L'ancien `POST /v1/simulate` répond `410` même pour un
client possédant encore son ancien bouton.

## Ère en cours

Seuls les espionnages et combats de l'ère Waar en cours servent de preuves. Une
cible qui n'a pas été espionnée depuis le début de l'ère est donc inconnue, même
si WAI conserve des rapports plus anciens.

## Publication

Publier l'API avant le userscript rc.32. Les anciens clients perdent alors la
simulation immédiatement : leur requête reçoit `410` et ne divulgue plus de
pronostic. Le nouveau cœur remplace leurs boutons par les actions d'estimation.
Une nouvelle version du module peut ensuite être servie sans réinstaller le
userscript tant que le contrat hôte 3 suffit. Une nouvelle permission Tampermonkey
ou capacité hôte exige une version du cœur.

Vérifier sur staging : catalogue autorisé, refus avant authentification, réponse
inconnue et inférée, changement de compte, quatre points d'entrée Waar, absence
de paramètres dans le lien externe, et refus de l'ancienne route. La production
ne doit être publiée qu'après cette recette et les contrôles CI PostgreSQL/Docker.
