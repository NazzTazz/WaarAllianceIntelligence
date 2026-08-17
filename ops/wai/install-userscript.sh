#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo "install-userscript.sh must run as root" >&2; exit 1; }
[[ $# -eq 5 ]] || {
  echo "Usage: install-userscript.sh <sha> <script-checksum> <metadata-checksum> <script> <metadata>" >&2
  exit 1
}

release_sha=$1
script_checksum=$2
metadata_checksum=$3
script_source=$4
metadata_source=$5

[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }
[[ "$script_checksum" =~ ^[0-9a-f]{64}$ && "$metadata_checksum" =~ ^[0-9a-f]{64}$ ]] || {
  echo "Invalid artifact checksum" >&2
  exit 1
}
[[ "$script_source" = "/tmp/wai-userscript-$release_sha.user.js" ]] || { echo "Invalid userscript path" >&2; exit 1; }
[[ "$metadata_source" = "/tmp/wai-userscript-$release_sha.meta.js" ]] || { echo "Invalid metadata path" >&2; exit 1; }
[[ -f "$script_source" && -f "$metadata_source" ]] || { echo "Userscript artifacts are missing" >&2; exit 1; }
printf '%s  %s\n' "$script_checksum" "$script_source" | sha256sum --check --status
printf '%s  %s\n' "$metadata_checksum" "$metadata_source" | sha256sum --check --status

docker volume inspect wai-caddy-data >/dev/null
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true \
  -e "WAI_RELEASE_SHA=$release_sha" \
  -e "WAI_SCRIPT_CHECKSUM=$script_checksum" \
  -e "WAI_METADATA_CHECKSUM=$metadata_checksum" \
  -v wai-caddy-data:/data \
  -v "$script_source:/incoming/userscript.user.js:ro" \
  -v "$metadata_source:/incoming/userscript.meta.js:ro" \
  --entrypoint sh caddy:2.10.2-alpine -eu -c '
    static_root=/data/static
    release_root="$static_root/releases"
    release_dir="$release_root/$WAI_RELEASE_SHA"
    incoming="$release_root/.incoming-$WAI_RELEASE_SHA-$$"
    next_link="$static_root/.current-$WAI_RELEASE_SHA-$$"
    cleanup() { rm -rf -- "$incoming"; rm -f -- "$next_link"; }
    trap cleanup EXIT
    mkdir -p "$release_root"
    if [ ! -d "$release_dir" ]; then
      mkdir "$incoming"
      cp /incoming/userscript.user.js "$incoming/waar-nazz-collector.user.js"
      cp /incoming/userscript.meta.js "$incoming/waar-nazz-collector.meta.js"
      chmod 0644 "$incoming/waar-nazz-collector.user.js" "$incoming/waar-nazz-collector.meta.js"
      printf "%s  %s\n" "$WAI_SCRIPT_CHECKSUM" "$incoming/waar-nazz-collector.user.js" | sha256sum -c - >/dev/null
      printf "%s  %s\n" "$WAI_METADATA_CHECKSUM" "$incoming/waar-nazz-collector.meta.js" | sha256sum -c - >/dev/null
      mv -- "$incoming" "$release_dir"
    else
      printf "%s  %s\n" "$WAI_SCRIPT_CHECKSUM" "$release_dir/waar-nazz-collector.user.js" | sha256sum -c - >/dev/null
      printf "%s  %s\n" "$WAI_METADATA_CHECKSUM" "$release_dir/waar-nazz-collector.meta.js" | sha256sum -c - >/dev/null
    fi
    ln -s "releases/$WAI_RELEASE_SHA" "$next_link"
    mv -Tf -- "$next_link" "$static_root/current"
    trap - EXIT
  '

rm -f -- "$script_source" "$metadata_source"
echo "Published WAI userscript $release_sha"
