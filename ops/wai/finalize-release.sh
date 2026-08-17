#!/usr/bin/env bash
set -Eeuo pipefail

: "${WAI_CANDIDATE_DOMAIN:?WAI_CANDIDATE_DOMAIN is required}"
: "${WAI_SIMULATOR_DOMAIN:?WAI_SIMULATOR_DOMAIN is required}"
: "${WAI_STATIC_DOMAIN:?WAI_STATIC_DOMAIN is required}"
: "${WAI_VPS_HOST:?WAI_VPS_HOST is required}"
: "${WAI_VPS_USER:?WAI_VPS_USER is required}"
: "${WAI_SSH_KEY_FILE:?WAI_SSH_KEY_FILE is required}"
: "${WAI_SSH_KNOWN_HOSTS_FILE:?WAI_SSH_KNOWN_HOSTS_FILE is required}"

[[ "$WAI_CANDIDATE_DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid candidate domain" >&2; exit 1; }
[[ "$WAI_SIMULATOR_DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid simulator domain" >&2; exit 1; }
[[ "$WAI_STATIC_DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid static domain" >&2; exit 1; }
[[ "$WAI_CANDIDATE_DOMAIN" != "$WAI_SIMULATOR_DOMAIN" ]] || { echo "API and simulator domains must differ" >&2; exit 1; }
[[ "$WAI_CANDIDATE_DOMAIN" != "$WAI_STATIC_DOMAIN" && "$WAI_SIMULATOR_DOMAIN" != "$WAI_STATIC_DOMAIN" ]] || {
  echo "API, simulator and static domains must differ" >&2
  exit 1
}
[[ "$WAI_VPS_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid VPS host" >&2; exit 1; }
[[ "$WAI_VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Invalid VPS user" >&2; exit 1; }
[[ -r "$WAI_SSH_KEY_FILE" && -r "$WAI_SSH_KNOWN_HOSTS_FILE" ]] || { echo "SSH files are unreadable" >&2; exit 1; }

port=${WAI_VPS_PORT:-22}
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1 && port <= 65535)) || { echo "Invalid VPS port" >&2; exit 1; }
remote="$WAI_VPS_USER@$WAI_VPS_HOST"
ssh_options=(-i "$WAI_SSH_KEY_FILE" -o BatchMode=yes -o ConnectTimeout=10 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$WAI_SSH_KNOWN_HOSTS_FILE")
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

run_remote_root_script() {
  local local_script=$1
  local remote_argument=${2:-}
  local remote_argument_two=${3:-}
  local remote_argument_three=${4:-}
  local remote_command

  if [[ -n "$remote_argument_three" ]]; then
    remote_command="set -eu; script=\$(mktemp /tmp/wai-remote.XXXXXX); trap 'rm -f -- \"\$script\"' 0 1 2 15; cat > \"\$script\"; chmod 0600 \"\$script\"; sudo /bin/bash \"\$script\" '$remote_argument' '$remote_argument_two' '$remote_argument_three'"
  elif [[ -n "$remote_argument_two" ]]; then
    remote_command="set -eu; script=\$(mktemp /tmp/wai-remote.XXXXXX); trap 'rm -f -- \"\$script\"' 0 1 2 15; cat > \"\$script\"; chmod 0600 \"\$script\"; sudo /bin/bash \"\$script\" '$remote_argument' '$remote_argument_two'"
  elif [[ -n "$remote_argument" ]]; then
    remote_command="set -eu; script=\$(mktemp /tmp/wai-remote.XXXXXX); trap 'rm -f -- \"\$script\"' 0 1 2 15; cat > \"\$script\"; chmod 0600 \"\$script\"; sudo /bin/bash \"\$script\" '$remote_argument'"
  else
    remote_command="set -eu; script=\$(mktemp /tmp/wai-remote.XXXXXX); trap 'rm -f -- \"\$script\"' 0 1 2 15; cat > \"\$script\"; chmod 0600 \"\$script\"; sudo /bin/bash \"\$script\""
  fi

  ssh "${ssh_options[@]}" -p "$port" "$remote" "$remote_command" < "$local_script"
}

run_remote_root_script "$script_dir/finalize-candidate.sh" "$WAI_CANDIDATE_DOMAIN" "$WAI_SIMULATOR_DOMAIN" "$WAI_STATIC_DOMAIN"

curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
  "https://$WAI_CANDIDATE_DOMAIN/health" >/dev/null
curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
  "https://$WAI_CANDIDATE_DOMAIN/ready" >/dev/null
curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
  "https://$WAI_SIMULATOR_DOMAIN/" >/dev/null
static_status=$(curl --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
  --output /dev/null --write-out '%{http_code}' "https://$WAI_STATIC_DOMAIN/")
[[ "$static_status" = 404 ]] || { echo "Unexpected static root status: $static_status" >&2; exit 1; }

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
    run_remote_root_script "$script_dir/verify-after-reboot.sh"
    curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
      "https://$WAI_CANDIDATE_DOMAIN/health" >/dev/null
    curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
      "https://$WAI_CANDIDATE_DOMAIN/ready" >/dev/null
    curl --fail --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
      "https://$WAI_SIMULATOR_DOMAIN/" >/dev/null
    static_status=$(curl --silent --show-error --retry 24 --retry-all-errors --retry-delay 5 \
      --output /dev/null --write-out '%{http_code}' "https://$WAI_STATIC_DOMAIN/")
    [[ "$static_status" = 404 ]] || { echo "Unexpected static root status after reboot: $static_status" >&2; exit 1; }
    echo "Candidate survived the controlled reboot"
    exit 0
  fi
  sleep 5
done

echo "The VPS did not return before the verification timeout" >&2
exit 1
