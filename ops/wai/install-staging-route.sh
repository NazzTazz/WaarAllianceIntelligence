#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo 'Root required' >&2; exit 1; }
[[ $# -eq 1 && -f "$1" ]] || { echo 'Usage: install-staging-route.sh <release Caddyfile.staging>' >&2; exit 1; }
live=/opt/gateway/caddy/Caddyfile
[[ -f "$live" ]] || { echo 'Gateway Caddyfile missing' >&2; exit 1; }
if grep -Fq 'staging.waar-tools.fr' "$live"; then
  grep -Fq '# BEGIN WAI STAGING' "$live" || { echo 'Unmanaged staging route exists' >&2; exit 1; }
  exit 0
fi
candidate=$(mktemp /opt/gateway/caddy/.staging-candidate.XXXXXX)
backup=$(mktemp /opt/gateway/caddy/.staging-backup.XXXXXX)
cleanup() { rm -f -- "$candidate" "$backup"; }
trap cleanup EXIT
cp -- "$live" "$backup"
cat -- "$live" > "$candidate"
printf '\n# BEGIN WAI STAGING\n' >> "$candidate"
cat -- "$1" >> "$candidate"
printf '# END WAI STAGING\n' >> "$candidate"
docker run --rm --network none -v "$candidate:/etc/caddy/Caddyfile:ro" caddy:2.10.2-alpine caddy validate --config /etc/caddy/Caddyfile >/dev/null
# Caddy's bind mount points to this inode; preserve it while replacing content.
cat -- "$candidate" > "$live"
if ! docker exec wai-gateway-caddy-1 caddy reload --config /etc/caddy/Caddyfile; then
  cat -- "$backup" > "$live"
  docker exec wai-gateway-caddy-1 caddy reload --config /etc/caddy/Caddyfile || true
  exit 1
fi
echo 'Staging Caddy route installed'
