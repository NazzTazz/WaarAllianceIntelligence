# Collecteur chargé depuis l'API

Cette tranche de l'issue #137 déplace le cycle de collecte du Journal, de
l'armée, de la mine et de la météo dans `src/modules/collector-runtime.js`. Le
module `modules/collector.mjs` est généré avec ses parseurs par `npm run build`.
`npm run check` refuse une divergence avec les sources. Le userscript rc.31
contient le cœur d'identité, l'activation et l'association par MP, le catalogue,
le transport borné, la file persistante et les vues. Il ne contient plus l'URL
`/v1/ingest` ni la boucle de collecte.

Après lecture du credential local, le cœur demande le catalogue schéma 3. Le
descripteur `wai-collector` a la surface `background` et le contrat hôte 4. Son
code est téléchargé automatiquement, vérifié par SHA-256 et importé comme ES
module. Le cœur lui fournit des opérations limitées : état et file du joueur,
association vérifiée, publication des observations pour les vues, et requête
nommée `ingest` sous la route du module. Le module ne reçoit pas le Bearer.
Le code téléchargé s'exécute toutefois dans l'environnement du userscript :
le contrat hôte ne constitue pas un bac à sable pour ce code de confiance.
La découverte est revalidée toutes les 30 secondes et au retour au premier
plan. Une nouvelle version ou empreinte remonte un nouveau module sans mise à
jour du userscript, tant que le contrat hôte 4 suffit.

## Lectures sur Waar

Depuis la version 0.2.0 du module, chaque page de Waar lue par le collecteur
(`/alliance`, `/classement/alliances`, `/armee`, `/mine`, `/meteo`,
`/journal_de_bord` et sa pagination, `/profil/<id>`) porte l'en-tête
`X-Waar-Client: wai-collector/<version>`. Waar peut ainsi attribuer ce trafic
d'arrière-plan à WAI. L'en-tête est déclaratif : il étiquette, il ne prouve
rien. Les lectures faites par le cœur du userscript (activation par MP,
classement des alliances à l'association) ne le portent pas encore ; elles
l'auront à la prochaine version du userscript.

Le module règle lui-même sa cadence, sans changement du contrat hôte 4 :

- onglet visible : un cycle au chargement de la page, puis à chaque
  battement du cœur (deux minutes), comme avant ;
- onglet masqué : au plus un cycle toutes les dix minutes, et aucun au
  chargement d'une page ouverte en arrière-plan. Au retour au premier plan, le
  module rattrape aussitôt si le dernier cycle date de plus de deux minutes ;
- échec de lecture de Waar (HTTP en erreur, réseau, compte différent) : le
  premier est retenté au battement suivant, puis les lectures s'espacent à 4,
  8, 16 et 30 minutes tant que l'échec persiste. Un cycle réussi rétablit la
  cadence normale ;
- session Waar expirée (Waar renvoie la page `/login`) : la page cesse de lire
  Waar jusqu'à son rechargement.

Une erreur de l'API WAI ne ralentit pas les lectures : seules les erreurs
marquées `waar` par les lecteurs de pages le font.

## File et compatibilité

Le format des clés GM `queue:v3` et `state:v3`, les contextes de collecte, la
quarantaine et la confirmation des anciens lots sont inchangés. Le cœur
conserve l'envoi jusqu'à l'ACK complet et les anciennes contributions lors
d'un échec réseau ou du retrait du module. Les nouveaux événements sont écrits
dans la file avant de mémoriser leurs empreintes : une interruption pendant
une mise à jour du module ne peut pas marquer un rapport comme vu avant sa
mise en file. Les anciens userscripts continuent
d'appeler `/v1/ingest` ; la nouvelle opération utilise exactement le même
gestionnaire serveur et les mêmes vérifications. Publier l'API contenant le
module et sa route avant de distribuer rc.31. Un rc.31 face à une API plus
ancienne ne collecte pas et laisse les lots locaux en attente.

## Autorisation et provenance

Le téléchargement demande aujourd'hui un credential actif ; l'ingestion
vérifie en plus le joueur, l'alliance, la révision d'association et la structure
du lot. La découverte n'implémente pas encore une permission de collecte
administrable par joueur. Un utilisateur autorisé peut inspecter le module et
ses requêtes. Le serveur ne peut pas déduire la provenance des valeurs de la
seule session du navigateur : les rapports restent des observations attribuées
au contributeur, et non des rapports attestés par Waar.

## Vérification avant publication

La suite JSDOM exécute le module généré avec les pages de test, l'association,
la collecte et l'ACK. Les tests de file couvrent l'échec d'envoi, le maintien
des lots et la reprise confirmée. Les tests API et le test de pile Docker
contrôlent descripteur, code, empreinte et route d'ingestion. La recette
Chrome/Tampermonkey avec rc.31 et l'API compatible reste nécessaire pour
valider l'import Blob sous la CSP de Waar.

Mesure locale du build non minifié rc.30 → rc.31 : userscript 169 549 →
166 961 octets (gzip 40 835 → 39 249). Le module de collecte représente
25 746 octets (gzip 7 395) téléchargés après l'association du compte.
