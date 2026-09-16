#!/bin/sh
set -eu

: "${WAI_API_IMAGE:?Set WAI_API_IMAGE to a versioned image such as wai-api:<commit>}"
case "$WAI_API_IMAGE" in
  *:latest|*:dev|*:main) echo "Refusing mutable image tag: $WAI_API_IMAGE" >&2; exit 1 ;;
  *:*) ;;
  *) echo "WAI_API_IMAGE must include an explicit tag" >&2; exit 1 ;;
esac

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/deployment-compose.sh"
wai_deployment_config
previous_container=$(wai_deployment_compose ps -q api)
previous_image=""
if [ -n "$previous_container" ]; then
  previous_image=$(docker inspect --format '{{.Config.Image}}' "$previous_container")
  if [ "$wai_use_policy" = 0 ]; then
    active_policy=$(docker inspect --format '{{range .Config.Env}}{{if or (eq . "WAI_MEMBERSHIP_ENABLED=1") (eq . "WAI_ACTIVATION_ENABLED=1")}}enabled{{end}}{{end}}' "$previous_container")
    [ -z "$active_policy" ] || { echo 'Refusing to remove active WAI policy: persist activation.env before promotion' >&2; exit 1; }
  fi
fi

wai_deployment_compose config --quiet
wai_deployment_compose build --pull api
wai_deployment_compose up -d postgres
wai_deployment_compose run --rm migrate
wai_deployment_compose up -d --no-deps --no-build api

container=$(wai_deployment_compose ps -q api)
attempt=0
while [ "$attempt" -lt 60 ]; do
  health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container")
  [ "$health" = healthy ] && exit 0
  [ "$health" = unhealthy ] && break
  attempt=$((attempt + 1))
  sleep 2
done

echo "Candidate API failed its readiness check." >&2
wai_deployment_compose logs --tail=100 api >&2 || true
if [ -n "$previous_image" ] && [ "$previous_image" != "$WAI_API_IMAGE" ]; then
  echo "Restoring previous API image: $previous_image" >&2
  WAI_API_IMAGE=$previous_image wai_deployment_compose up -d --no-deps --no-build api
fi
exit 1
