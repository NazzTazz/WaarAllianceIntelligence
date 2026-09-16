#!/bin/sh
set -eu
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT INT TERM
mkdir "$scratch/bin" "$scratch/secrets"
export WAI_SECRETS_DIR="$scratch/secrets" WAI_RUNTIME_CONFIG="$scratch/policy.env"
export WAI_API_IMAGE=fixture:new WAI_DEPLOY_LOG="$scratch/log"
cat > "$scratch/bin/docker" <<'DOCKER'
#!/bin/sh
printf '%s|%s\n' "$WAI_API_IMAGE" "$*" >> "$WAI_DEPLOY_LOG"
case "$*" in
  *'ps -q api') echo fixture-container ;;
  *'{{.Config.Image}}'*) echo fixture:old ;;
  *'{{range .Config.Env}}'*) echo enabled ;;
  *'{{if .State.Health}}'*) echo unhealthy ;;
esac
DOCKER
chmod +x "$scratch/bin/docker"
export PATH="$scratch/bin:$PATH"
if sh "$script_dir/deploy.sh" > "$scratch/output" 2>&1; then
  echo 'Missing explicit configuration was accepted' >&2; exit 1
fi
test ! -e "$WAI_DEPLOY_LOG"
# Active policy must not silently disappear even if its secret files are gone.
if (unset WAI_RUNTIME_CONFIG; sh "$script_dir/deploy.sh") > "$scratch/output" 2>&1; then
  echo 'Running protected API lost its policy' >&2; exit 1
fi
if grep -q ' up ' "$WAI_DEPLOY_LOG"; then echo 'API was replaced before policy validation' >&2; exit 1; fi
: > "$WAI_DEPLOY_LOG"
printf '%s\n' 'WAI_MEMBERSHIP_ENABLED=1' > "$WAI_RUNTIME_CONFIG"
if sh "$script_dir/deploy.sh" > "$scratch/output" 2>&1; then
  echo 'Unhealthy promotion succeeded' >&2; exit 1
fi
# Both the failed replacement and rollback must carry the exact persistent file
# and overlay; exercise the real deploy.sh, with only Docker transport stubbed.
grep -F "fixture:new|compose --env-file $WAI_RUNTIME_CONFIG -f $script_dir/compose.yaml -f $script_dir/compose.activation.yaml up -d --no-deps --no-build api" "$WAI_DEPLOY_LOG"
grep -F "fixture:old|compose --env-file $WAI_RUNTIME_CONFIG -f $script_dir/compose.yaml -f $script_dir/compose.activation.yaml up -d --no-deps --no-build api" "$WAI_DEPLOY_LOG"
test "$(grep -c 'up -d --no-deps --no-build api' "$WAI_DEPLOY_LOG")" = 2
echo 'Deployment policy guards and rollback passed'
