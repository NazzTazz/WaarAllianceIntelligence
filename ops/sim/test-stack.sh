#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose_file="$script_dir/compose.yaml"
project="sim-stack-test-$$"
edge_network="$project-edge"

cleanup() {
  exit_code=$?
  if [ "$exit_code" -ne 0 ]; then
    SIM_IMAGE="$project:ci" SIM_EDGE_NETWORK="$edge_network" \
      docker compose -p "$project" -f "$compose_file" logs --tail=100 || true
  fi
  SIM_IMAGE="$project:ci" SIM_EDGE_NETWORK="$edge_network" \
    docker compose -p "$project" -f "$compose_file" down --remove-orphans || true
  docker network rm "$edge_network" >/dev/null 2>&1 || true
  exit "$exit_code"
}
trap cleanup EXIT INT TERM

docker network create "$edge_network" >/dev/null
export SIM_IMAGE="$project:ci"
export SIM_EDGE_NETWORK="$edge_network"

docker compose -p "$project" -f "$compose_file" config --quiet
docker compose -p "$project" -f "$compose_file" build sim
docker compose -p "$project" -f "$compose_file" up -d --no-deps --wait sim
container=$(docker compose -p "$project" -f "$compose_file" ps -q sim)
bindings=$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$container")
[ "$bindings" = null ] || [ "$bindings" = '{}' ] || {
  echo "SIM unexpectedly publishes ports: $bindings" >&2
  exit 1
}
docker compose -p "$project" -f "$compose_file" exec -T sim wget -q -O - http://127.0.0.1:8080/ |
  grep -q '<title>Waar Combat Lab</title>'
