#!/usr/bin/env bash
set -Eeuo pipefail

: "${WAI_RELEASE_SHA:?WAI_RELEASE_SHA is required}"
: "${WAI_USER_SCRIPT:?WAI_USER_SCRIPT is required}"
: "${WAI_USER_SCRIPT_META:?WAI_USER_SCRIPT_META is required}"
: "${WAI_VPS_HOST:?WAI_VPS_HOST is required}"
: "${WAI_VPS_USER:?WAI_VPS_USER is required}"
: "${WAI_SSH_KEY_FILE:?WAI_SSH_KEY_FILE is required}"
: "${WAI_SSH_KNOWN_HOSTS_FILE:?WAI_SSH_KNOWN_HOSTS_FILE is required}"

[[ "$WAI_RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }
[[ "$WAI_VPS_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid VPS host" >&2; exit 1; }
[[ "$WAI_VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Invalid VPS user" >&2; exit 1; }
[[ -r "$WAI_USER_SCRIPT" && -r "$WAI_USER_SCRIPT_META" ]] || { echo "Userscript artifacts are unreadable" >&2; exit 1; }
[[ -r "$WAI_SSH_KEY_FILE" && -r "$WAI_SSH_KNOWN_HOSTS_FILE" ]] || { echo "SSH files are unreadable" >&2; exit 1; }

script_version=$(sed -n 's|^// @version[[:space:]]*||p' "$WAI_USER_SCRIPT")
metadata_version=$(sed -n 's|^// @version[[:space:]]*||p' "$WAI_USER_SCRIPT_META")
[[ -n "$script_version" && "$script_version" = "$metadata_version" ]] || {
  echo "Userscript and metadata versions differ" >&2
  exit 1
}
grep -Eq '^// @updateURL[[:space:]]+https://static\.waar-tools\.fr/wai/waar-nazz-collector\.meta\.js$' "$WAI_USER_SCRIPT_META"
grep -Eq '^// @downloadURL[[:space:]]+https://static\.waar-tools\.fr/wai/waar-nazz-collector\.user\.js$' "$WAI_USER_SCRIPT_META"

script_checksum=$(sha256sum "$WAI_USER_SCRIPT" | awk '{ print $1 }')
metadata_checksum=$(sha256sum "$WAI_USER_SCRIPT_META" | awk '{ print $1 }')
port=${WAI_VPS_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535)) || { echo "Invalid VPS port" >&2; exit 1; }

remote="$WAI_VPS_USER@$WAI_VPS_HOST"
remote_script="/tmp/wai-userscript-$WAI_RELEASE_SHA.user.js"
remote_metadata="/tmp/wai-userscript-$WAI_RELEASE_SHA.meta.js"
ssh_options=(-i "$WAI_SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$WAI_SSH_KNOWN_HOSTS_FILE")

cleanup_remote() {
  ssh "${ssh_options[@]}" -p "$port" "$remote" "rm -f -- '$remote_script' '$remote_metadata'" >/dev/null 2>&1 || true
}
trap cleanup_remote ERR INT TERM

scp "${ssh_options[@]}" -P "$port" "$WAI_USER_SCRIPT" "$remote:$remote_script"
scp "${ssh_options[@]}" -P "$port" "$WAI_USER_SCRIPT_META" "$remote:$remote_metadata"
ssh "${ssh_options[@]}" -p "$port" "$remote" \
  "sudo /bin/bash -s -- '$WAI_RELEASE_SHA' '$script_checksum' '$metadata_checksum' '$remote_script' '$remote_metadata'" \
  < "$(dirname -- "$0")/install-userscript.sh"

trap - ERR INT TERM
