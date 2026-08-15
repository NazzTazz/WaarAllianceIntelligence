#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo "verify-after-reboot.sh must run as root" >&2; exit 1; }

current=/opt/wai/current
[[ -L "$current" ]] || { echo "$current is not an active release link" >&2; exit 1; }
release_sha=$(cat "$current/.wai-release-sha")
[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid active release SHA" >&2; exit 1; }
export WAI_API_IMAGE="wai-api:$release_sha"
export WAI_SIM_IMAGE="wai-sim:$release_sha"
export WAI_SECRETS_DIR=/opt/wai/secrets

compose_file="$current/ops/wai/compose.yaml"
for service in postgres api sim; do
  container=$(docker compose -f "$compose_file" ps -q "$service")
  [[ -n "$container" ]] || { echo "$service did not restart" >&2; exit 1; }
  for _ in {1..60}; do
    health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container")
    [[ "$health" == healthy ]] && break
    [[ "$health" == unhealthy ]] && { echo "$service is unhealthy" >&2; exit 1; }
    sleep 2
  done
  [[ "$health" == healthy ]] || { echo "$service did not become healthy" >&2; exit 1; }
  published=$(docker inspect --format '{{range $port, $bindings := .NetworkSettings.Ports}}{{range $bindings}}{{$port}}={{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$container")
  [[ -z "$published" ]] || { echo "$service unexpectedly publishes host ports: $published" >&2; exit 1; }
done

systemctl --quiet is-enabled wai-backup.timer
systemctl --quiet is-active wai-backup.timer
docker compose -f /opt/gateway/caddy/compose.yaml exec -T caddy caddy validate --config /etc/caddy/Caddyfile
"$current/ops/wai/diagnose.sh"
echo "Post-reboot verification completed for $release_sha"
