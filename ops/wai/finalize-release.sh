#!/usr/bin/env bash
set -Eeuo pipefail

: "${WAI_CANDIDATE_DOMAIN:?WAI_CANDIDATE_DOMAIN is required}"
: "${WAI_VPS_HOST:?WAI_VPS_HOST is required}"
: "${WAI_VPS_USER:?WAI_VPS_USER is required}"
: "${WAI_SSH_KEY_FILE:?WAI_SSH_KEY_FILE is required}"
: "${WAI_SSH_KNOWN_HOSTS_FILE:?WAI_SSH_KNOWN_HOSTS_FILE is required}"

[[ "$WAI_CANDIDATE_DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid candidate domain" >&2; exit 1; }
[[ "$WAI_VPS_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid VPS host" >&2; exit 1; }
[[ "$WAI_VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Invalid VPS user" >&2; exit 1; }
[[ -r "$WAI_SSH_KEY_FILE" && -r "$WAI_SSH_KNOWN_HOSTS_FILE" ]] || { echo "SSH files are unreadable" >&2; exit 1; }

port=${WAI_VPS_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535)) || { echo "Invalid VPS port" >&2; exit 1; }
remote="$WAI_VPS_USER@$WAI_VPS_HOST"
ssh_options=(-i "$WAI_SSH_KEY_FILE" -o BatchMode=yes -o ConnectTimeout=10 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$WAI_SSH_KNOWN_HOSTS_FILE")
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

ssh "${ssh_options[@]}" -p "$port" "$remote" \
  "sudo /bin/bash -s -- '$WAI_CANDIDATE_DOMAIN'" < "$script_dir/finalize-candidate.sh"

curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
  "https://$WAI_CANDIDATE_DOMAIN/health" >/dev/null
curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
  "https://$WAI_CANDIDATE_DOMAIN/ready" >/dev/null

if [[ ${WAI_REBOOT_VPS:-false} != true ]]; then
  echo "Candidate verified without reboot"
  exit 0
fi

echo "Requesting controlled VPS reboot"
set +e
ssh "${ssh_options[@]}" -p "$port" "$remote" 'sudo systemctl reboot'
reboot_status=$?
set -e
((reboot_status == 0 || reboot_status == 255)) || { echo "Unexpected reboot SSH status: $reboot_status" >&2; exit 1; }

went_down=false
for _ in {1..30}; do
  if ! ssh "${ssh_options[@]}" -p "$port" "$remote" true >/dev/null 2>&1; then
    went_down=true
    break
  fi
  sleep 2
done
[[ "$went_down" == true ]] || { echo "The VPS never became unavailable after reboot request" >&2; exit 1; }

for _ in {1..60}; do
  if ssh "${ssh_options[@]}" -p "$port" "$remote" 'sudo systemctl is-active --quiet docker' >/dev/null 2>&1; then
    ssh "${ssh_options[@]}" -p "$port" "$remote" 'sudo /bin/bash -s' < "$script_dir/verify-after-reboot.sh"
    curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
      "https://$WAI_CANDIDATE_DOMAIN/health" >/dev/null
    curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
      "https://$WAI_CANDIDATE_DOMAIN/ready" >/dev/null
    echo "Candidate survived the controlled reboot"
    exit 0
  fi
  sleep 5
done

echo "The VPS did not return before the verification timeout" >&2
exit 1
