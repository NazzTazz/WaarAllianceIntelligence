#!/bin/sh
set -eu

: "${WAI_API_IMAGE:?Set WAI_API_IMAGE to a versioned image such as wai-api:<commit>}"
case "$WAI_API_IMAGE" in
  *:latest|*:dev|*:main) echo "Refusing mutable image tag: $WAI_API_IMAGE" >&2; exit 1 ;;
  *:*) ;;
  *) echo "WAI_API_IMAGE must include an explicit tag" >&2; exit 1 ;;
esac

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose_file="$script_dir/compose.yaml"
previous_container=$(docker compose -f "$compose_file" ps -q api 2>/dev/null || true)
previous_image=""
if [ -n "$previous_container" ]; then
  previous_image=$(docker inspect --format '{{.Config.Image}}' "$previous_container")
fi

docker compose -f "$compose_file" config --quiet
docker compose -f "$compose_file" build --pull api
docker compose -f "$compose_file" up -d postgres
docker compose -f "$compose_file" run --rm migrate
docker compose -f "$compose_file" up -d --no-deps --no-build api

container=$(docker compose -f "$compose_file" ps -q api)
attempt=0
while [ "$attempt" -lt 60 ]; do
  health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container")
  [ "$health" = healthy ] && exit 0
  [ "$health" = unhealthy ] && break
  attempt=$((attempt + 1))
  sleep 2
done

echo "Candidate API failed its readiness check." >&2
docker compose -f "$compose_file" logs --tail=100 api >&2 || true
if [ -n "$previous_image" ] && [ "$previous_image" != "$WAI_API_IMAGE" ]; then
  echo "Restoring previous API image: $previous_image" >&2
  WAI_API_IMAGE=$previous_image docker compose -f "$compose_file" up -d --no-deps --no-build api
fi
exit 1
