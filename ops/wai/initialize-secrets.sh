#!/usr/bin/env bash
set -Eeuo pipefail

secret_dir=${WAI_SECRETS_DIR:-/opt/wai/secrets}
required=(postgres_password app_password database_url)
present=0

install -d -m 0700 "$secret_dir"
for name in "${required[@]}"; do
  [[ -e "$secret_dir/$name" ]] && ((present += 1))
done

if ((present != 0 && present != ${#required[@]})); then
  echo "Incomplete WAI database secret set in $secret_dir" >&2
  exit 1
fi

if ((present == 0)); then
  temporary=$(mktemp -d "$secret_dir/.bootstrap.XXXXXX")
  cleanup() { rm -rf -- "$temporary"; }
  trap cleanup EXIT
  umask 0077

  postgres_password=$(openssl rand -hex 32)
  app_password=$(openssl rand -hex 32)
  printf '%s' "$postgres_password" > "$temporary/postgres_password"
  printf '%s' "$app_password" > "$temporary/app_password"
  printf 'postgresql://wai_api:%s@postgres:5432/wai' "$app_password" > "$temporary/database_url"
  chmod 0644 "$temporary/postgres_password" "$temporary/app_password" "$temporary/database_url"

  for name in "${required[@]}"; do
    mv -- "$temporary/$name" "$secret_dir/$name"
  done
  unset postgres_password app_password
fi

for name in "${required[@]}"; do
  [[ -s "$secret_dir/$name" ]] || { echo "Empty WAI secret: $name" >&2; exit 1; }
done
chmod 0644 "$secret_dir/postgres_password" "$secret_dir/app_password" "$secret_dir/database_url"

if [[ ! -e "$secret_dir/backup_passphrase" ]]; then
  umask 0077
  openssl rand -hex 32 > "$secret_dir/backup_passphrase"
fi
[[ -s "$secret_dir/backup_passphrase" ]] || { echo "Empty WAI backup passphrase" >&2; exit 1; }
chmod 0600 "$secret_dir/backup_passphrase"
