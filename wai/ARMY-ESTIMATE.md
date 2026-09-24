# Estimation d'armée adverse

Décision métier : [issue #150](https://github.com/NazzTazz/WaarAllianceIntelligence/issues/150).

WAI transforme les rapports d'espionnage et les pertes des combats accessibles au
joueur en une estimation des quatre quantités adverses. Une population issue d'un
espionnage donne l'échelle ; les pertes des combats donnent les proportions.
Sans espionnage ou sans pertes exploitables, la composition reste inconnue.
L'interface affiche la date de la preuve, le nombre de combats et le niveau de
confiance. Elle ne confirme jamais une composition inférée comme un fait observé.

Le module `wai-estimate` est découvert après authentification et téléchargé à
l'ouverture. Son opération nommée `calculate` reçoit le joueur autorisé et la
cible ; le serveur recalcule le scope, isole les observations personnelles et
d'alliance, puis renvoie seulement l'estimation et sa provenance. Il ne lit pas
l'armée du demandeur et ne calcule pas d'issue de combat. Le cœur conserve les
actions « Calculer l'armée » dans le Journal, les rapports de combat, les profils
et la page Attaquer. Les indicateurs de renseignements du Journal restent actifs.

Le lien vers `https://sim.waar-tools.fr/` ne contient aucun paramètre. Le joueur
recopie chaque quantité s'il choisit de simuler. WAI ne copie ni n'envoie ces
valeurs au simulateur. L'ancien `POST /v1/simulate` répond `410` même pour un
client possédant encore son ancien bouton.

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
