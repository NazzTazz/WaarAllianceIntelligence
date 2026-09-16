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
`/v1/modules/wai-admin/api/state` et `/v1/modules/wai-admin/api/mutate`. Chaque
mutation fournit un `request_id`, contrôle la version lue et écrit la mutation,
son résultat idempotent et l’audit dans une transaction. Le dernier mainteneur
utilisable ne peut être rétrogradé ni bloqué.

La matrice, les limites de recherche et les erreurs publiques sont définies dans
[`../../wai/ADMIN-API-CONTRACT.md`](../../wai/ADMIN-API-CONTRACT.md). Pour revenir
temporairement à l’API précédente, conserver les nouvelles tables et geler les
mutations administratives pendant le rollback. Une ancienne API ne lit pas cette
politique ; ne réactiver la collecte qu’après réconciliation explicite.
