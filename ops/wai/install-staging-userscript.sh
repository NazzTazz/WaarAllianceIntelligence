#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo 'Root required' >&2; exit 1; }
[[ $# -eq 6 ]] || { echo 'Usage: install-staging-userscript.sh <sha> <build> <script-sha256> <meta-sha256> <script> <meta>' >&2; exit 1; }
release_sha=$1
build_number=$2
script_checksum=$3
metadata_checksum=$4
script_source=$5
metadata_source=$6
[[ "$release_sha" =~ ^[0-9a-f]{40}$ && "$build_number" =~ ^[0-9]+$ ]] || { echo 'Invalid release identifier' >&2; exit 1; }
[[ "$script_checksum" =~ ^[0-9a-f]{64}$ && "$metadata_checksum" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid artifact checksum' >&2; exit 1; }
[[ "$script_source" == "/tmp/wai-staging-$release_sha-$build_number.user.js" ]] || { echo 'Invalid script path' >&2; exit 1; }
[[ "$metadata_source" == "/tmp/wai-staging-$release_sha-$build_number.meta.js" ]] || { echo 'Invalid metadata path' >&2; exit 1; }
printf '%s  %s\n' "$script_checksum" "$script_source" | sha256sum --check --status
printf '%s  %s\n' "$metadata_checksum" "$metadata_source" | sha256sum --check --status
grep -Fq 'https://staging.waar-tools.fr/v1/' "$script_source"
! grep -Fq 'https://api.waar-tools.fr' "$script_source"
grep -Fq '@connect      staging.waar-tools.fr' "$metadata_source"

docker volume inspect wai-caddy-data >/dev/null
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true \
  -e "WAI_RELEASE_ID=$release_sha-$build_number" \
  -e "WAI_SCRIPT_CHECKSUM=$script_checksum" \
  -e "WAI_METADATA_CHECKSUM=$metadata_checksum" \
  -v wai-caddy-data:/data \
  -v "$script_source:/incoming/userscript.user.js:ro" \
  -v "$metadata_source:/incoming/userscript.meta.js:ro" \
  --entrypoint sh caddy:2.10.2-alpine -eu -c '
    static_root=/data/static/staging
    release_root="$static_root/releases"
    release_dir="$release_root/$WAI_RELEASE_ID"
    incoming="$release_root/.incoming-$WAI_RELEASE_ID-$$"
    next_link="$static_root/.current-$WAI_RELEASE_ID-$$"
    cleanup() { rm -rf -- "$incoming"; rm -f -- "$next_link"; }
    trap cleanup EXIT
    mkdir -p "$release_root"
    if [ ! -d "$release_dir" ]; then
      mkdir "$incoming"
      cp /incoming/userscript.user.js "$incoming/waar-wai-collector.user.js"
      cp /incoming/userscript.meta.js "$incoming/waar-wai-collector.meta.js"
      chmod 0644 "$incoming/waar-wai-collector.user.js" "$incoming/waar-wai-collector.meta.js"
      printf "%s  %s\n" "$WAI_SCRIPT_CHECKSUM" "$incoming/waar-wai-collector.user.js" | sha256sum -c - >/dev/null
      printf "%s  %s\n" "$WAI_METADATA_CHECKSUM" "$incoming/waar-wai-collector.meta.js" | sha256sum -c - >/dev/null
      mv -- "$incoming" "$release_dir"
    else
      printf "%s  %s\n" "$WAI_SCRIPT_CHECKSUM" "$release_dir/waar-wai-collector.user.js" | sha256sum -c - >/dev/null
      printf "%s  %s\n" "$WAI_METADATA_CHECKSUM" "$release_dir/waar-wai-collector.meta.js" | sha256sum -c - >/dev/null
    fi
    ln -s "releases/$WAI_RELEASE_ID" "$next_link"
    mv -Tf -- "$next_link" "$static_root/current"
    trap - EXIT
  '
rm -f -- "$script_source" "$metadata_source"
echo "Published staging userscript $release_sha-$build_number"
