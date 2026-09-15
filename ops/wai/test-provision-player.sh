#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
script="$script_dir/provision-player.sh"
docker() {
  if [[ $1 == ps ]]; then
    [[ "$*" == *'label=com.docker.compose.project=wai-operator-test'* ]] || return 90
    [[ "$*" == *'label=com.docker.compose.service=postgres'* ]] || return 91
    printf '%s' "${TEST_CONTAINERS:-}"
  elif [[ $1 == exec ]]; then
    [[ ${TEST_SQL_FAIL:-0} == 0 ]] || return 92
    sql=$(cat)
    [[ $sql == *'begin;'* && $sql == *'commit;'* ]] || return 93
    [[ $sql == *"values (:'token_hash');"* && $sql == *"values (:'token_hash', :'player_id'::bigint, :'scope');"* ]] || return 94
    [[ $sql != *'on conflict'* ]] || return 95
  else return 96
  fi
}
export -f docker
export COMPOSE_PROJECT=wai-operator-test
export TEST_CONTAINERS=isolated-postgres
reject() {
  if output=$(bash "$script" "$@" 2>&1); then echo 'Expected refusal' >&2; exit 1; fi
  [[ ! $output =~ (^|$'\n')[0-9a-f]{64}($|$'\n') ]] || { echo 'Token leaked on failure' >&2; exit 1; }
}
reject
reject 0
reject -1
reject 01
reject '1;select 1'
reject 9007199254740992
reject 99999999999999999999999
reject 1 0
reject 1 2 3
TEST_CONTAINERS='' reject 1
TEST_CONTAINERS=$'one\ntwo' reject 1
TEST_SQL_FAIL=1 reject 1
output=$(bash "$script" 900001 900002)
[[ $output == *'joueur 900001, scope id:900002'* ]]
tokens=0
while IFS= read -r line; do [[ ! $line =~ ^[0-9a-f]{64}$ ]] || tokens=$((tokens + 1)); done <<< "$output"
[[ $tokens == 1 ]]
output=$(bash "$script" 9007199254740991)
[[ $output == *'scope solo:9007199254740991'* ]]
echo 'Operator argument, container, SQL and delivery checks passed'
