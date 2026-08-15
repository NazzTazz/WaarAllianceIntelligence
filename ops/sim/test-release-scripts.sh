#!/usr/bin/env bash
set -Eeuo pipefail

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(CDPATH= cd -- "$script_dir/../.." && pwd)

bash -n "$script_dir/publish-release.sh" "$script_dir/activate-release.sh"
sh -n "$script_dir/deploy.sh" "$script_dir/diagnose.sh" "$script_dir/runtime-env.sh" "$script_dir/test-stack.sh"
docker compose -f "$script_dir/compose.yaml" config --quiet 2>/dev/null || {
  SIM_IMAGE=waar-sim:ci docker compose -f "$script_dir/compose.yaml" config --quiet
}

if SIM_RELEASE_SHA=invalid "$script_dir/publish-release.sh" >/dev/null 2>&1; then
  echo "publish-release.sh accepted incomplete configuration" >&2
  exit 1
fi

runtime_test=$(mktemp -d)
cleanup() { rm -rf -- "$runtime_test"; }
trap cleanup EXIT
printf '%s\n' '0123456789abcdef0123456789abcdef01234567' > "$runtime_test/release"
env -u SIM_IMAGE SIM_RELEASE_FILE="$runtime_test/release" sh -c \
  '. "$1/runtime-env.sh"; sim_load_runtime_env "$1"; test "$SIM_IMAGE" = "waar-sim:0123456789abcdef0123456789abcdef01234567"' \
  sh "$script_dir"

grep -q 'name: Deploy SIM candidate' "$repo_root/.github/workflows/deploy-sim-candidate.yml"
grep -q 'group: sim-candidate-deploy' "$repo_root/.github/workflows/deploy-sim-candidate.yml"
if grep -R --fixed-strings 'StrictHostKeyChecking=no' "$script_dir" "$repo_root/.github/workflows/deploy-sim-candidate.yml"; then
  echo "Host-key verification must never be disabled" >&2
  exit 1
fi
