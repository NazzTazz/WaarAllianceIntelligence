# Administration injectée WAI — tranche 2

La migration `0006_administration.sql` place dans PostgreSQL les rôles, les
blocages, les messages et l’historique. Le serveur recalcule l’identité du
Bearer à chaque appel. Un token partagé, inconnu ou révoqué ne donne aucun droit.
Les anciennes variables d’habilitation et d’exclusion sont refusées au démarrage.

## Amorçage et reprise des exclusions

Après migration et avant de démarrer l’API T2, choisir une installation active
et individuelle du premier mainteneur. Reprendre dans la même commande les listes
explicites de joueurs et d’alliances de l’ancienne configuration :

```bash
cd /opt/wai/current
sudo env COMPOSE_PROJECT=wai-candidate bash ops/wai/bootstrap-admin.sh \
  900001 '900010,900011' '900100,900101'
```

Les identifiants sont des exemples. Les deux listes sont facultatives et utilisent
des virgules sans espaces. La fonction SQL exige que le mainteneur possède déjà
une installation active, prend le verrou global d’administration, applique les
exclusions dans la même transaction et inscrit une entrée d’audit. Le script
n’accède à aucun Bearer et affiche seulement l’UUID de l’opération. Une seconde
exécution explicite produit une nouvelle opération auditée ; elle ne débloque
aucune exclusion existante.

Vérifier ensuite en lecture seule avant de supprimer les trois anciennes lignes
de `/opt/wai/activation.env` :

```sql
select player_id, role from wai_internal.admin_roles order by player_id;
select player_id, blocked from wai_internal.admin_player_access where blocked order by player_id;
select alliance_id, blocked from wai_internal.admin_alliance_access where blocked order by alliance_id;
select request_id, actor_player_id, action, created_at from wai_internal.admin_audit order by id desc limit 20;
```

## Contrat et exploitation

Le module est découvert, téléchargé et importé seulement pour un joueur portant
un rôle PostgreSQL. Il utilise exclusivement les routes bornées
`/v1/modules/wai-admin/api/state`, `/v1/modules/wai-admin/api/analytics` et
`/v1/modules/wai-admin/api/mutate`. Chaque
mutation fournit un `request_id`, contrôle la version lue et écrit la mutation,
son résultat idempotent et l’audit dans une transaction. Le dernier mainteneur
utilisable ne peut être rétrogradé ni bloqué.

La matrice, les limites de recherche et les erreurs publiques sont définies dans
[`../../wai/ADMIN-API-CONTRACT.md`](../../wai/ADMIN-API-CONTRACT.md). Pour revenir
temporairement à l’API précédente, conserver les nouvelles tables et geler les
mutations administratives pendant le rollback. Une ancienne API ne lit pas cette
politique ; ne réactiver la collecte qu’après réconciliation explicite.

## Tableau de bord et historique client

La migration `0007_client_activity.sql` ajoute deux tables : des agrégats
quotidiens permanents par joueur, action et version déclarée du client ; et des
adresses IP quotidiennes conservées pendant 30 jours UTC. L’API purge la table IP
toutes les heures. Les lectures admin ignorent aussi les jours expirés. La
sauvegarde chiffrée exclut les données de la table IP. Les IP
et versions ne sont enregistrées qu’après une requête de statut ou d’ingestion
authentifiée et acceptée. Une réponse rejetée ne devient pas une activité joueur.

Les graphes de rapports utilisent l’heure de réception serveur de chaque
événement accepté. Ils incluent donc les rapports déjà stockés, même avant cette
version, et montrent les imports historiques au jour où WAI les a reçus.
L’historique d’utilisation et des versions commence seulement après déploiement.
Une version envoyée par le client reste une déclaration, pas une attestation.

La migration `0008_api_traffic.sql` ajoute les compteurs quotidiens globaux des
requêtes métier. Les erreurs comprennent les authentifications refusées, sans
enregistrer leur chemin ni leur identité. Les trois cartes du tableau de bord
montrent les hits API, les événements acceptés et les réponses de simulation
ou de Stats détaillées. Seules les ingestions sont reconstituables avant le
déploiement de cette collecte.

La migration `0009_api_recent_error.sql` mémorise uniquement l’heure de la
dernière erreur API. Le total « Hits API » devient rouge lorsqu’une erreur
4xx/5xx date de moins de dix minutes ; la vue admin se rafraîchit toutes les
30 secondes lorsqu’elle est ouverte et sans interaction en cours.

La migration `0010_api_traffic_minute.sql` ajoute les comptes API par minute,
gardés 48 heures. Les mini-graphes montrent les 60 dernières minutes, zéros
compris. Leur chiffre résume cette même heure ; les vues détaillées conservent
des comptes par jour sur 7, 30 ou 90 jours.

**Prérequis IP :** la production actuelle laisse
`WAI_ACTIVATION_TRUST_PROXY_IPS` vide. Dans cet état, l’API ne stocke aucune IP
pour éviter de présenter l’adresse de Caddy comme celle d’un joueur. Pour activer
la collecte, configurer dans `/opt/wai/activation.env` l’adresse exacte du
conteneur Caddy sur `wai-edge`, après avoir vérifié que Caddy ne relaie pas un
`X-Forwarded-For` fourni par le navigateur. Redéployer l’API avec cette politique
et revérifier l’adresse de Caddy après une recréation du conteneur. La même liste
de confiance sert déjà à la limitation par IP de l’activation ; voir
[`ACTIVATION.md`](ACTIVATION.md).
