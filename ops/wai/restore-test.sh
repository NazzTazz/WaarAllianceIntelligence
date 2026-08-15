#!/bin/sh
set -eu

: "${WAI_RESTORE_FILE:?Set WAI_RESTORE_FILE to an encrypted .dump.enc backup}"
: "${WAI_RESTORE_DATABASE:?Set WAI_RESTORE_DATABASE to a new validation database name}"
case "$WAI_RESTORE_DATABASE" in
  wai|*[!a-zA-Z0-9_]*) echo "Use a new simple database name, never wai" >&2; exit 1 ;;
esac

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/runtime-env.sh"
wai_load_runtime_env "$script_dir"

compose_file="$script_dir/compose.yaml"
passphrase_file=${WAI_BACKUP_PASSPHRASE_FILE:-/opt/wai/secrets/backup_passphrase}
[ -r "$WAI_RESTORE_FILE" ] || { echo "Unreadable backup: $WAI_RESTORE_FILE" >&2; exit 1; }
[ -r "$passphrase_file" ] || { echo "Unreadable passphrase: $passphrase_file" >&2; exit 1; }

exists=$(docker compose -f "$compose_file" exec -T -e WAI_RESTORE_DATABASE="$WAI_RESTORE_DATABASE" postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); psql -XAt -U wai_migrator -d postgres -v db="$WAI_RESTORE_DATABASE" -c "select 1 from pg_database where datname = :'"'"'db'"'"'"' \
  2>/dev/null || true)
[ -z "$exists" ] || { echo "Restore target already exists: $WAI_RESTORE_DATABASE" >&2; exit 1; }

docker compose -f "$compose_file" exec -T -e WAI_RESTORE_DATABASE="$WAI_RESTORE_DATABASE" postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); createdb -U wai_migrator "$WAI_RESTORE_DATABASE"'
if ! openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$passphrase_file" -in "$WAI_RESTORE_FILE" \
  | docker compose -f "$compose_file" exec -T -e WAI_RESTORE_DATABASE="$WAI_RESTORE_DATABASE" postgres sh -c \
    'export PGPASSWORD=$(cat /run/secrets/postgres_password); pg_restore --exit-on-error --no-owner --no-privileges -U wai_migrator -d "$WAI_RESTORE_DATABASE"'; then
  docker compose -f "$compose_file" exec -T -e WAI_RESTORE_DATABASE="$WAI_RESTORE_DATABASE" postgres sh -c \
    'export PGPASSWORD=$(cat /run/secrets/postgres_password); dropdb --if-exists -U wai_migrator "$WAI_RESTORE_DATABASE"'
  exit 1
fi
docker compose -f "$compose_file" exec -T -e WAI_RESTORE_DATABASE="$WAI_RESTORE_DATABASE" postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); psql -X -U wai_migrator -d "$WAI_RESTORE_DATABASE" -c "select count(*) as raw_events from public.raw_events_v2"'
