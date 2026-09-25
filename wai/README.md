# Waar Alliance Intelligence

Le serveur actif est l’API Fastify/PostgreSQL autonome déployée sur le VPS.
Son schéma, son runner et sa pile locale sont documentés dans
[`postgres/README.md`](postgres/README.md) ; `supabase/` est conservé comme historique de migration.

WAI est un userscript Tampermonkey communautaire qui collecte les renseignements
visibles dans Waar, les mutualise dans le périmètre autorisé de l'alliance et
enrichit les rapports d'espionnage et de combat du Journal avec une action
contextuelle d'estimation de l'armée adverse.

Il n'automatise aucune attaque, aucun espionnage et aucune écriture dans Waar.

## Architecture maintenue

| Chemin | Rôle |
|---|---|
| `src/userscript.meta.js` | métadonnées Tampermonkey et dépendances verrouillées |
| `src/runtime/` | sources modulaires du collecteur, du client, de l'UI et de l'orchestration |
| `waar-wai-collector.user.js` | artefact assaini généré par `npm run build` |
| `shared/simulation.js` | inférence des compositions et moteur historique conservé pour le simulateur public |
| `postgres/` et `compose.local.yaml` | schéma PostgreSQL actif et reconstruction locale |
| `server/` | API active Node.js 24, TypeScript et Fastify |
| `supabase/` | implémentation historique conservée pour migration et compatibilité |
| `test/` | build reproductible, distribution et non-régression DOM |

Le userscript monolithique n'est plus une source d'édition. Toute évolution part de
`src/`, régénère l'artefact et vérifie leur égalité exacte. Voir
[`src/README.md`](src/README.md) et le workflow racine.

## Données collectées

Le script détecte le joueur connecté, son alliance, la météo actuelle, son armée,
son moral réel, son boost et le multiplicateur de Caserne. La formule vérifiée du
bonus de Caserne est `1,03 + niveau × 0,005`, ou `1` sans alliance.

Il collecte les combats, espionnages, états d'armée et états de mine avec un
contrat versionné. Exemple synthétique :

```json
{
  "schema_version": 2,
  "source_player": { "id": 900001, "name": "FixturePlayer" },
  "source_alliance": { "id": 900100, "name": "FixtureAlliance", "key": "id:900100" },
  "events": []
}
```

Chaque installation utilise un Bearer individuel. Le parcours normal peut
l'obtenir après une preuve d'identité par MP du compte technique, lorsque
l'activation est configurée ; le provisionnement manuel reste disponible.
Le serveur dérive `alliance_key`, ne stocke que le SHA-256 du credential et
autorise plusieurs navigateurs pour le même joueur, chacun avec son token.
L’API refuse toute lecture ou écriture hors du périmètre autorisé. Voir
[`ACTIVATION.md`](../ops/wai/ACTIVATION.md) et
[`MEMBERSHIP.md`](../ops/wai/MEMBERSHIP.md) pour les conditions de vérification.

L'identifiant Waar est l'identité technique. Le pseudo n'est qu'une métadonnée
d'affichage : il n'est envoyé que lorsqu'il est réellement observé, conservé par
l'API lorsqu'il disparaît du DOM et mis à jour uniquement si une valeur différente
est observée. Les libellés synthétiques de forme `Joueur <id>` ne sont jamais
persistés comme des pseudos. Une première observation sans pseudo reste valide :
les colonnes d'affichage acceptent `null` et l'ingestion continue avec l'ID.

## Rapports et inférence

L'unicité d'une observation est :

```text
(source_player_id, report_type, report_id)
```

Les copies d'un combat vues par les deux camps sont conservées, puis regroupées par
`report_id` au moment de l'inférence. Une divergence pour la même copie source est
mise en quarantaine au lieu d'écraser silencieusement la première observation.

L'API d'estimation utilise uniquement les observations accessibles dans le
périmètre du joueur. Elle ne lit pas son armée et ne renvoie ni score de combat,
ni verdict, ni pertes prévues. L'ancien endpoint `/v1/simulate` répond `410`.

Le camp adverse reste une cible : WAI n'invente ni Caserne, ni boost, ni moral
privé, ni composition militaire. Celle-ci est inférée uniquement depuis les
pertes des combats accessibles ; sans preuve exploitable, elle reste inconnue.

## Interface Waar enrichie

Les rapports et cibles reçoivent des éléments intégrés au style de Waar :

- prise en compte confirmée par l'ingest ;
- icône cible « Calculer l'armée » sur les rapports d'espionnage et de combat du Journal.

Cette action ouvre un bloc « Calcul d’armée » dans la barre latérale WAI sans
masquer le Journal. L'estimation est calculée seulement au clic ; le Journal n'envoie pas
de requête par rapport affiché. La vue affiche les quatre quantités inférées,
leurs bornes indicatives à 95 %, les dates d'observation de l'espionnage et des
combats dans une section repliée par défaut, puis un lien nu vers
`sim.waar-tools.fr`. Le joueur reporte les quantités à la main s'il souhaite
simuler un combat. Aucun lien WAI ne préremplit le simulateur. Voir
[`ARMY-ESTIMATE.md`](ARMY-ESTIMATE.md) pour le contrat et l'ordre de publication.

Le module distant d'estimation installe lui-même les icônes des rapports, le bloc
latéral et ses styles. Le userscript fournit seulement le chargement authentifié
et une surface générique aux modules contextuels.

Le panneau global affiche l'état de synchronisation, le joueur, l'alliance, la
fraîcheur des données, les volumes d'observations et les versions client/API. Les
mini graphiques restent dans le cœur. La vue détaillée est téléchargée à sa
première ouverture et propose des périodes de 24 h à 56 jours avec regroupement
dans le fuseau IANA du navigateur. Chart.js reste un `@require` chargé par
Tampermonkey au démarrage ; voir [les mesures et limites](DYNAMIC-STATS.md).

## Développement et vérification

Prérequis : Node.js 22.

```bash
npm ci
npm run build
npm run check
npm test
```

- `build` assemble les modules dans le userscript assaini ;
- `build:check` refuse toute édition manuelle ou artefact oublié ;
- `deps:verify` vérifie la version et l'intégrité SRI de Chart.js ;
- `check` regroupe ces gardes et les contrôles de syntaxe ;
- `test` couvre build, DOM synthétique, simulation, routage CI et contrats historiques ;
- `check:userscript` et `test:userscript` isolent le livrable navigateur ;
- `check:legacy` et `test:legacy` isolent la compatibilité Supabase.

La CI classe les chemins modifiés avant de lancer les suites. Un changement limité
au userscript ne démarre ni PostgreSQL, ni Fastify, ni la pile Docker. Le contrôle
final `selective CI gate` reste présent sur chaque PR et chaque push de `main`.

La pile Supabase complète nécessite Docker, Deno et la CLI Supabase. Voir
[`supabase/README.md`](supabase/README.md).

## Installation et distribution

Installer le userscript servi par `static.waar-tools.fr` dans Tampermonkey ou
Greasemonkey. Quand l'activation par MP est disponible, WAI lance la vérification
pour une installation sans accès. Le menu « Configurer l’accès WAI » permet
d'importer un token fourni par l'administrateur en secours. L'identité et
l'appartenance doivent être vérifiées avant l'octroi d'un droit.

La procédure reproductible figure dans [`DISTRIBUTION.md`](DISTRIBUTION.md).

## Sécurité

- aucun jeton réel, `.env` ou identifiant de service n'est conservé dans Git ;
- le navigateur n'accède jamais directement aux tables ;
- les privilèges du rôle SQL applicatif sont limités et l'autorisation des
  joueurs est contrôlée par l'API ;
- un changement d'alliance n'altère pas les anciennes observations ;
- les données réelles ne servent pas de fixtures ;
- l'injection du credential et les déploiements de production restent explicites
  et hors du simple workflow de merge.

Les règles de contribution, génération, migration et publication sont fixées par
[`../DEVELOPMENT-WORKFLOW.md`](../DEVELOPMENT-WORKFLOW.md).
