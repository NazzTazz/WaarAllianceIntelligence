# Accès individuels WAI

Ce flux exige la vérification manuelle du compte et de l'alliance par Tristan.
Ce n'est pas une preuve automatique d'identité. `/v1/register` confirme seulement
des droits existants (200, `registered: false`) ; 401/403 ne créent ni ne restaurent
aucun droit. Le code fusionné ne prouve pas que la production a été déployée.

## Provisionner et remettre un accès

Depuis un checkout de la release approuvée sur le VPS, avec Bash, OpenSSL et Docker :

```bash
cd /opt/wai/current
sudo env COMPOSE_PROJECT=wai-candidate bash ops/wai/provision-player.sh 900001 900002
# Joueur sans alliance : omettre le deuxième identifiant.
sudo env COMPOSE_PROJECT=wai-candidate bash ops/wai/provision-player.sh 900001
```

Les IDs ci-dessus sont fictifs : remplacer par les identifiants vérifiés. Le script
trouve exactement un PostgreSQL en cours d'exécution par labels Compose, sans
avoir besoin de l'image API ou d'un joueur template. Il accepte les entiers
canoniques de 1 à 9007199254740991, la limite JavaScript de l'API. Les entrées
incorrectes échouent avant toute écriture. Chaque invocation génère 32 octets
aléatoires, ne stocke que SHA-256, puis crée le credential et son unique scope
dans une transaction. Une collision échoue ; aucun `ON CONFLICT` ne réactive un
ancien accès. Le verrou transactionnel par joueur coordonne les recettes ci-dessous.

Le token apparaît une seule fois, après commit, dans la sortie de remise.
Ne pas rediriger cette sortie vers des logs, lancer depuis une session enregistrée
ou l'insérer dans une URL. Le script désactive les traces shell. Transmettre
manuellement le token par le canal privé choisi avec le joueur ; aucun message
n'est envoyé par le script. Conserver son **hash**, et non son secret, dans le
registre opérateur privé des installations validées.

Le joueur installe `https://static.waar-tools.fr/wai/waar-wai-collector.user.js`,
se connecte à Waar, ouvre le menu Tampermonkey/Greasemonkey et choisit
« Configurer l’accès WAI ». Il colle le token et confirme la boîte d'information
de rechargement. WAI vérifie le candidat pour l'identité et l'alliance détectées
avant de le sauvegarder dans GM. Annulation ou refus préservent l'accès précédent.
Après succès, le rechargement vide les états et requêtes de l'ancienne session.
Sans accès, le panneau demande une activation auprès de l'administrateur.
Un deuxième navigateur reçoit un nouveau token ; on ne partage pas le premier.

## Session SQL opérateur

Depuis le même checkout, ouvrir psql ainsi (aucun secret WAI brut requis) :

```bash
export COMPOSE_PROJECT=wai-candidate
containers=$(sudo docker ps --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" \
  --filter label=com.docker.compose.service=postgres --format '{{.ID}}')
[[ -n $containers && $containers != *$'\n'* ]] || { echo 'PostgreSQL unique requis' >&2; exit 1; }
sudo docker exec -it "$containers" sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -U wai_migrator -d wai'
```

Dans cette session, utiliser `\set token_hash <HASH_VALIDÉ>` (64 hex minuscules),
`\set player_id <ID_VALIDÉ>` et, pour le changement d'alliance,
`\set new_scope id:<NOUVELLE_ALLIANCE_VALIDÉE>` ou `solo:<PLAYER_ID>`.
Les substitutions `:'variable'` sont des littéraux psql cités. Ne pas utiliser
ces substitutions dans `psql -c` ni interpoler de SQL avec des entrées brutes.
Sur erreur, faire `rollback;` avant de poursuivre. Examiner les compteurs UPDATE.

### Révoquer une installation

```sql
begin;
update public.ingestion_credentials set active = false where token_hash = :'token_hash';
update public.ingestion_credential_scopes set active = false where token_hash = :'token_hash';
commit;
```

Les autres installations restent actives. Ne pas supprimer les credentials : la
révocation conserve les rapports, les observations et les éléments d'incident.

### Révoquer un scope précis

Définir aussi `\set scope <SCOPE_VALIDÉ>`.

```sql
begin;
select pg_advisory_xact_lock(:'player_id'::bigint);
update public.ingestion_credential_scopes set active = false
where token_hash = :'token_hash' and source_player_id = :'player_id'::bigint
  and alliance_key = :'scope';
commit;
```

Cette recette ne touche pas à `ingestion_credentials.active`.

### Changement d'alliance validé

Cette transaction retire **tous les scopes actifs du joueur sur toutes ses
installations**, puis autorise uniquement l'installation validée dans la nouvelle
alliance. Les autres installations sont donc bloquées jusqu'à revue explicite.
L'audit préalable ci-dessous identifie celles à reconfigurer. La garde exige que
le hash soit actif et n'appartienne qu'à ce joueur ; un ancien token partagé doit
être remplacé par un nouveau token individuel.

```sql
begin;
select pg_advisory_xact_lock(:'player_id'::bigint);
select token_hash from public.ingestion_credentials
where token_hash = :'token_hash' for update;
create temporary table credential_change_guard (valid boolean check (valid)) on commit drop;
insert into credential_change_guard values (
  exists (select 1 from public.ingestion_credentials c
    where c.token_hash = :'token_hash' and c.active)
  and exists (select 1 from public.ingestion_credential_scopes s
    where s.token_hash = :'token_hash' and s.source_player_id = :'player_id'::bigint)
  and not exists (select 1 from public.ingestion_credential_scopes s
    where s.token_hash = :'token_hash' and s.source_player_id <> :'player_id'::bigint)
  and :'player_id'::numeric between 1 and 9007199254740991
  and (case when :'new_scope' ~ '^id:[1-9][0-9]{0,15}$'
       then substring(:'new_scope' from 4)::numeric <= 9007199254740991
       else :'new_scope' = 'solo:' || :'player_id' end)
);
update public.ingestion_credential_scopes set active = false
where source_player_id = :'player_id'::bigint and active;
insert into public.ingestion_credential_scopes (token_hash, source_player_id, alliance_key)
values (:'token_hash', :'player_id'::bigint, :'new_scope')
on conflict (token_hash, source_player_id, alliance_key) do update set active = true;
commit;
```

La réactivation éventuelle du scope cible est ici une décision opérateur explicite.
Un credential révoqué échoue à la garde et n'est jamais réactivé. Les rapports
conservent leur alliance d'origine et leur propriété personnelle selon le contrat
existant ; ils ne sont pas déplacés dans la nouvelle alliance.

## Audit historique en lecture seule

```sql
begin read only;
select c.token_hash, c.created_at, c.last_used_at,
       s.source_player_id, s.alliance_key, s.active as scope_active
from public.ingestion_credentials c
left join public.ingestion_credential_scopes s using (token_hash)
where c.active order by c.token_hash, s.source_player_id, s.alliance_key;

select c.token_hash, count(distinct s.source_player_id) as players,
       count(*) as active_scopes
from public.ingestion_credentials c
join public.ingestion_credential_scopes s using (token_hash)
where c.active and s.active group by c.token_hash
having count(distinct s.source_player_id) > 1 or count(*) > 1;

-- Installations du joueur dont les droits doivent être revus.
select c.token_hash, c.active as credential_active, s.alliance_key, s.active as scope_active
from public.ingestion_credentials c
join public.ingestion_credential_scopes s using (token_hash)
where s.source_player_id = :'player_id'::bigint order by c.token_hash, s.alliance_key;
commit;
```

Un token multi-joueurs ou multi-scopes n'est pas à lui seul une preuve de fraude :
l'ancien `addplayer` étendait les droits d'un token template. Ne plus utiliser ce
script et ne jamais remettre le secret du template à d'autres joueurs.

Établir une allowlist privée validée manuellement : hash, joueur, installation,
alliance, date de vérification et décision de conservation/remplacement. Les
droits historiques obtenus automatiquement ne sont pas validés par défaut et les
tokens ont pu être partagés. Provisionner de nouveaux tokens individuels pour
chaque installation, **y compris le template**, vérifier leur fonctionnement,
puis révoquer explicitement les anciens hashes et scopes non retenus. Aucun audit
ni script livré ne nettoie ou ne révoque globalement la production.
