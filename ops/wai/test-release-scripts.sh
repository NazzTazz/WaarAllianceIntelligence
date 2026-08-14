#!/usr/bin/env bash
set -Eeuo pipefail

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(CDPATH= cd -- "$script_dir/../.." && pwd)

bash -n "$script_dir/publish-release.sh" "$script_dir/activate-release.sh"

if WAI_RELEASE_SHA=invalid "$script_dir/publish-release.sh" >/dev/null 2>&1; then
  echo "publish-release.sh accepted incomplete configuration" >&2
  exit 1
fi

if grep -R --fixed-strings 'StrictHostKeyChecking=no' \
  "$script_dir/publish-release.sh" "$repo_root/.github/workflows/deploy-wai-candidate.yml"; then
  echo "Host-key verification must never be disabled" >&2
  exit 1
fi

grep -q 'git fetch --depth=1 origin main' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'environment: wai-candidate' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
grep -q 'cancel-in-progress: false' "$repo_root/.github/workflows/deploy-wai-candidate.yml"
