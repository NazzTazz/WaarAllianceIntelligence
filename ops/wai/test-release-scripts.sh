#!/usr/bin/env bash
set -Eeuo pipefail

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(CDPATH= cd -- "$script_dir/../.." && pwd)

python3 "$script_dir/test-caddy-log-retention.py"
sh "$script_dir/test-deployment-policy.sh"

bash -n \
  "$script_dir/publish-release.sh" \
  "$script_dir/publish-userscript.sh" \
  "$script_dir/install-userscript.sh" \
  "$script_dir/activate-release.sh" \
  "$script_dir/set-operations-target.sh" \
  "$script_dir/initialize-secrets.sh" \
  "$script_dir/finalize-release.sh" \
  "$script_dir/finalize-candidate.sh" \
  "$script_dir/migrate-from-supabase.sh" \
  "$script_dir/verify-after-reboot.sh"

operations_test=$(mktemp -d)
printf '%s\n' 'WAI_ACTIVATION_ENABLED=1' 'WAI_OPERATIONS_TARGET_VERSION=3.1.0-rc.2' \
  'WAI_OPERATIONS_TARGET_URL=https://static.waar-tools.fr/wai/waar-wai-collector.user.js' \
  > "$operations_test/activation.env"
chmod 0600 "$operations_test/activation.env"
bash "$script_dir/set-operations-target.sh" 3.1.0-rc.3 "$operations_test/activation.env" >/dev/null
bash "$script_dir/set-operations-target.sh" 3.1.0-rc.3 "$operations_test/activation.env" >/dev/null
grep -qx 'WAI_ACTIVATION_ENABLED=1' "$operations_test/activation.env"
grep -qx 'WAI_OPERATIONS_TARGET_VERSION=3.1.0-rc.3' "$operations_test/activation.env"
grep -qx 'WAI_OPERATIONS_TARGET_URL=https://static.waar-tools.fr/wai/waar-wai-collector.user.js' "$operations_test/activation.env"
test "$(grep -c '^WAI_OPERATIONS_TARGET_VERSION=' "$operations_test/activation.env")" -eq 1
test "$(stat -c %a "$operations_test/activation.env")" = 600
if bash "$script_dir/set-operations-target.sh" invalid "$operations_test/activation.env" >/dev/null 2>&1; then
  echo 'Invalid Operations target was accepted' >&2
  exit 1
fi
rm -rf -- "$operations_test"
sh -n \
  "$script_dir/deploy.sh" \
  "$script_dir/deployment-compose.sh" \
  "$script_dir/test-stack.sh" \
  "$script_dir/runtime-env.sh" \
  "$script_dir/backup.sh" \
  "$script_dir/restore-test.sh" \
  "$script_dir/diagnose.sh"

if WAI_SUPABASE_HOST=pooler.invalid WAI_SUPABASE_USER=postgres.fixture \
  "$script_dir/migrate-from-supabase.sh" cutover >/dev/null 2>&1; then
  echo "Migration script accepted a cutover without explicit confirmation" >&2
  exit 1
fi
grep -q 'repeatable read read only' "$script_dir/migration/export-supabase.sql"
grep -q 'full join wai_actual_manifest' "$script_dir/migration/import-postgres.sql"

if WAI_RELEASE_SHA=invalid "$script_dir/publish-release.sh" >/dev/null 2>&1; then
  echo "publish-release.sh accepted incomplete configuration" >&2
  exit 1
fi

if WAI_CANDIDATE_DOMAIN=invalid_domain WAI_SIMULATOR_DOMAIN=sim.example.invalid \
  "$script_dir/finalize-release.sh" >/dev/null 2>&1; then
  echo "finalize-release.sh accepted an invalid API domain" >&2
  exit 1
fi
if WAI_CANDIDATE_DOMAIN=api.example.invalid WAI_SIMULATOR_DOMAIN=invalid_domain \
  "$script_dir/finalize-release.sh" >/dev/null 2>&1; then
  echo "finalize-release.sh accepted an invalid simulator domain" >&2
  exit 1
fi
if WAI_CANDIDATE_DOMAIN=api.example.invalid WAI_SIMULATOR_DOMAIN=sim.example.invalid \
  WAI_STATIC_DOMAIN=invalid_domain "$script_dir/finalize-release.sh" >/dev/null 2>&1; then
  echo "finalize-release.sh accepted an invalid static domain" >&2
  exit 1
fi

if grep -R --fixed-strings 'StrictHostKeyChecking=no' \
  "$script_dir/publish-release.sh" \
  "$script_dir/publish-userscript.sh" \
  "$script_dir/finalize-release.sh" \
  "$repo_root/.github/workflows/deploy-wai-candidate.yml" \
  "$repo_root/.github/workflows/wai-release.yml"; then
  echo "Host-key verification must never be disabled" >&2
  exit 1
fi

grep -q 'git fetch --depth=1 origin main' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'environment: wai-candidate' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'cancel-in-progress: false' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'finalize_candidate:' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'reboot_vps:' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'WAI_SIMULATOR_DOMAIN: sim.waar-tools.fr' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'WAI_STATIC_DOMAIN: static.waar-tools.fr' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'environment: wai-candidate' "$repo_root/.github/workflows/wai-release.yml"
grep -q 'publish-userscript.sh' "$repo_root/.github/workflows/wai-release.yml"
grep -q 'https://static.waar-tools.fr/wai/waar-wai-collector.meta.js' "$repo_root/.github/workflows/wai-release.yml"
grep -q 'https://static.waar-tools.fr/wai/waar-wai-collector.user.js' "$repo_root/.github/workflows/wai-release.yml"
grep -q 'exec > >(tee -a "$log_file") 2>&1' "$script_dir/activate-release.sh"
grep -q 'mktemp /tmp/wai-remote.XXXXXX' "$script_dir/finalize-release.sh"
grep -q 'run_remote_root_script "$script_dir/verify-after-reboot.sh"' "$script_dir/finalize-release.sh"
if grep -q 'sudo /bin/bash -s' "$script_dir/finalize-release.sh"; then
  echo "Remote scripts must be staged before execution so children cannot consume their source from stdin" >&2
  exit 1
fi

docker compose -f "$script_dir/caddy-compose.yaml" config --quiet
test "$(docker compose -f "$script_dir/caddy-compose.yaml" config --services)" = caddy
caddy_config=$(docker compose -f "$script_dir/caddy-compose.yaml" config)
printf '%s\n' "$caddy_config" | grep -q 'wai-edge'
printf '%s\n' "$caddy_config" | grep -q 'published: "80"'
printf '%s\n' "$caddy_config" | grep -q 'published: "443"'
if grep -q 'container_name:' "$script_dir/caddy-compose.yaml"; then
  echo "The canonical gateway must not retain a legacy fixed container name" >&2
  exit 1
fi
caddy_adapted=$(printf '%s\n' 'api.example.invalid {' '  respond "ok"' '}' | \
  docker run --rm -i caddy:2.10.2-alpine caddy adapt --config - --adapter caddyfile)
printf '%s\n' "$caddy_adapted" | grep -Eq '"listen":[[:space:]]*\[[[:space:]]*":443"'
grep -q 'gateway_supports_https' "$script_dir/finalize-candidate.sh"
grep -q -- '--force-recreate caddy' "$script_dir/finalize-candidate.sh"
grep -q 'contains unmanaged topology; refusing automatic migration' "$script_dir/finalize-candidate.sh"
grep -q 'root \* /data/static/current' "$script_dir/finalize-candidate.sh"
grep -q 'text/x-userscript-meta' "$script_dir/finalize-candidate.sh"
test "$(grep -Fc 'uri strip_prefix /wai' "$script_dir/finalize-candidate.sh")" -eq 2
test "$(grep -Fc 'uri strip_prefix /wai' "$script_dir/Caddyfile.example")" -eq 2
if grep -F '\tencode' "$script_dir/finalize-candidate.sh"; then
  echo "The generated Caddyfile must not contain literal backslash-t indentation" >&2
  exit 1
fi

runtime_test=$(mktemp -d)
secret_test=$(mktemp -d)
cleanup() { rm -rf -- "$runtime_test" "$secret_test"; }
trap cleanup EXIT
printf '%s\n' '0123456789abcdef0123456789abcdef01234567' > "$runtime_test/release"
env -u WAI_API_IMAGE WAI_RELEASE_FILE="$runtime_test/release" sh -c \
  '. "$1/runtime-env.sh"; wai_load_runtime_env "$1"; test "$WAI_API_IMAGE" = "wai-api:0123456789abcdef0123456789abcdef01234567"' \
  sh "$script_dir"

WAI_SECRETS_DIR="$secret_test/secrets" "$script_dir/initialize-secrets.sh"
for name in postgres_password app_password database_url backup_passphrase; do
  test -s "$secret_test/secrets/$name"
done
test "$(stat -c %a "$secret_test/secrets/postgres_password")" = 644
test "$(stat -c %a "$secret_test/secrets/app_password")" = 644
test "$(stat -c %a "$secret_test/secrets/database_url")" = 644
test "$(stat -c %a "$secret_test/secrets/backup_passphrase")" = 600
before=$(sha256sum "$secret_test"/secrets/*)
WAI_SECRETS_DIR="$secret_test/secrets" "$script_dir/initialize-secrets.sh"
test "$before" = "$(sha256sum "$secret_test"/secrets/*)"
rm "$secret_test/secrets/app_password"
if WAI_SECRETS_DIR="$secret_test/secrets" "$script_dir/initialize-secrets.sh" >/dev/null 2>&1; then
  echo "initialize-secrets.sh accepted a partial secret set" >&2
  exit 1
fi

