#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
. "$script_dir/runtime-env.sh"
wai_load_runtime_env "$script_dir"

compose_file="$script_dir/compose.yaml"
backup_dir=${WAI_BACKUP_DIR:-/opt/backups/wai}
passphrase_file=${WAI_BACKUP_PASSPHRASE_FILE:-/opt/wai/secrets/backup_passphrase}
retention_days=${WAI_BACKUP_RETENTION_DAYS:-14}
timestamp=$(date -u +%Y%m%dT%H%M%SZ)
target="$backup_dir/wai-$timestamp.dump.enc"
temporary="$target.partial"

[ -r "$passphrase_file" ] || { echo "Unreadable backup passphrase: $passphrase_file" >&2; exit 1; }
install -d -m 0700 "$backup_dir"
trap 'rm -f "$temporary"' EXIT INT TERM

docker compose -f "$compose_file" exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec pg_dump -Fc --exclude-table-data=wai_internal.client_ip_daily -U wai_migrator -d wai' \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$passphrase_file" -out "$temporary"
mv "$temporary" "$target"
sha256sum "$target" > "$target.sha256"
find "$backup_dir" -type f \( -name 'wai-*.dump.enc' -o -name 'wai-*.dump.enc.sha256' \) -mtime "+$retention_days" -delete

if [ -n "${WAI_BACKUP_REMOTE:-}" ]; then
  command -v rclone >/dev/null 2>&1 || { echo "WAI_BACKUP_REMOTE requires rclone" >&2; exit 1; }
  rclone copyto "$target" "$WAI_BACKUP_REMOTE/$(basename -- "$target")"
  rclone copyto "$target.sha256" "$WAI_BACKUP_REMOTE/$(basename -- "$target.sha256")"
fi
echo "$target"
