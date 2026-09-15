#!/usr/bin/env bash
# Never trace credentials, including when invoked with bash -x.
set +x
set -Eeuo pipefail

fail() { echo "$*" >&2; exit 1; }
[[ $# -ge 1 && $# -le 2 ]] || fail 'Usage: provision-player.sh PLAYER_ID [ALLIANCE_ID]'
valid_id() {
  [[ $1 =~ ^[1-9][0-9]*$ && ${#1} -le 16 ]] || return 1
  [[ ${#1} -lt 16 || $1 < 9007199254740992 ]]
}
valid_id "$1" || fail 'PLAYER_ID must be a positive safe integer (max 9007199254740991)'
player_id=$1
scope="solo:$player_id"
if [[ $# -eq 2 ]]; then
  valid_id "$2" || fail 'ALLIANCE_ID must be a positive safe integer (max 9007199254740991)'
  scope="id:$2"
fi
project=${COMPOSE_PROJECT:-wai-candidate}
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail 'Invalid COMPOSE_PROJECT'
containers=$(docker ps --filter "label=com.docker.compose.project=$project" \
  --filter 'label=com.docker.compose.service=postgres' --format '{{.ID}}')
[[ -n $containers && $containers != *$'\n'* ]] || fail 'Expected exactly one running postgres container'
token=$(openssl rand -hex 32)
[[ $token =~ ^[0-9a-f]{64}$ ]] || fail 'Credential generation failed'
token_hash=$(printf '%s' "$token" | openssl dgst -sha256 -r)
token_hash=${token_hash%% *}
[[ $token_hash =~ ^[0-9a-f]{64}$ ]] || fail 'Credential hashing failed'
# Only the hash enters psql; all substitutions are quoted psql literals.
docker exec -i "$containers" sh -c \
  'if [ -r /run/secrets/postgres_password ]; then export PGPASSWORD=$(cat /run/secrets/postgres_password); fi; exec psql -X -q -v ON_ERROR_STOP=1 -U wai_migrator -d wai "$@"' \
  sh -v "token_hash=$token_hash" -v "player_id=$player_id" -v "scope=$scope" <<'SQL'
begin;
select pg_advisory_xact_lock(:'player_id'::bigint);
insert into public.ingestion_credentials (token_hash) values (:'token_hash');
insert into public.ingestion_credential_scopes (token_hash, source_player_id, alliance_key)
values (:'token_hash', :'player_id'::bigint, :'scope');
commit;
SQL
printf 'Accès WAI validé : joueur %s, scope %s\nEmpreinte installation : %s\nÀ transmettre au joueur :\n%s\nDans le menu du gestionnaire de userscripts : Configurer l’accès WAI. Collez ce token puis confirmez le rechargement.\n' "$player_id" "$scope" "$token_hash" "$token"
unset token
