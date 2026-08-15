#!/bin/sh

wai_load_runtime_env() {
  wai_runtime_script_dir=$1

  if [ -z "${WAI_API_IMAGE:-}" ] || [ -z "${WAI_SIM_IMAGE:-}" ]; then
    wai_runtime_release_file=${WAI_RELEASE_FILE:-"$wai_runtime_script_dir/../../.wai-release-sha"}
    [ -r "$wai_runtime_release_file" ] || {
      echo "Cannot infer immutable images: unreadable $wai_runtime_release_file" >&2
      return 1
    }
    wai_runtime_release_sha=$(cat "$wai_runtime_release_file")
    case "$wai_runtime_release_sha" in
      *[!0-9a-f]*|'') echo "Invalid WAI release SHA" >&2; return 1 ;;
    esac
    [ "${#wai_runtime_release_sha}" -eq 40 ] || {
      echo "Invalid WAI release SHA" >&2
      return 1
    }
    WAI_API_IMAGE=${WAI_API_IMAGE:-"wai-api:$wai_runtime_release_sha"}
    WAI_SIM_IMAGE=${WAI_SIM_IMAGE:-"wai-sim:$wai_runtime_release_sha"}
    export WAI_API_IMAGE WAI_SIM_IMAGE
  fi

  WAI_SECRETS_DIR=${WAI_SECRETS_DIR:-/opt/wai/secrets}
  export WAI_SECRETS_DIR
}
