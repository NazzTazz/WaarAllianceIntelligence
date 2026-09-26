#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo 'Root required' >&2; exit 1; }
[[ $# -eq 5 ]] || { echo 'Usage: activate-staging-release.sh <sha> <build> <archive-checksum> <script-checksum> <meta-checksum>' >&2; exit 1; }
release_sha=$1
build_number=$2
archive_checksum=$3
script_checksum=$4
meta_checksum=$5
[[ "$release_sha" =~ ^[0-9a-f]{40}$ && "$build_number" =~ ^[0-9]+$ ]] || { echo 'Invalid release identifier' >&2; exit 1; }
for checksum in "$archive_checksum" "$script_checksum" "$meta_checksum"; do
  [[ "$checksum" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid checksum' >&2; exit 1; }
done
archive="/tmp/wai-staging-$release_sha.tar"
script="/tmp/wai-staging-$release_sha-$build_number.user.js"
meta="/tmp/wai-staging-$release_sha-$build_number.meta.js"
printf '%s  %s\n' "$archive_checksum" "$archive" | sha256sum --check --status
printf '%s  %s\n' "$script_checksum" "$script" | sha256sum --check --status
printf '%s  %s\n' "$meta_checksum" "$meta" | sha256sum --check --status
mapfile -t staging_versions < <(awk '$1 == "//" && $2 == "@version" { print $3 }' "$meta")
[[ ${#staging_versions[@]} -eq 1 && ${staging_versions[0]} =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || {
  echo 'Invalid staging userscript version' >&2
  exit 1
}

release_root=/opt/wai-staging/releases
release_dir="$release_root/$release_sha"
incoming="$release_root/.incoming-$release_sha-$$"
current=/opt/wai-staging/current
next_link="/opt/wai-staging/.current-$release_sha-$$"
previous=''
cleanup() { rm -rf -- "$incoming"; rm -f -- "$next_link" "$archive" "$script" "$meta"; }
trap cleanup EXIT
install -d -m 0750 -o root -g docker "$release_root"
if [[ ! -e "$release_dir" ]]; then
  install -d -m 0750 -o root -g docker "$incoming"
  tar -xf "$archive" -C "$incoming"
  printf '%s\n' "$release_sha" > "$incoming/.wai-release-sha"
  chown -R root:docker "$incoming"
  mv -- "$incoming" "$release_dir"
elif [[ "$(cat "$release_dir/.wai-release-sha" 2>/dev/null || true)" != "$release_sha" ]]; then
  echo 'Existing staging release directory is untrusted' >&2
  exit 1
fi

if [[ -L "$current" ]]; then
  previous=$(readlink -f -- "$current")
  [[ "$previous" == "$release_root/"* ]] || { echo 'Current staging link escapes release root' >&2; exit 1; }
elif [[ -e "$current" ]]; then
  echo 'Current staging release must be a symlink' >&2
  exit 1
fi
ln -s -- "$release_dir" "$next_link"
mv -Tf -- "$next_link" "$current"
rollback_link() {
  status=$?
  if [[ -n "$previous" ]]; then
    ln -s -- "$previous" "$next_link"
    mv -Tf -- "$next_link" "$current"
  else
    rm -f -- "$current"
  fi
  exit "$status"
}
trap rollback_link ERR

export WAI_STAGING_API_IMAGE="wai-staging-api:$release_sha"
export WAI_STAGING_SECRETS_DIR=/opt/wai-staging/secrets
export WAI_STAGING_OPERATIONS_TARGET_VERSION="${staging_versions[0]}"
export WAI_STAGING_OPERATIONS_TARGET_URL=https://staging.waar-tools.fr/wai/waar-wai-collector.user.js
WAI_SECRETS_DIR="$WAI_STAGING_SECRETS_DIR" "$release_dir/ops/wai/initialize-secrets.sh"
"$release_dir/ops/wai/install-staging-route.sh" "$release_dir/ops/wai/Caddyfile.staging"
"$release_dir/ops/wai/install-staging-userscript.sh" "$release_sha" "$build_number" "$script_checksum" "$meta_checksum" "$script" "$meta"
"$release_dir/ops/wai/deploy-staging.sh"
trap - ERR
echo "Activated WAI staging release $release_sha-$build_number"
