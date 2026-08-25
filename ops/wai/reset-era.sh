#!/usr/bin/env bash
set -Eeuo pipefail

required_confirmation=RESET_WAI_ERA
if [ "${WAI_RESET_ERA_CONFIRM:-}" != "$required_confirmation" ]; then
  echo "Refusing destructive era reset." >&2
  echo "Run with WAI_RESET_ERA_CONFIRM=$required_confirmation" >&2
  exit 1
fi

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/runtime-env.sh"
wai_load_runtime_env "$script_dir"

compose_file="$script_dir/compose.yaml"
api_was_running=0
reset_complete=0
backup_file=

finish() {
  exit_code=$?
  trap - EXIT

  if [ "$api_was_running" -eq 1 ]; then
    if ! docker compose -f "$compose_file" up -d --no-deps --wait api; then
      echo "Era reset finished, but the WAI API could not be restarted." >&2
      [ "$exit_code" -ne 0 ] || exit_code=1
    fi
  fi

  if [ "$exit_code" -eq 0 ] && [ "$reset_complete" -eq 1 ]; then
    echo "WAI era reset complete. Backup: $backup_file"
  fi

  exit "$exit_code"
}

trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [ -n "$(docker compose -f "$compose_file" ps --status running -q api)" ]; then
  api_was_running=1
  docker compose -f "$compose_file" stop api
fi

# Preserve the complete pre-reset state before deleting any production row.
backup_file=$("$script_dir/backup.sh")

docker compose -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -U wai_migrator -d wai' <<'SQL'
begin;

truncate table
  public.observation_conflicts_v2,
  public.combat_reports_v2,
  public.spy_reports_v2,
  public.army_snapshots_v2,
  public.mine_snapshots_v2,
  public.raw_events_v2,
  public.player_knowledge_v2,
  public.ingestion_credential_scopes,
  public.ingestion_credentials
restart identity;

commit;
SQL

reset_complete=1
