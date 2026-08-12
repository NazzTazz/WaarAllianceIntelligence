# Waar Alliance Intelligence 3.0 RC0.12

Userscript Tampermonkey communautaire pour mutualiser les renseignements Waar
au sein de l'alliance et enrichir le Journal ainsi que la page « Attaquer »
avec le simulateur.

## Statut de ce snapshot

Ce dossier archive la codebase fonctionnelle la plus récente disponible au
9 août 2026. La version `3.0.0-rc.12` a été validée localement sur la capture
du Journal de référence ; elle n'avait pas encore été déployée au moment de
l'import GitHub. La RC0.11 est le dernier livrable antérieur conservé hors Git
dans les archives de travail.

Le fichier `waar-nazz-collector.user.js` est encore la source maintenue et le
livrable userscript. Ce couplage est une dette recensée dans `DEBT.md`, pas un
modèle d'architecture à reproduire.

## Fonctionnement

Le script détecte automatiquement :

- le joueur connecté depuis le lien « Accès à mon profil » ;
- son pseudonyme depuis ses rapports ;
- la météo actuelle publiée sur `/meteo` ;
- le niveau de la Caserne de l'alliance et son bonus d'attaque de 0,75 % par niveau ;
- le nom de son alliance depuis `/alliance`, puis son identifiant unique depuis
  `/classement/alliances` ;
- l'absence d'alliance, isolée dans un périmètre personnel.

Il collecte les combats, espionnages, états d'armée et états de mine. Chaque
envoi utilise le contrat :

```json
{
  "schema_version": 2,
  "source_player": { "id": 958, "name": "Nazz" },
  "source_alliance": { "id": 42, "name": "Fucking Rogue Ponies", "key": "id:42" },
  "events": []
}
```

Le jeton Bearer est associé côté serveur à une liste explicite de couples
`(joueur, alliance)`. L'identité et la provenance restent déclarées par chaque
trame, mais l'API les refuse si elles sortent du périmètre de cette clé.

## Rapports vus par les deux camps

L'unicité d'une observation est :

```text
(source_player_id, report_type, report_id)
```

Les deux copies d'un même combat sont donc conservées. Le moteur les regroupe
par `report_id` uniquement au moment de l'inférence afin de ne pas compter deux
fois le même affrontement. Une divergence pour une même copie source est mise
en quarantaine et ne remplace pas silencieusement la première version.

## Simulation

Le front-end envoie seulement :

```json
{ "requests": [{ "attacker_id": 958, "target_id": 956 }] }
```

L'API retrouve le dernier état de l'attaquant, en déduit son alliance, puis
utilise uniquement les espionnages et combats collectés dans ce périmètre. La
composition brute de l'armée alliée n'est pas renvoyée par l'API ; le lien vers
le simulateur utilise la copie locale de l'armée du joueur connecté. Il joint
aussi la météo actuelle pour décrire le combat immédiat. Les prévisions ne sont
pas transmises : le simulateur sait comparer lui-même l'effet des différents
climats, tandis que le joueur conserve la charge de trouver un créneau favorable.
La météo actuelle est transmise même lorsqu'aucune composition adverse n'a encore
pu être inférée : le camp B reste alors vide, mais le contexte présent est conservé.
Le bonus offensif du camp A provient de la Caserne de son alliance. Le simulateur
n'invente aucun bonus de Caserne pour le camp ennemi, qui reste inconnu.
Sur `/attaquer`, toutes les cibles affichées reçoivent la même pastille et le
même lien enrichi que les rapports d'espionnage du Journal.
Un second lien `PNJ` est ajouté à chaque cible dans le Journal et sur
`/attaquer`. Il ouvre le simulateur en mode PNJ avec la population du dernier
espionnage connu ; la composition `60 % / 30 % / 0 % / 10 %` est alors calculée
automatiquement par le simulateur.

## Indicateurs intégrés au Journal

Les rapports utilisent Font Awesome 5 Pro et les variables CSS déjà chargées
par Waar :

- `fas fa-check-circle` après un ACK `ingested` ou `already_known` de l'ingest ;
- `fas fa-history` lorsqu'un espionnage personnel plus récent existe ;
- la même icône en `var(--bleu)` lorsque le renseignement plus récent vient de
  l'alliance, sans afficher l'identité de sa source ;
- `fas fa-helmet-battle` pour une composition connue directement ;
- `fal fa-helmet-battle` pour une composition inférée par WAI.

Les tooltips donnent la date et l'ancienneté de l'information. Une inférence
indique aussi son niveau de confiance lorsque le serveur le fournit. Les
indicateurs sont ajoutés aussi bien aux cartes de la liste qu'à toute vue de
rapport réutilisant le même composant Waar, sans duplication lors des mises à
jour AJAX.

L'ingest renvoie désormais un résultat par événement :

```json
{
  "event_id": "spy:661984",
  "status": "ingested"
}
```

Les statuts possibles sont `ingested`, `already_known` et `conflict`. Le client
ne considère que les deux premiers comme des ACK positifs.

## Panneau global WAI

Toutes les pages reçoivent une carte fixe et repliable à droite du layout Waar.
Elle réutilise les classes Bootstrap, Font Awesome 5 Pro et les variables de
couleur natives du jeu. Elle affiche :

- l'état de connexion et de synchronisation avec WAI ;
- le joueur et son alliance ;
- la fraîcheur séparée de l'identité, de l'alliance et de l'armée ;
- l'action corrective indiquée par le serveur lorsqu'une donnée manque ;
- le nombre d'espionnages et de combats du joueur, de son alliance et de toute la base WAI ;
- les versions du client et de l'API.

Le nouvel endpoint `waar-status` maintient une confirmation de fraîcheur
distincte des snapshots historiques. Une armée inchangée peut donc être
confirmée « à jour » sans créer un nouveau snapshot. Lorsqu'aucune lecture
récente de l'armée n'est disponible, un combat postérieur à sa dernière
confirmation la fait immédiatement passer à l'état `stale`.

La vue Chart.js détaillée n'est chargée qu'à la demande. Elle propose six
périodes : 24 h, 48 h et 7 jours agrégés heure par heure, puis 14, 28 et
56 jours agrégés jour par jour. Le navigateur transmet son fuseau IANA afin
que les regroupements correspondent aux heures et aux jours réellement vus
par le joueur. L'API renvoie les séries numériques et leur granularité ; le
userscript réalise seul le rendu interactif.

## Installation

1. Installer Tampermonkey ou Greasemonkey.
2. Créer un userscript et remplacer son contenu par `waar-nazz-collector.user.js`.
3. Remplacer localement `REPLACE_WITH_WAI_TOKEN` par la clé WAI distribuée par
   l'administrateur. Ne jamais committer le fichier ainsi configuré.
4. Recharger Waar avec le compte qui contribuera aux renseignements partagés.

Le premier cycle refait un rattrapage de l'historique accessible. Ensuite, le
script relève les changements toutes les deux minutes et enrichit aussi les
cartes ajoutées par la pagination AJAX.

## Sécurité et limites assumées

- Le dépôt ne contient aucun jeton réel. Le placeholder du userscript doit être
  remplacé uniquement dans le livrable local/de production.
- Chaque jeton distribué est une clé d'accès opaque dont les identités et
  alliances autorisées sont enregistrées exclusivement côté serveur.
- Aucun accès direct aux tables n'est accordé au navigateur.
- Les tables sont protégées par RLS sans politique publique.
- Les données sont cloisonnées par alliance détectée lors de la collecte.
- Pour un membre d'alliance, le serveur exige l'identifiant Waar natif et
  n'utilise jamais le nom comme clé de cloisonnement.
- Un changement d'alliance n'altère pas les anciennes observations.
- Le script ne lance aucune attaque ni aucun espionnage et n'écrit rien sur Waar.

## Tests

```bash
npm install
npm test
```

Le test userscript utilise `test/fixtures/Journal_synthetic.html`, fixture
minimale reproduisant la structure utile du DOM Waar sans donnée de joueur réel.
Les contrats réellement importés par les trois Edge Functions sont couverts par
des tests Node dédiés. La migration complète dispose en plus d'un test pgTAP et
les trois handlers sont exercés par des tests HTTP contre la pile Supabase locale,
y compris concurrence, rollback atomique, conflits et isolation inter-alliance.
Voir `supabase/README.md` pour la validation et le déploiement par environnement.

## Arborescence maintenue

- `waar-nazz-collector.user.js` : userscript RC0.12 assaini ;
- `supabase/functions/` : ingest, statut et simulation côté serveur ;
- `supabase/migrations/` : schéma WAI v2 reproductible, contraintes et RLS ;
- `supabase/tests/` et `supabase/test/` : tests pgTAP et contrats Edge Functions ;
- `test/` : test DOM de non-régression et sa fixture ;
- `DEBT.md` : inventaire et plan de remboursement priorisé.

`node_modules`, archives ZIP, captures de prévisualisation et fichiers `.env`
ne font pas partie des sources.
