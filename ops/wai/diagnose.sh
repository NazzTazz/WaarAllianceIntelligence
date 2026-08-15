#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/runtime-env.sh"
wai_load_runtime_env "$script_dir"

compose_file="$script_dir/compose.yaml"

docker compose -f "$compose_file" ps
docker compose -f "$compose_file" exec -T api node -e \
  "Promise.all(['/health','/ready'].map(async p=>[p,(await fetch('http://127.0.0.1:3000'+p)).status])).then(console.log)"
docker compose -f "$compose_file" exec -T sim wget -q -O - http://127.0.0.1:8080/ | grep -q '<title>Waar Combat Lab</title>'
docker compose -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); psql -X -U wai_migrator -d wai -c "select version, applied_at from wai_internal.schema_migrations order by version"'
docker compose -f "$compose_file" logs --tail=100 api sim postgres
