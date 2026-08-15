#!/usr/bin/env bash
set -Eeuo pipefail

: "${SIM_RELEASE_SHA:?SIM_RELEASE_SHA is required}"
: "${SIM_RELEASE_ARCHIVE:?SIM_RELEASE_ARCHIVE is required}"
: "${SIM_RELEASE_CHECKSUM:?SIM_RELEASE_CHECKSUM is required}"
: "${SIM_VPS_HOST:?SIM_VPS_HOST is required}"
: "${SIM_VPS_USER:?SIM_VPS_USER is required}"
: "${SIM_SSH_KEY_FILE:?SIM_SSH_KEY_FILE is required}"
: "${SIM_SSH_KNOWN_HOSTS_FILE:?SIM_SSH_KNOWN_HOSTS_FILE is required}"

[[ "$SIM_RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid SIM release SHA" >&2; exit 1; }
[[ "$SIM_VPS_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid VPS host" >&2; exit 1; }
[[ "$SIM_VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Invalid VPS user" >&2; exit 1; }
[[ -r "$SIM_RELEASE_ARCHIVE" && -r "$SIM_RELEASE_CHECKSUM" ]] || { echo "Release files are unreadable" >&2; exit 1; }
[[ -r "$SIM_SSH_KEY_FILE" && -r "$SIM_SSH_KNOWN_HOSTS_FILE" ]] || { echo "SSH files are unreadable" >&2; exit 1; }

expected_checksum=$(awk 'NR == 1 { print $1 }' "$SIM_RELEASE_CHECKSUM")
[[ "$expected_checksum" =~ ^[0-9a-f]{64}$ ]] || { echo "Invalid release checksum" >&2; exit 1; }
printf '%s  %s\n' "$expected_checksum" "$SIM_RELEASE_ARCHIVE" | sha256sum --check --status

port=${SIM_VPS_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535)) || { echo "Invalid VPS port" >&2; exit 1; }
remote="$SIM_VPS_USER@$SIM_VPS_HOST"
remote_archive="/tmp/sim-release-$SIM_RELEASE_SHA.tar"
ssh_options=(-i "$SIM_SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$SIM_SSH_KNOWN_HOSTS_FILE")

cleanup_remote() {
  ssh "${ssh_options[@]}" -p "$port" "$remote" "rm -f -- '$remote_archive'" >/dev/null 2>&1 || true
}
trap cleanup_remote ERR INT TERM

scp "${ssh_options[@]}" -P "$port" "$SIM_RELEASE_ARCHIVE" "$remote:$remote_archive"
ssh "${ssh_options[@]}" -p "$port" "$remote" \
  "sudo /bin/bash -s -- '$SIM_RELEASE_SHA' '$expected_checksum' '$remote_archive'" \
  < "$(dirname -- "$0")/activate-release.sh"

trap - ERR INT TERM
