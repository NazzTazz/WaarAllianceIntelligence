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
    WAI_API_IMAGE="$project:ci" WAI_SECRETS_DIR="$test_dir" WAI_EDGE_NETWORK="$edge_network" \
      WAI_POSTGRES_VOLUME="$volume" docker compose -p "$project" -f "$compose_file" logs --tail=150 || true
  fi
  WAI_API_IMAGE="$project:ci" WAI_SECRETS_DIR="$test_dir" WAI_EDGE_NETWORK="$edge_network" \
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

export WAI_API_IMAGE="$project:ci"
export WAI_SECRETS_DIR="$test_dir"
export WAI_EDGE_NETWORK="$edge_network"
export WAI_POSTGRES_VOLUME="$volume"

docker compose -p "$project" -f "$compose_file" config --quiet
docker compose -p "$project" -f "$compose_file" build api
docker compose -p "$project" -f "$compose_file" up -d postgres
docker compose -p "$project" -f "$compose_file" run --rm migrate
docker compose -p "$project" -f "$compose_file" run --rm migrate
docker compose -p "$project" -f "$compose_file" up -d --no-deps --wait api

for service in postgres api; do
  container=$(docker compose -p "$project" -f "$compose_file" ps -q "$service")
  bindings=$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$container")
  [ "$bindings" = null ] || [ "$bindings" = '{}' ] || {
    echo "$service unexpectedly publishes ports: $bindings" >&2
    exit 1
  }
done
docker compose -p "$project" -f "$compose_file" exec -T api node -e \
  "fetch('http://127.0.0.1:3000/ready').then(r=>{if(!r.ok)process.exit(1);return r.json()}).then(console.log)"
