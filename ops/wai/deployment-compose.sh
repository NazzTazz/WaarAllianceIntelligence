#!/bin/sh
# Sourced by deployment and its tests. Operator policy survives release checkouts.
wai_deployment_config() {
  wai_policy_file=${WAI_RUNTIME_CONFIG:-/opt/wai/activation.env}
  wai_use_policy=0
  if [ -f "$wai_policy_file" ]; then
    [ -r "$wai_policy_file" ] || { echo 'WAI runtime configuration is unreadable' >&2; return 1; }
    wai_use_policy=1
  elif [ -n "${WAI_RUNTIME_CONFIG:-}" ] ||
       [ -e "${WAI_SECRETS_DIR:-/opt/wai/secrets}/waartools_pseudo" ] ||
       [ -e "${WAI_SECRETS_DIR:-/opt/wai/secrets}/waartools_password" ]; then
    echo 'Persistent WAI runtime configuration is required before promotion' >&2
    return 1
  fi
}

wai_deployment_compose() (
  if [ "$wai_use_policy" = 1 ]; then
    # Compose interpolation normally prefers the caller environment. Policy must
    # instead come from the persistent file, including empty exclusion lists.
    unset WAI_ACTIVATION_ENABLED WAI_MEMBERSHIP_ENABLED WAI_MEMBERSHIP_TTL_SECONDS WAI_MEMBERSHIP_INTERVAL_SECONDS
    unset WAI_ADMIN_MODULE_ENTITLEMENTS
    unset WAI_WAARTOOLS_PLAYER_ID WAI_ACTIVATION_DENIED_ALLIANCES WAI_ACTIVATION_EXCLUDED_PLAYERS WAI_ACTIVATION_TRUST_PROXY_IPS
    unset WAI_ACTIVATION_LIMIT_PLAYER_MINUTE WAI_ACTIVATION_LIMIT_PLAYER_HOUR WAI_ACTIVATION_LIMIT_IP_HOUR WAI_ACTIVATION_LIMIT_CANDIDATE_HOUR WAI_ACTIVATION_LIMIT_GLOBAL_HOUR
    docker compose --env-file "$wai_policy_file" -f "$script_dir/compose.yaml" -f "$script_dir/compose.activation.yaml" "$@"
  else
    docker compose -f "$script_dir/compose.yaml" "$@"
  fi
)
