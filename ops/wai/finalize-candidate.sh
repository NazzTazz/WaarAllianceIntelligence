#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo "finalize-candidate.sh must run as root" >&2; exit 1; }
[[ $# -eq 3 ]] || { echo "Usage: finalize-candidate.sh <api-domain> <simulator-domain> <static-domain>" >&2; exit 1; }

api_domain=$1
simulator_domain=$2
static_domain=$3
[[ "$api_domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid API domain" >&2; exit 1; }
[[ "$simulator_domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid simulator domain" >&2; exit 1; }
[[ "$static_domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid static domain" >&2; exit 1; }
[[ "$api_domain" != "$simulator_domain" ]] || { echo "API and simulator domains must differ" >&2; exit 1; }
[[ "$api_domain" != "$static_domain" && "$simulator_domain" != "$static_domain" ]] || {
  echo "API, simulator and static domains must differ" >&2
  exit 1
}

current=/opt/wai/current
caddy_root=${WAI_CADDY_ROOT:-/opt/gateway/caddy}
caddy_compose="$caddy_root/compose.yaml"
caddy_file="$caddy_root/Caddyfile"
caddy_template="$current/ops/wai/caddy-compose.yaml"
begin_marker='# BEGIN WAI CANDIDATE - managed by ops/wai/finalize-candidate.sh'
end_marker='# END WAI CANDIDATE'
timestamp=$(date -u +%Y%m%dT%H%M%SZ)
caddy_compose_backup=""
caddy_migrated=false

[[ -L "$current" ]] || { echo "$current is not an active release link" >&2; exit 1; }
. "$current/ops/wai/runtime-env.sh"
wai_load_runtime_env "$current/ops/wai"
[[ -x "$current/ops/wai/backup.sh" && -x "$current/ops/wai/restore-test.sh" ]] || {
  echo "The active release does not contain executable backup and restore scripts" >&2
  exit 1
}

[[ -f "$caddy_template" ]] || { echo "Missing versioned Caddy gateway template" >&2; exit 1; }
install -d -m 0750 -o root -g root "$caddy_root"

for gateway_path in "$caddy_compose" "$caddy_file"; do
  if [[ (-e "$gateway_path" || -L "$gateway_path") && ! -f "$gateway_path" ]]; then
    echo "Caddy gateway path is not a regular file: $gateway_path" >&2
    exit 1
  fi
done

if [[ ! -e "$caddy_compose" ]]; then
  install -m 0644 -o root -g root "$caddy_template" "$caddy_compose"
  if [[ -f "$caddy_file" ]]; then
    echo "Installed the missing versioned Caddy Compose file; preserved the existing Caddyfile"
  else
    echo "Installed the versioned Caddy Compose file"
  fi
fi

docker network inspect wai-edge >/dev/null
docker compose -f "$caddy_compose" config --services | grep -Fx 'caddy' >/dev/null || {
  echo "The Caddy Compose project has no caddy service" >&2
  exit 1
}
docker compose -f "$caddy_compose" config | grep 'wai-edge' >/dev/null || {
  echo "The Caddy Compose project is not persistently attached to wai-edge" >&2
  exit 1
}

if [[ ! -e "$caddy_file" ]]; then
  printf '%s\n' '# Candidate gateway managed from /opt/wai/current/ops/wai' > "$caddy_file"
  chmod 0644 "$caddy_file"
  echo "Created the missing Caddyfile after validating the existing Compose project"
fi

echo "Installing and exercising the encrypted local backup"
install -m 0644 "$current/ops/wai/systemd/wai-backup.service" /etc/systemd/system/
install -m 0644 "$current/ops/wai/systemd/wai-backup.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wai-backup.timer
systemctl start wai-backup.service
systemctl --quiet is-enabled wai-backup.timer
systemctl --quiet is-active wai-backup.timer

latest_backup=$(find /opt/backups/wai -maxdepth 1 -type f -name 'wai-*.dump.enc' -print | sort | tail -n 1)
[[ -n "$latest_backup" && -f "$latest_backup.sha256" ]] || { echo "No complete WAI backup found" >&2; exit 1; }
sha256sum --check --status "$latest_backup.sha256"

restore_database="wai_restore_${timestamp//[^0-9A-Za-z]/_}_$$"
compose_file="$current/ops/wai/compose.yaml"
cleanup_restore() {
  docker compose -f "$compose_file" exec -T -e WAI_RESTORE_DATABASE="$restore_database" postgres sh -c \
    'export PGPASSWORD=$(cat /run/secrets/postgres_password); dropdb --if-exists -U wai_migrator "$WAI_RESTORE_DATABASE"' \
    >/dev/null 2>&1 || true
}
trap cleanup_restore EXIT
WAI_RESTORE_FILE="$latest_backup" WAI_RESTORE_DATABASE="$restore_database" \
  "$current/ops/wai/restore-test.sh"
cleanup_restore
trap - EXIT

echo "Installing the managed Caddy routes for $api_domain, $simulator_domain and $static_domain"
begin_count=$(grep -Fxc "$begin_marker" "$caddy_file" || true)
end_count=$(grep -Fxc "$end_marker" "$caddy_file" || true)
[[ "$begin_count" -eq "$end_count" && "$begin_count" -le 1 ]] || {
  echo "Malformed managed WAI block in $caddy_file" >&2
  exit 1
}
if [[ "$begin_count" -eq 0 ]]; then
  for managed_domain in "$api_domain" "$simulator_domain" "$static_domain"; do
    if grep -Fq "$managed_domain" "$caddy_file"; then
      echo "$managed_domain already appears outside the managed WAI block" >&2
      exit 1
    fi
  done
fi

previous_caddy_running=false
caddy_container=$(docker compose -f "$caddy_compose" ps -q caddy)
if [[ -n "$caddy_container" && "$(docker inspect --format '{{.State.Running}}' "$caddy_container")" == true ]]; then
  previous_caddy_running=true
fi

caddy_backup="$caddy_root/Caddyfile.pre-wai-$timestamp"
caddy_temporary=$(mktemp "$caddy_root/.Caddyfile.wai.XXXXXX")
cp --preserve=mode,ownership -- "$caddy_file" "$caddy_backup"
cleanup_caddy() { rm -f -- "$caddy_temporary"; }
rollback_caddy() {
  if [[ "$caddy_migrated" == true ]]; then
    docker compose -f "$caddy_compose" stop caddy >/dev/null 2>&1 || true
    cp --preserve=mode,ownership -- "$caddy_compose_backup" "$caddy_compose"
  fi
  cp --preserve=mode,ownership -- "$caddy_backup" "$caddy_file"
  if [[ "$previous_caddy_running" == true ]]; then
    docker compose -f "$caddy_compose" up -d --force-recreate caddy >/dev/null 2>&1 || true
  else
    docker compose -f "$caddy_compose" stop caddy >/dev/null 2>&1 || true
  fi
}

gateway_supports_https() {
  local rendered_compose adapted_caddy
  rendered_compose=$(docker compose -f "$caddy_compose" config) || return 1
  printf '%s\n' "$rendered_compose" | grep -Eq 'published:[[:space:]]*"?443"?' || return 1
  adapted_caddy=$(docker compose -f "$caddy_compose" run --rm --no-deps --entrypoint caddy caddy \
    adapt --config /etc/caddy/Caddyfile 2>/dev/null) || return 1
  printf '%s\n' "$adapted_caddy" | grep -Eq '"listen":[[:space:]]*\[[[:space:]]*":443"' || return 1
}
trap cleanup_caddy EXIT

awk -v begin="$begin_marker" -v end="$end_marker" '
  $0 == begin { managed = 1; next }
  $0 == end { managed = 0; next }
  !managed { print }
  END { if (managed) exit 42 }
' "$caddy_file" > "$caddy_temporary"
cat >> "$caddy_temporary" <<EOF

$begin_marker
$api_domain {
  encode zstd gzip
  reverse_proxy wai-api:3000 {
    health_uri /ready
    health_interval 30s
    health_timeout 3s
  }
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy no-referrer
    -Server
  }
  log {
    output stdout
    format json
  }
}

$simulator_domain {
  encode zstd gzip
  reverse_proxy wai-sim:8080 {
    health_uri /
    health_interval 30s
    health_timeout 3s
  }
  @immutable path /assets/*
  header @immutable Cache-Control "public, max-age=31536000, immutable"
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy no-referrer
    Content-Security-Policy "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'"
    -Server
  }
  log {
    output stdout
    format json
  }
}

$static_domain {
  encode zstd gzip
  root * /data/static/current
  handle /wai/waar-wai-collector.meta.js {
    uri strip_prefix /wai
    header Content-Type "text/x-userscript-meta; charset=utf-8"
    header Cache-Control "no-cache"
    header Access-Control-Allow-Origin "*"
    file_server
  }
  handle /wai/waar-wai-collector.user.js {
    uri strip_prefix /wai
    header Content-Type "text/javascript; charset=utf-8"
    header Cache-Control "no-cache"
    header Access-Control-Allow-Origin "*"
    file_server
  }
  handle {
    respond 404
  }
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy no-referrer
    X-Robots-Tag "noindex, nofollow"
    -Server
  }
  log {
    output stdout
    format json
  }
}
$end_marker
EOF
chown --reference="$caddy_file" "$caddy_temporary"
chmod --reference="$caddy_file" "$caddy_temporary"
mv -- "$caddy_temporary" "$caddy_file"
trap - EXIT

if ! gateway_supports_https; then
  mapfile -t gateway_services < <(docker compose -f "$caddy_compose" config --services)
  unmanaged_caddy=$(awk -v begin="$begin_marker" -v end="$end_marker" '
    $0 == begin { managed = 1; next }
    $0 == end { managed = 0; next }
    !managed && $0 !~ /^[[:space:]]*($|#)/ { print }
    END { if (managed) exit 42 }
  ' "$caddy_file")

  if [[ "${#gateway_services[@]}" -ne 1 || "${gateway_services[0]:-}" != caddy || -n "$unmanaged_caddy" ]]; then
    rollback_caddy
    echo "The existing gateway does not provide HTTPS and contains unmanaged topology; refusing automatic migration" >&2
    exit 1
  fi

  caddy_compose_backup="$caddy_root/compose.yaml.pre-wai-$timestamp"
  cp --preserve=mode,ownership -- "$caddy_compose" "$caddy_compose_backup"
  caddy_migrated=true
  if ! docker compose -f "$caddy_compose" stop caddy; then
    rollback_caddy
    echo "Could not stop the legacy HTTP-only Caddy service" >&2
    exit 1
  fi
  if ! install -m 0644 -o root -g root "$caddy_template" "$caddy_compose"; then
    rollback_caddy
    echo "Could not install the canonical HTTPS gateway Compose file" >&2
    exit 1
  fi
  if ! gateway_supports_https; then
    rollback_caddy
    echo "The canonical gateway failed to expose and configure HTTPS; the previous Compose file was restored" >&2
    exit 1
  fi
  echo "Migrated the exclusive HTTP-only gateway to the canonical HTTPS Compose project"
fi

# Keep runtime and access logs independently of Docker's size-based rotation.
# Render after the legacy gateway check so our global block is not mistaken
# for pre-existing unmanaged topology. Preserve any existing global options.
if ! python3 "$current/ops/wai/render-caddy-log-retention.py" \
  < "$caddy_file" > "$caddy_temporary"; then
  cleanup_caddy
  rollback_caddy
  echo "Could not configure Caddy log retention; the previous configuration was restored" >&2
  exit 1
fi
cat "$caddy_temporary" > "$caddy_file"
cleanup_caddy

if ! docker compose -f "$caddy_compose" run --rm --no-deps --entrypoint caddy caddy \
  validate --config /etc/caddy/Caddyfile; then
  rollback_caddy
  echo "Caddy validation failed; the previous configuration was restored" >&2
  exit 1
fi
if ! docker compose -f "$caddy_compose" up -d --force-recreate caddy; then
  rollback_caddy
  echo "Caddy start failed; the previous configuration was restored" >&2
  exit 1
fi
caddy_ready=false
for _ in {1..30}; do
  if docker compose -f "$caddy_compose" exec -T caddy \
    wget -q -O /dev/null http://127.0.0.1:2019/config/; then
    caddy_ready=true
    break
  fi
  sleep 1
done
if [[ "$caddy_ready" != true ]]; then
  rollback_caddy
  echo "Recreated Caddy did not expose its active configuration; the previous configuration was restored" >&2
  exit 1
fi

echo "Candidate finalization completed"
echo "backup=$(basename -- "$latest_backup")"
echo "caddy_backup=$(basename -- "$caddy_backup")"
if [[ "$caddy_migrated" == true ]]; then
  echo "caddy_compose_backup=$(basename -- "$caddy_compose_backup")"
fi
