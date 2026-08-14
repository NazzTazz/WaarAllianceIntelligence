#!/bin/sh
set -eu

: "${DATABASE_URL:?DATABASE_URL must point to the PostgreSQL database to migrate}"

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
migrations_dir=${MIGRATIONS_DIR:-"$script_dir/migrations"}

if [ ! -d "$migrations_dir" ]; then
  echo "Migration directory not found: $migrations_dir" >&2
  exit 1
fi

set -- "$migrations_dir"/*.sql
if [ ! -e "$1" ]; then
  echo "No migrations found in $migrations_dir" >&2
  exit 1
fi

{
  printf '%s\n' '\set ON_ERROR_STOP on'
  echo 'create schema if not exists wai_internal;'
  echo 'revoke all on schema wai_internal from public;'
  echo 'create table if not exists wai_internal.schema_migrations ('
  echo '  version text primary key,'
  echo '  applied_at timestamptz not null default now()'
  echo ');'
  echo 'revoke all on table wai_internal.schema_migrations from public;'

  for migration in "$@"; do
    filename=$(basename -- "$migration")
    version=${filename%.sql}

    case "$filename" in
      [0-9][0-9][0-9][0-9]_[a-z0-9_]*.sql) ;;
      *)
        echo "Invalid migration filename: $filename" >&2
        exit 1
        ;;
    esac

    case "$migration" in
      *"'"*)
        echo "Migration path contains an unsupported quote: $migration" >&2
        exit 1
        ;;
    esac

    printf '%s\n' "\\echo 'Checking migration $version'"
    echo 'begin;'
    echo "set local lock_timeout = '10s';"
    echo "set local statement_timeout = '5min';"
    echo "select pg_advisory_xact_lock(hashtextextended('wai:migrations', 0));"
    printf '%s\n' "select exists (select 1 from wai_internal.schema_migrations where version = '$version') as already_applied \\gset"
    printf '%s\n' '\if :already_applied'
    printf '%s\n' "\\echo 'Already applied: $version'"
    printf '%s\n' '\else'
    printf '%s\n' "\\i '$migration'"
    printf '%s\n' "insert into wai_internal.schema_migrations (version) values ('$version');"
    printf '%s\n' '\endif'
    echo 'commit;'
  done
} | psql "$DATABASE_URL" -X
