#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo "activate-release.sh must run as root" >&2; exit 1; }
[[ $# -eq 3 || $# -eq 4 ]] || { echo "Usage: activate-release.sh <sha> <checksum> <archive> [operations-target-version]" >&2; exit 1; }

release_sha=$1
expected_checksum=$2
archive=$3
operations_target_version=${4:-}
[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }
[[ "$expected_checksum" =~ ^[0-9a-f]{64}$ ]] || { echo "Invalid release checksum" >&2; exit 1; }
[[ "$archive" = "/tmp/wai-release-$release_sha.tar" ]] || { echo "Invalid archive path" >&2; exit 1; }
[[ -f "$archive" ]] || { echo "Release archive is missing" >&2; exit 1; }
printf '%s  %s\n' "$expected_checksum" "$archive" | sha256sum --check --status

release_root=/opt/wai/releases
release_dir="$release_root/$release_sha"
incoming="$release_root/.incoming-$release_sha-$$"
current=/opt/wai/current
next_link="/opt/wai/.current-$release_sha-$$"
log_root=/var/log/wai
log_file="$log_root/deploy-$release_sha.log"
previous=""

cleanup() {
  rm -rf -- "$incoming"
  rm -f -- "$next_link" "$archive"
}
trap cleanup EXIT

install -d -m 0750 -o root -g docker "$release_root"
install -d -m 0750 -o root -g docker "$log_root"
touch "$log_file"
chown root:docker "$log_file"
chmod 0640 "$log_file"
ln -sfn -- "deploy-$release_sha.log" "$log_root/current.log"
exec > >(tee -a "$log_file") 2>&1

if [[ ! -e "$release_dir" ]]; then
  install -d -m 0750 -o root -g docker "$incoming"
  tar -xf "$archive" -C "$incoming"
  printf '%s\n' "$release_sha" > "$incoming/.wai-release-sha"
  chown -R root:docker "$incoming"
  mv -- "$incoming" "$release_dir"
elif [[ "$(cat "$release_dir/.wai-release-sha" 2>/dev/null || true)" != "$release_sha" ]]; then
  echo "Existing release directory is not trustworthy: $release_dir" >&2
  exit 1
fi

if [[ -L "$current" ]]; then
  previous=$(readlink -f -- "$current")
  [[ "$previous" = "$release_root/"* ]] || { echo "Current release points outside $release_root" >&2; exit 1; }
elif [[ -e "$current" ]]; then
  echo "$current must be a symbolic link" >&2
  exit 1
fi

ln -s -- "$release_dir" "$next_link"
mv -Tf -- "$next_link" "$current"

rollback_link() {
  status=$?
  if [[ -n "$previous" ]]; then
    ln -s -- "$previous" "$next_link"
    mv -Tf -- "$next_link" "$current"
  elif [[ -L "$current" && "$(readlink -f -- "$current")" = "$release_dir" ]]; then
    rm -f -- "$current"
  fi
  exit "$status"
}
trap rollback_link ERR

export WAI_API_IMAGE="wai-api:$release_sha"
export WAI_SECRETS_DIR=/opt/wai/secrets
"$release_dir/ops/wai/initialize-secrets.sh"
chown root:root /opt/wai/secrets /opt/wai/secrets/{postgres_password,app_password,database_url,backup_passphrase}
# File-backed Compose secrets retain host ownership. The API runs as node (1000).
for name in waartools_pseudo waartools_password; do
  if [[ -f "/opt/wai/secrets/$name" ]]; then
    chown 1000:1000 "/opt/wai/secrets/$name"
    chmod 0600 "/opt/wai/secrets/$name"
  fi
done
if [[ -n "$operations_target_version" ]]; then
  /bin/bash "$release_dir/ops/wai/set-operations-target.sh" "$operations_target_version"
fi
"$release_dir/ops/wai/deploy.sh"
"$release_dir/ops/wai/diagnose.sh"

trap - ERR
echo "Activated WAI candidate release $release_sha"
