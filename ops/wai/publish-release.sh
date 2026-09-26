#!/usr/bin/env bash
set -Eeuo pipefail

: "${WAI_RELEASE_SHA:?WAI_RELEASE_SHA is required}"
: "${WAI_RELEASE_ARCHIVE:?WAI_RELEASE_ARCHIVE is required}"
: "${WAI_RELEASE_CHECKSUM:?WAI_RELEASE_CHECKSUM is required}"
: "${WAI_VPS_HOST:?WAI_VPS_HOST is required}"
: "${WAI_VPS_USER:?WAI_VPS_USER is required}"
: "${WAI_SSH_KEY_FILE:?WAI_SSH_KEY_FILE is required}"
: "${WAI_SSH_KNOWN_HOSTS_FILE:?WAI_SSH_KNOWN_HOSTS_FILE is required}"

[[ "$WAI_RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }
[[ "$WAI_VPS_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid VPS host" >&2; exit 1; }
[[ "$WAI_VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Invalid VPS user" >&2; exit 1; }
[[ -r "$WAI_RELEASE_ARCHIVE" && -r "$WAI_RELEASE_CHECKSUM" ]] || { echo "Release files are unreadable" >&2; exit 1; }
[[ -r "$WAI_SSH_KEY_FILE" && -r "$WAI_SSH_KNOWN_HOSTS_FILE" ]] || { echo "SSH files are unreadable" >&2; exit 1; }

expected_checksum=$(awk 'NR == 1 { print $1 }' "$WAI_RELEASE_CHECKSUM")
[[ "$expected_checksum" =~ ^[0-9a-f]{64}$ ]] || { echo "Invalid release checksum" >&2; exit 1; }
printf '%s  %s\n' "$expected_checksum" "$WAI_RELEASE_ARCHIVE" | sha256sum --check --status

port=${WAI_VPS_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535)) || { echo "Invalid VPS port" >&2; exit 1; }
operations_target_version=${WAI_OPERATIONS_TARGET_VERSION:-}
if [[ -n "$operations_target_version" ]]; then
  [[ "$operations_target_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || {
    echo 'Invalid Operations target version' >&2
    exit 1
  }
fi
remote="$WAI_VPS_USER@$WAI_VPS_HOST"
remote_archive="/tmp/wai-release-$WAI_RELEASE_SHA.tar"
ssh_options=(-i "$WAI_SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$WAI_SSH_KNOWN_HOSTS_FILE")

cleanup_remote() {
  ssh "${ssh_options[@]}" -p "$port" "$remote" "rm -f -- '$remote_archive'" >/dev/null 2>&1 || true
}
trap cleanup_remote ERR INT TERM

scp "${ssh_options[@]}" -P "$port" "$WAI_RELEASE_ARCHIVE" "$remote:$remote_archive"
ssh "${ssh_options[@]}" -p "$port" "$remote" \
  "sudo /bin/bash -s -- '$WAI_RELEASE_SHA' '$expected_checksum' '$remote_archive' '$operations_target_version'" \
  < "$(dirname -- "$0")/activate-release.sh"

trap - ERR INT TERM
