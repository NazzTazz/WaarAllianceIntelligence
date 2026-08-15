#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/runtime-env.sh"
sim_load_runtime_env "$script_dir"
compose_file="$script_dir/compose.yaml"

docker compose -f "$compose_file" ps
container=$(docker compose -f "$compose_file" ps -q sim)
[ -n "$container" ]
published=$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$container")
[ "$published" = null ] || [ "$published" = '{}' ] || {
  echo "SIM unexpectedly publishes ports: $published" >&2
  exit 1
}
docker compose -f "$compose_file" exec -T sim wget -q -O - http://127.0.0.1:8080/ |
  grep -q '<title>Waar Combat Lab</title>'
docker compose -f "$compose_file" logs --tail=100 sim
