#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose_file="$script_dir/compose.yaml"
test_dir=$(mktemp -d)
project="wai-stack-test-$$"
edge_network="$project-edge"
volume="$project-postgres"

cleanup() {
  exit_code=$?
  if [ "$exit_code" -ne 0 ]; then
    WAI_API_IMAGE="$project-api:ci" WAI_SIM_IMAGE="$project-sim:ci" WAI_SECRETS_DIR="$test_dir" WAI_EDGE_NETWORK="$edge_network" \
      WAI_POSTGRES_VOLUME="$volume" docker compose -p "$project" -f "$compose_file" logs --tail=150 || true
  fi
  WAI_API_IMAGE="$project-api:ci" WAI_SIM_IMAGE="$project-sim:ci" WAI_SECRETS_DIR="$test_dir" WAI_EDGE_NETWORK="$edge_network" \
    WAI_POSTGRES_VOLUME="$volume" docker compose -p "$project" -f "$compose_file" down --volumes --remove-orphans || true
  docker network rm "$edge_network" >/dev/null 2>&1 || true
  rm -rf "$test_dir"
  exit "$exit_code"
}
trap cleanup EXIT INT TERM

umask 077
printf '%s' 'wai_ci_postgres_only' > "$test_dir/postgres_password"
printf '%s' 'wai_ci_app_only' > "$test_dir/app_password"
printf '%s' 'postgresql://wai_api:wai_ci_app_only@postgres:5432/wai' > "$test_dir/database_url"
chmod 0644 "$test_dir/postgres_password" "$test_dir/app_password" "$test_dir/database_url"
docker network create "$edge_network" >/dev/null

export WAI_API_IMAGE="$project-api:ci"
export WAI_SIM_IMAGE="$project-sim:ci"
export WAI_SECRETS_DIR="$test_dir"
export WAI_EDGE_NETWORK="$edge_network"
export WAI_POSTGRES_VOLUME="$volume"

docker compose -p "$project" -f "$compose_file" config --quiet
docker compose -p "$project" -f "$compose_file" build api sim
docker compose -p "$project" -f "$compose_file" up -d postgres
docker compose -p "$project" -f "$compose_file" run --rm migrate
docker compose -p "$project" -f "$compose_file" run --rm migrate

migration_dir="$test_dir/migration"
fixture_database="wai_supabase_fixture"
mkdir -m 0700 "$migration_dir"
docker compose -p "$project" -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec createdb -U wai_migrator "$1"' sh "$fixture_database"
docker compose -p "$project" -f "$compose_file" run --rm --no-deps \
  -e PGDATABASE="$fixture_database" \
  -v "$script_dir/migration:/workspace/migration:ro" \
  --entrypoint sh migrate -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -f /workspace/migration/test-source.sql'
docker compose -p "$project" -f "$compose_file" run --rm --no-deps \
  -e PGDATABASE="$fixture_database" \
  -v "$migration_dir:/migration:rw" \
  -v "$script_dir/migration:/workspace/migration:ro" \
  --entrypoint sh migrate -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -f /workspace/migration/export-supabase.sql'
docker compose -p "$project" -f "$compose_file" run --rm --no-deps \
  -e PGDATABASE=wai \
  -v "$migration_dir:/migration:ro" \
  -v "$script_dir/migration:/workspace/migration:ro" \
  --entrypoint sh migrate -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -f /workspace/migration/import-postgres.sql'

raw_count=$(docker compose -p "$project" -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -XAt -U wai_migrator -d wai -c "select count(*) from public.raw_events_v2"')
[ "$raw_count" = 4 ]
army_defaults=$(docker compose -p "$project" -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -XAt -U wai_migrator -d wai -c "select boosted, coalesce(barracks_level::text, '\''null'\''), barracks_multiplier from public.army_snapshots_v2"')
[ "$army_defaults" = "f|null|1.0000" ]
conflict_sequence=$(docker compose -p "$project" -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -XAt -U wai_migrator -d wai -c "select last_value, is_called from public.observation_conflicts_v2_id_seq"')
[ "$conflict_sequence" = "7|t" ]

docker compose -p "$project" -f "$compose_file" up -d --no-deps --wait api sim

for service in postgres api sim; do
  container=$(docker compose -p "$project" -f "$compose_file" ps -q "$service")
  bindings=$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$container")
  [ "$bindings" = null ] || [ "$bindings" = '{}' ] || {
    echo "$service unexpectedly publishes ports: $bindings" >&2
    exit 1
  }
done
docker compose -p "$project" -f "$compose_file" exec -T api node -e \
  "fetch('http://127.0.0.1:3000/ready').then(r=>{if(!r.ok)process.exit(1);return r.json()}).then(console.log)"
docker compose -p "$project" -f "$compose_file" exec -T sim wget -q -O - http://127.0.0.1:8080/ | \
  grep -q '<title>Waar Combat Lab</title>'
