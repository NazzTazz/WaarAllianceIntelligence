#!/bin/sh
set -eu

: "${SIM_IMAGE:?Set SIM_IMAGE to a versioned image such as waar-sim:<commit>}"
case "$SIM_IMAGE" in
  *:latest|*:dev|*:main) echo "Refusing mutable image tag: $SIM_IMAGE" >&2; exit 1 ;;
  *:*) ;;
  *) echo "SIM_IMAGE must include an explicit tag" >&2; exit 1 ;;
esac

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose_file="$script_dir/compose.yaml"
previous_container=$(docker compose -f "$compose_file" ps -q sim 2>/dev/null || true)
previous_image=""
if [ -n "$previous_container" ]; then
  previous_image=$(docker inspect --format '{{.Config.Image}}' "$previous_container")
fi

docker compose -f "$compose_file" config --quiet
docker compose -f "$compose_file" build --pull sim
docker compose -f "$compose_file" up -d --no-deps --no-build sim

container=$(docker compose -f "$compose_file" ps -q sim)
attempt=0
while [ "$attempt" -lt 60 ]; do
  health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container")
  if [ "$health" = healthy ] && docker exec "$container" wget -q -O - http://127.0.0.1:8080/ |
    grep -q '<title>Waar Combat Lab</title>'; then
    legacy_containers=$(docker ps -aq \
      --filter label=com.docker.compose.project=wai-candidate \
      --filter label=com.docker.compose.service=sim)
    for legacy_container in $legacy_containers; do
      [ "$legacy_container" = "$container" ] || docker rm -f "$legacy_container" >/dev/null
    done
    exit 0
  fi
  [ "$health" = unhealthy ] && break
  attempt=$((attempt + 1))
  sleep 2
done

echo "SIM candidate failed its readiness check." >&2
docker compose -f "$compose_file" logs --tail=100 sim >&2 || true
if [ -n "$previous_image" ] && [ "$previous_image" != "$SIM_IMAGE" ]; then
  echo "Restoring previous SIM image: $previous_image" >&2
  SIM_IMAGE=$previous_image docker compose -f "$compose_file" up -d --no-deps --no-build sim
else
  docker compose -f "$compose_file" rm -sf sim >/dev/null 2>&1 || true
fi
exit 1
