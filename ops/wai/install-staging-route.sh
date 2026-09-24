#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo 'Root required' >&2; exit 1; }
[[ $# -eq 1 && -f "$1" ]] || { echo 'Usage: install-staging-route.sh <release Caddyfile.staging>' >&2; exit 1; }
live=/opt/gateway/caddy/Caddyfile
[[ -f "$live" ]] || { echo 'Gateway Caddyfile missing' >&2; exit 1; }
begin_count=$(grep -Fc '# BEGIN WAI STAGING' "$live" || true)
end_count=$(grep -Fc '# END WAI STAGING' "$live" || true)
[[ "$begin_count" == "$end_count" && "$begin_count" -le 1 ]] || { echo 'Invalid staging route markers' >&2; exit 1; }
if [[ "$begin_count" == 1 ]]; then
  begin_line=$(grep -nF '# BEGIN WAI STAGING' "$live" | cut -d: -f1)
  end_line=$(grep -nF '# END WAI STAGING' "$live" | cut -d: -f1)
  ((begin_line < end_line)) || { echo 'Invalid staging route marker order' >&2; exit 1; }
  existing=$(sed -n '/^# BEGIN WAI STAGING$/,/^# END WAI STAGING$/p' "$live" | sed '1d;$d')
  [[ "$existing" != "$(cat -- "$1")" ]] || { echo 'Staging Caddy route unchanged'; exit 0; }
fi
candidate=$(mktemp /opt/gateway/caddy/.staging-candidate.XXXXXX)
backup=$(mktemp /opt/gateway/caddy/.staging-backup.XXXXXX)
cleanup() { rm -f -- "$candidate" "$backup"; }
trap cleanup EXIT
cp -- "$live" "$backup"
if [[ "$begin_count" == 1 ]]; then
  awk '$0 == "# BEGIN WAI STAGING" { inside=1; next } $0 == "# END WAI STAGING" { inside=0; next } !inside { print }' "$live" > "$candidate"
else
  cat -- "$live" > "$candidate"
fi
! grep -Fq 'staging.waar-tools.fr' "$candidate" || { echo 'Unmanaged staging route exists' >&2; exit 1; }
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
