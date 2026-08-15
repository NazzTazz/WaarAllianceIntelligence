#!/bin/sh
set -eu

: "${WAI_API_IMAGE:?Set WAI_API_IMAGE to a versioned image such as wai-api:<commit>}"
: "${WAI_SIM_IMAGE:?Set WAI_SIM_IMAGE to a versioned image such as wai-sim:<commit>}"

validate_image() {
  image=$1
  case "$image" in
    *:latest|*:dev|*:main) echo "Refusing mutable image tag: $image" >&2; exit 1 ;;
    *:*) ;;
    *) echo "Image must include an explicit tag: $image" >&2; exit 1 ;;
  esac
}
validate_image "$WAI_API_IMAGE"
validate_image "$WAI_SIM_IMAGE"

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose_file="$script_dir/compose.yaml"

previous_image() {
  previous_container=$(docker compose -f "$compose_file" ps -q "$1" 2>/dev/null || true)
  [ -n "$previous_container" ] || return 0
  docker inspect --format '{{.Config.Image}}' "$previous_container"
}
previous_api_image=$(previous_image api)
previous_sim_image=$(previous_image sim)

docker compose -f "$compose_file" config --quiet
docker compose -f "$compose_file" build --pull api sim
docker compose -f "$compose_file" up -d postgres
docker compose -f "$compose_file" run --rm migrate
docker compose -f "$compose_file" up -d --no-deps --no-build api sim

wait_healthy() {
  service=$1
  container=$(docker compose -f "$compose_file" ps -q "$service")
  attempt=0
  while [ "$attempt" -lt 60 ]; do
    health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container")
    [ "$health" = healthy ] && return 0
    [ "$health" = unhealthy ] && return 1
    attempt=$((attempt + 1))
    sleep 2
  done
  return 1
}

if wait_healthy api && wait_healthy sim; then
  exit 0
fi

echo "Candidate release failed its readiness checks." >&2
docker compose -f "$compose_file" logs --tail=100 api sim >&2 || true

rollback_api_image=${previous_api_image:-$WAI_API_IMAGE}
rollback_sim_image=${previous_sim_image:-$WAI_SIM_IMAGE}
if [ -n "$previous_api_image" ]; then
  echo "Restoring previous API image: $previous_api_image" >&2
  WAI_API_IMAGE="$rollback_api_image" WAI_SIM_IMAGE="$rollback_sim_image" \
    docker compose -f "$compose_file" up -d --no-deps --no-build api
fi
if [ -n "$previous_sim_image" ]; then
  echo "Restoring previous simulator image: $previous_sim_image" >&2
  WAI_API_IMAGE="$rollback_api_image" WAI_SIM_IMAGE="$rollback_sim_image" \
    docker compose -f "$compose_file" up -d --no-deps --no-build sim
else
  docker compose -f "$compose_file" rm -sf sim >/dev/null 2>&1 || true
fi
exit 1
