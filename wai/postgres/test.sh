#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
wai_dir=$(dirname -- "$script_dir")
project_name="wai-postgres-test-$$"

cleanup() {
  docker compose -p "$project_name" -f "$wai_dir/compose.local.yaml" down --volumes --remove-orphans
}
trap cleanup EXIT INT TERM

docker compose -p "$project_name" -f "$wai_dir/compose.local.yaml" up -d --wait postgres
docker compose -p "$project_name" -f "$wai_dir/compose.local.yaml" run --rm migrate
docker compose -p "$project_name" -f "$wai_dir/compose.local.yaml" run --rm migrate
docker compose -p "$project_name" -f "$wai_dir/compose.local.yaml" exec -T postgres \
  psql -X -v ON_ERROR_STOP=1 -U wai_migrator -d wai \
  < "$script_dir/tests/schema.test.sql"
