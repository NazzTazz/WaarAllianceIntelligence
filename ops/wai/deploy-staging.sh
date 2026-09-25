#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo 'Root required' >&2; exit 1; }
[[ ${WAI_STAGING_API_IMAGE:-} =~ ^wai-staging-api:[0-9a-f]{40}$ ]] || { echo 'Immutable staging image required' >&2; exit 1; }
[[ ${WAI_STAGING_SECRETS_DIR:-} == /opt/wai-staging/secrets ]] || { echo 'Unexpected staging secrets directory' >&2; exit 1; }

cd "$(dirname -- "$0")"
compose=(docker compose -f compose.staging.yaml)
"${compose[@]}" config --quiet
previous_container=$("${compose[@]}" ps -q api)
previous_image=''
[[ -z "$previous_container" ]] || previous_image=$(docker inspect --format '{{.Config.Image}}' "$previous_container")

"${compose[@]}" build --pull api
"${compose[@]}" up -d postgres
"${compose[@]}" run --interactive=false -T --rm migrate
"${compose[@]}" up -d --no-deps --no-build api

container=$("${compose[@]}" ps -q api)
for attempt in {1..60}; do
  health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container")
  [[ "$health" != healthy ]] || { echo 'Staging API ready'; exit 0; }
  [[ "$health" != unhealthy ]] || break
  sleep 2
done

echo 'Staging API failed readiness check' >&2
"${compose[@]}" logs --tail=100 api >&2 || true
if [[ "$previous_image" == wai-staging-api:* && "$previous_image" != "$WAI_STAGING_API_IMAGE" ]]; then
  WAI_STAGING_API_IMAGE="$previous_image" "${compose[@]}" up -d --no-deps --no-build api
fi
exit 1
