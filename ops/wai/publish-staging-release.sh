#!/usr/bin/env bash
set -Eeuo pipefail

: "${WAI_RELEASE_SHA:?}"
: "${WAI_RELEASE_ARCHIVE:?}"
: "${WAI_STAGING_USER_SCRIPT:?}"
: "${WAI_STAGING_META_SCRIPT:?}"
: "${WAI_STAGING_BUILD_NUMBER:?}"
: "${WAI_VPS_HOST:?}"
: "${WAI_VPS_USER:?}"
: "${WAI_SSH_KEY_FILE:?}"
: "${WAI_SSH_KNOWN_HOSTS_FILE:?}"
[[ "$WAI_RELEASE_SHA" =~ ^[0-9a-f]{40}$ && "$WAI_STAGING_BUILD_NUMBER" =~ ^[0-9]+$ ]] || { echo 'Invalid release identifier' >&2; exit 1; }
[[ "$WAI_VPS_HOST" =~ ^[A-Za-z0-9.-]+$ && "$WAI_VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo 'Invalid SSH target' >&2; exit 1; }
for file in "$WAI_RELEASE_ARCHIVE" "$WAI_STAGING_USER_SCRIPT" "$WAI_STAGING_META_SCRIPT" "$WAI_SSH_KEY_FILE" "$WAI_SSH_KNOWN_HOSTS_FILE"; do
  [[ -r "$file" ]] || { echo 'Missing release input' >&2; exit 1; }
done
port=${WAI_VPS_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535)) || { echo 'Invalid SSH port' >&2; exit 1; }
archive_checksum=$(sha256sum "$WAI_RELEASE_ARCHIVE" | cut -d ' ' -f 1)
script_checksum=$(sha256sum "$WAI_STAGING_USER_SCRIPT" | cut -d ' ' -f 1)
meta_checksum=$(sha256sum "$WAI_STAGING_META_SCRIPT" | cut -d ' ' -f 1)
remote="$WAI_VPS_USER@$WAI_VPS_HOST"
remote_archive="/tmp/wai-staging-$WAI_RELEASE_SHA.tar"
remote_script="/tmp/wai-staging-$WAI_RELEASE_SHA-$WAI_STAGING_BUILD_NUMBER.user.js"
remote_meta="/tmp/wai-staging-$WAI_RELEASE_SHA-$WAI_STAGING_BUILD_NUMBER.meta.js"
ssh_options=(-i "$WAI_SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$WAI_SSH_KNOWN_HOSTS_FILE")
scp "${ssh_options[@]}" -P "$port" "$WAI_RELEASE_ARCHIVE" "$remote:$remote_archive"
scp "${ssh_options[@]}" -P "$port" "$WAI_STAGING_USER_SCRIPT" "$remote:$remote_script"
scp "${ssh_options[@]}" -P "$port" "$WAI_STAGING_META_SCRIPT" "$remote:$remote_meta"
ssh "${ssh_options[@]}" -p "$port" "$remote" \
  "sudo /bin/bash -s -- '$WAI_RELEASE_SHA' '$WAI_STAGING_BUILD_NUMBER' '$archive_checksum' '$script_checksum' '$meta_checksum'" \
  < "$(dirname -- "$0")/activate-staging-release.sh"
