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
    WAI_API_IMAGE="$project-api:ci" WAI_SECRETS_DIR="$test_dir" WAI_EDGE_NETWORK="$edge_network" \
      WAI_POSTGRES_VOLUME="$volume" docker compose -p "$project" -f "$compose_file" logs --tail=150 || true
  fi
  WAI_API_IMAGE="$project-api:ci" WAI_SECRETS_DIR="$test_dir" WAI_EDGE_NETWORK="$edge_network" \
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
export WAI_SECRETS_DIR="$test_dir"
export WAI_EDGE_NETWORK="$edge_network"
export WAI_POSTGRES_VOLUME="$volume"

docker compose -p "$project" -f "$compose_file" config --quiet
docker compose -p "$project" -f "$compose_file" build api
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

# Exercise production promotion twice. Synthetic excluded calls must fail before
# any Waar request; this test requires no game account or external session.
printf '%s' 'synthetic-bot' > "$test_dir/waartools_pseudo"
printf '%s' 'synthetic-password' > "$test_dir/waartools_password"
chmod 0644 "$test_dir/waartools_pseudo" "$test_dir/waartools_password"
cat > "$test_dir/activation.env" <<'POLICY'
WAI_ACTIVATION_ENABLED=0
WAI_MEMBERSHIP_ENABLED=1
WAI_WAARTOOLS_PLAYER_ID=910099
POLICY
export WAI_RUNTIME_CONFIG="$test_dir/activation.env"
export COMPOSE_PROJECT_NAME="$project"
# A stale caller environment must not override the persistent policy.
export WAI_MEMBERSHIP_ENABLED=0
docker compose -p "$project" -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -U wai_migrator -d wai' <<'SQL'
insert into public.ingestion_credentials(token_hash) values(encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'));
insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key)
values(encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),910001,'id:910100');
insert into public.ingestion_credentials(token_hash) values(encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'));
insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key)
values(encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'),910002,'id:910100');
select wai_internal.admin_bootstrap(910002,'12345678-1234-4123-8123-123456789abc',array[910001]::bigint[],array[910100]::bigint[]);
SQL
verify_policy() {
  docker compose -p "$project" -f "$compose_file" exec -T api node --input-type=module <<'JS'
import assert from 'node:assert/strict';
assert.equal(process.env.WAI_MEMBERSHIP_ENABLED, '1');
assert.equal(process.env.WAI_ACTIVATION_ENABLED, '0');
assert.equal(process.env.WAI_ACTIVATION_DENIED_ALLIANCES, undefined);
assert.equal(process.env.WAI_ADMIN_MODULE_ENTITLEMENTS, undefined);
const identity = { schema_version: 1, source_player: { id: 910001 }, source_alliance: { id: 910100 } };
const call = (path, body) => fetch('http://127.0.0.1:3000/v1/' + path, {
  method: 'POST', headers: { authorization: 'Bearer ' + 'a'.repeat(64), 'content-type': 'application/json' }, body: JSON.stringify(body)
});
const blocked = await call('register', identity);
assert.equal(blocked.status, 403);
assert.equal((await blocked.json()).error.code, 'activation_account_blocked');
const legacy = await call('ingest', { ...identity, schema_version: 2, events: [] });
assert.equal(legacy.status, 426);
assert.equal((await legacy.json()).error.code, 'client_update_required');
const modules = await fetch('http://127.0.0.1:3000/v1/modules', {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(modules.status, 200);
const descriptors = (await modules.json()).modules;
assert.match(descriptors[0].sha256, /^[a-f0-9]{64}$/);
assert.match(descriptors[0].version, /^\d+\.\d+\.\d+$/);
assert.deepEqual(descriptors, [{
  id: 'wai-admin', version: descriptors[0].version, host_contract_version: 2, sha256: descriptors[0].sha256, role: 'maintainer'
}]);
const code = await fetch(`http://127.0.0.1:3000/v1/modules/wai-admin/${descriptors[0].version}/code`, {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(code.status, 200);
assert.match(code.headers.get('content-type'), /^text\/javascript/);
assert.equal(code.headers.get('cache-control'), 'private, no-store');
const source = await code.text();
assert.match(source, /export default module/);
const { createHash } = await import('node:crypto');
assert.equal(createHash('sha256').update(source).digest('hex'), descriptors[0].sha256);
const proof = await fetch('http://127.0.0.1:3000/v1/modules/wai-admin/proof', {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(proof.status, 200);
assert.equal((await proof.json()).player_id, 910002);
const catalog = await fetch('http://127.0.0.1:3000/v1/modules?schema=3', {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(catalog.status, 200);
const available = await catalog.json();
assert.equal(available.schema_version, 3);
assert.equal(available.modules[0].id, 'wai-admin');
const stats = available.modules[1];
assert.equal(stats.id, 'wai-stats');
assert.equal(stats.surface, 'menu');
const statsCode = await fetch('http://127.0.0.1:3000/v1/modules/wai-stats/' + stats.version + '/code', {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(statsCode.status, 200);
assert.equal(createHash('sha256').update(await statsCode.text()).digest('hex'), stats.sha256);
const collector = available.modules.find(module => module.id === 'wai-collector');
assert.equal(collector.surface, 'background');
assert.equal(collector.host_contract_version, 4);
const collectorCode = await fetch('http://127.0.0.1:3000/v1/modules/wai-collector/' + collector.version + '/code', {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(collectorCode.status, 200);
assert.equal(createHash('sha256').update(await collectorCode.text()).digest('hex'), collector.sha256);
const estimate = available.modules.find(module => module.id === 'wai-estimate');
assert.equal(estimate.surface, 'contextual');
assert.equal(estimate.host_contract_version, 3);
const estimateCode = await fetch('http://127.0.0.1:3000/v1/modules/wai-estimate/' + estimate.version + '/code', {
  headers: { authorization: 'Bearer ' + 'b'.repeat(64) }
});
assert.equal(estimateCode.status, 200);
assert.equal(createHash('sha256').update(await estimateCode.text()).digest('hex'), estimate.sha256);
const retiredSimulation = await call('simulate', {});
assert.equal(retiredSimulation.status, 410);
const collectorIngest = await call('modules/wai-collector/api/ingest', { ...identity, schema_version: 2, events: [] });
assert.equal(collectorIngest.status, 426);
assert.equal((await collectorIngest.json()).error.code, 'client_update_required');
JS
}
sh "$script_dir/deploy.sh"
verify_policy
export WAI_API_IMAGE="$project-api:next"
sh "$script_dir/deploy.sh"
verify_policy
before=$(docker compose -p "$project" -f "$compose_file" ps -q api)
mv "$test_dir/activation.env" "$test_dir/activation.saved"
if sh "$script_dir/deploy.sh"; then
  echo 'Deployment accepted missing persistent policy' >&2
  exit 1
fi
test "$before" = "$(docker compose -p "$project" -f "$compose_file" ps -q api)"
verify_policy

