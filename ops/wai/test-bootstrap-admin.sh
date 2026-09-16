#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
script="$script_dir/bootstrap-admin.sh"
docker() {
  if [[ $1 == ps ]]; then
    [[ "$*" == *'label=com.docker.compose.project=wai-admin-test'* ]] || return 90
    [[ "$*" == *'label=com.docker.compose.service=postgres'* ]] || return 91
    printf '%s' "${TEST_CONTAINERS:-}"
  elif [[ $1 == exec ]]; then
    [[ ${TEST_SQL_FAIL:-0} == 0 ]] || return 92
    sql=$(cat)
    [[ $sql == *'wai_internal.admin_bootstrap('* && $sql == *"string_to_array(:'excluded_players',',')"* ]] || return 93
    [[ $sql == *"string_to_array(:'denied_alliances',',')"* && $sql == *'commit;'* ]] || return 94
  else return 95
  fi
}
cat() {
  if [[ $# -gt 0 && $1 == /proc/sys/kernel/random/uuid ]]; then printf '%s\n' '12345678-1234-4123-8123-123456789abc'; else command cat "$@"; fi
}
export -f docker cat
export COMPOSE_PROJECT=wai-admin-test TEST_CONTAINERS=isolated-postgres
reject() { if bash "$script" "$@" >/dev/null 2>&1; then echo 'Expected refusal' >&2; exit 1; fi; }
reject
reject 0
reject 01
reject 9007199254740992
reject 900001 '1,,2'
reject 900001 '1;select 1'
reject 900001 '' '0'
TEST_CONTAINERS='' reject 900001
TEST_CONTAINERS=isolated-postgres TEST_SQL_FAIL=1 reject 900001
TEST_SQL_FAIL=0
output=$(bash "$script" 900001 '900002,900003' '900100,900101')
[[ $output == *'joueur 900001'* && $output == *'12345678-1234-4123-8123-123456789abc'* ]]
output=$(bash "$script" 9007199254740991)
[[ $output == *'joueur 9007199254740991'* ]]
echo 'Admin bootstrap argument, container and SQL checks passed'
