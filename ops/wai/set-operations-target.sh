#!/usr/bin/env bash
set -Eeuo pipefail

[[ $# -ge 1 && $# -le 2 ]] || { echo 'Usage: set-operations-target.sh <version> [policy-file]' >&2; exit 1; }
version=$1
policy_file=${2:-/opt/wai/activation.env}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || {
  echo 'Invalid Operations target version' >&2
  exit 1
}
[[ -f "$policy_file" && ! -L "$policy_file" && -r "$policy_file" && -w "$policy_file" ]] || {
  echo 'Persistent WAI runtime configuration is unavailable' >&2
  exit 1
}

target_url=https://static.waar-tools.fr/wai/waar-wai-collector.user.js
policy_dir=$(dirname -- "$policy_file")
temporary=$(mktemp "$policy_dir/.activation.env.XXXXXXXX")
cleanup() { rm -f -- "$temporary"; }
trap cleanup EXIT

awk '!/^WAI_OPERATIONS_TARGET_(VERSION|URL)=/' "$policy_file" > "$temporary"
printf 'WAI_OPERATIONS_TARGET_VERSION=%s\nWAI_OPERATIONS_TARGET_URL=%s\n' \
  "$version" "$target_url" >> "$temporary"
chown --reference="$policy_file" "$temporary"
chmod --reference="$policy_file" "$temporary"
mv -fT -- "$temporary" "$policy_file"
trap - EXIT
echo "Configured Operations target $version"
