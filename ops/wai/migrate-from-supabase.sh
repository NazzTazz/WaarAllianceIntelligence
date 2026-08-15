#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: migrate-from-supabase.sh dry-run|cutover

Required connection settings (use the Supabase Session pooler):
  WAI_SUPABASE_HOST
  WAI_SUPABASE_USER

Optional settings:
  WAI_SUPABASE_PORT=5432
  WAI_SUPABASE_DATABASE=postgres
  WAI_SUPABASE_PASSWORD_FILE=/path/to/0600/file
  WAI_KEEP_DRY_RUN_DATABASE=1

Cutover additionally requires:
  WAI_CUTOVER_CONFIRMED=api.waar-tools.fr
EOF
  exit 2
}

fail() {
  echo "$*" >&2
  exit 1
}

mode=${1:-}
case "$mode" in
  dry-run|cutover) ;;
  *) usage ;;
esac

: "${WAI_SUPABASE_HOST:?Set WAI_SUPABASE_HOST to the Session pooler host}"
: "${WAI_SUPABASE_USER:?Set WAI_SUPABASE_USER to the Session pooler user}"
WAI_SUPABASE_PORT=${WAI_SUPABASE_PORT:-5432}
WAI_SUPABASE_DATABASE=${WAI_SUPABASE_DATABASE:-postgres}
WAI_POSTGRES_CLIENT_IMAGE=${WAI_POSTGRES_CLIENT_IMAGE:-postgres:17.11-bookworm}

case "$WAI_SUPABASE_PORT" in
  ''|*[!0-9]*) fail "WAI_SUPABASE_PORT must be numeric" ;;
esac
if [ "$mode" = cutover ] && [ "${WAI_CUTOVER_CONFIRMED:-}" != api.waar-tools.fr ]; then
  fail "Cutover refused: set WAI_CUTOVER_CONFIRMED=api.waar-tools.fr"
fi

command -v docker >/dev/null 2>&1 || fail "docker is required"

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/runtime-env.sh"
wai_load_runtime_env "$script_dir"
compose_file="$script_dir/compose.yaml"
migration_sql_dir="$script_dir/migration"
[ -r "$migration_sql_dir/export-supabase.sql" ] || fail "Missing export-supabase.sql"
[ -r "$migration_sql_dir/import-postgres.sql" ] || fail "Missing import-postgres.sql"

migration_dir=$(mktemp -d /tmp/wai-supabase-migration.XXXXXX)
chmod 0700 "$migration_dir"
target_database=wai
dry_run_database_created=0
tty_echo_disabled=0

target_admin() {
  docker compose -f "$compose_file" exec -T -e WAI_TARGET_DATABASE="$target_database" postgres sh -c \
    'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec "$@"' sh "$@"
}

target_row_count() {
  target_admin psql -XAt -v ON_ERROR_STOP=1 -U wai_migrator -d "$target_database" -c \
    "select
       (select count(*) from public.ingestion_credentials) +
       (select count(*) from public.ingestion_credential_scopes) +
       (select count(*) from public.raw_events_v2) +
       (select count(*) from public.combat_reports_v2) +
       (select count(*) from public.spy_reports_v2) +
       (select count(*) from public.army_snapshots_v2) +
       (select count(*) from public.mine_snapshots_v2) +
       (select count(*) from public.observation_conflicts_v2) +
       (select count(*) from public.player_knowledge_v2)"
}

drop_dry_run_database() {
  [ "$dry_run_database_created" = 1 ] || return 0
  if [ "${WAI_KEEP_DRY_RUN_DATABASE:-0}" = 1 ]; then
    echo "Dry-run database retained: $target_database"
    return 0
  fi
  target_admin dropdb --if-exists -U wai_migrator "$target_database" >/dev/null
  dry_run_database_created=0
}

cleanup() {
  status=$?
  trap - EXIT INT TERM
  if [ "$tty_echo_disabled" = 1 ]; then
    stty echo 2>/dev/null || true
    printf '\n' >&2
  fi
  drop_dry_run_database || true
  rm -rf -- "$migration_dir"
  exit "$status"
}
trap cleanup EXIT INT TERM

docker compose -f "$compose_file" exec -T postgres pg_isready -U wai_migrator -d wai >/dev/null

if [ "$mode" = dry-run ]; then
  target_database="wai_migration_$(date -u +%Y%m%d%H%M%S)_$$"
  target_admin createdb -U wai_migrator "$target_database"
  dry_run_database_created=1
  docker compose -f "$compose_file" run --rm --no-deps \
    -e PGDATABASE="$target_database" migrate
fi

target_rows=$(target_row_count)
[ "$target_rows" = 0 ] || fail "Target database $target_database is not empty ($target_rows rows); refusing import"

if [ -n "${WAI_SUPABASE_PASSWORD_FILE:-}" ]; then
  [ -r "$WAI_SUPABASE_PASSWORD_FILE" ] || fail "Unreadable WAI_SUPABASE_PASSWORD_FILE"
  install -m 0600 "$WAI_SUPABASE_PASSWORD_FILE" "$migration_dir/source_password"
else
  [ -t 0 ] || fail "Set WAI_SUPABASE_PASSWORD_FILE when no interactive terminal is available"
  printf 'Supabase database password: ' >&2
  stty -echo
  tty_echo_disabled=1
  IFS= read -r source_password
  stty echo
  tty_echo_disabled=0
  printf '\n' >&2
  [ -n "$source_password" ] || fail "The Supabase password is empty"
  printf '%s' "$source_password" > "$migration_dir/source_password"
  chmod 0600 "$migration_dir/source_password"
  unset source_password
fi

echo "Exporting the nine WAI tables from a single repeatable-read snapshot"
docker run --rm --network bridge --read-only --tmpfs /tmp:size=32m,mode=1777 \
  --user "$(id -u):$(id -g)" \
  -e PGHOST="$WAI_SUPABASE_HOST" \
  -e PGPORT="$WAI_SUPABASE_PORT" \
  -e PGDATABASE="$WAI_SUPABASE_DATABASE" \
  -e PGUSER="$WAI_SUPABASE_USER" \
  -e PGSSLMODE=require \
  -e PGCONNECT_TIMEOUT=15 \
  -e PSQL_HISTORY=/dev/null \
  -v "$migration_dir:/migration:rw" \
  -v "$migration_sql_dir:/workspace/migration:ro" \
  "$WAI_POSTGRES_CLIENT_IMAGE" sh -c \
  'export PGPASSWORD=$(cat /migration/source_password); exec psql -X -v ON_ERROR_STOP=1 -f /workspace/migration/export-supabase.sql'

rm -f "$migration_dir/source_password"
for name in \
  ingestion_credentials ingestion_credential_scopes raw_events_v2 \
  combat_reports_v2 spy_reports_v2 army_snapshots_v2 mine_snapshots_v2 \
  observation_conflicts_v2 player_knowledge_v2 source-manifest; do
  [ -f "$migration_dir/$name.csv" ] || fail "Missing export file: $name.csv"
  chmod 0600 "$migration_dir/$name.csv"
done

if [ "$mode" = cutover ]; then
  echo "Creating the encrypted pre-import backup"
  pre_import_backup=$($script_dir/backup.sh)
  echo "Pre-import backup: $pre_import_backup"

  target_rows=$(target_row_count)
  [ "$target_rows" = 0 ] || fail "Production target changed during export; refusing import"
fi

echo "Importing into $target_database and checking row counts plus content fingerprints"
docker compose -f "$compose_file" run --rm --no-deps \
  -e PGDATABASE="$target_database" \
  -v "$migration_dir:/migration:ro" \
  -v "$migration_sql_dir:/workspace/migration:ro" \
  --entrypoint sh migrate -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -f /workspace/migration/import-postgres.sql'

if [ "$mode" = dry-run ]; then
  echo "Dry-run migration completed with exact parity; production database was not modified"
else
  echo "Production import completed with exact parity"
  echo "Supabase remains untouched; do not disable it before the observation period ends"
fi
