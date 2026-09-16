#!/usr/bin/env bash
# One-shot PostgreSQL bootstrap. It never reads or prints bearer credentials.
set +x
set -Eeuo pipefail

fail() { echo "$*" >&2; exit 1; }
[[ $# -ge 1 && $# -le 3 ]] || fail 'Usage: bootstrap-admin.sh PLAYER_ID [EXCLUDED_PLAYER_IDS] [DENIED_ALLIANCE_IDS]'
valid_id() {
  [[ $1 =~ ^[1-9][0-9]*$ && ${#1} -le 16 ]] || return 1
  [[ ${#1} -lt 16 || $1 < 9007199254740992 ]]
}
valid_list() {
  [[ -z $1 ]] && return 0
  local value
  IFS=',' read -ra values <<< "$1"
  for value in "${values[@]}"; do valid_id "$value" || return 1; done
}
valid_id "$1" || fail 'PLAYER_ID must be a positive safe integer (max 9007199254740991)'
excluded_players=${2:-}
denied_alliances=${3:-}
valid_list "$excluded_players" || fail 'EXCLUDED_PLAYER_IDS must be empty or canonical IDs separated by commas'
valid_list "$denied_alliances" || fail 'DENIED_ALLIANCE_IDS must be empty or canonical IDs separated by commas'
player_id=$1
request_id=$(cat /proc/sys/kernel/random/uuid)
[[ $request_id =~ ^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ ]] || fail 'UUID generation failed'
project=${COMPOSE_PROJECT:-wai-candidate}
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail 'Invalid COMPOSE_PROJECT'
containers=$(docker ps --filter "label=com.docker.compose.project=$project" \
  --filter 'label=com.docker.compose.service=postgres' --format '{{.ID}}')
[[ -n $containers && $containers != *$'\n'* ]] || fail 'Expected exactly one running postgres container'
docker exec -i "$containers" sh -c \
  'if [ -r /run/secrets/postgres_password ]; then export PGPASSWORD=$(cat /run/secrets/postgres_password); fi; exec psql -X -q -v ON_ERROR_STOP=1 -U wai_migrator -d wai "$@"' \
  sh -v "player_id=$player_id" -v "request_id=$request_id" -v "excluded_players=$excluded_players" -v "denied_alliances=$denied_alliances" <<'SQL'
begin;
select wai_internal.admin_bootstrap(
  :'player_id'::bigint,
  :'request_id'::uuid,
  case when :'excluded_players'='' then '{}'::bigint[] else string_to_array(:'excluded_players',',')::bigint[] end,
  case when :'denied_alliances'='' then '{}'::bigint[] else string_to_array(:'denied_alliances',',')::bigint[] end
);
commit;
SQL
printf 'Administration WAI initialisée pour le joueur %s. Requête d’audit : %s\n' "$player_id" "$request_id"
