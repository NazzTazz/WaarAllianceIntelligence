#!/bin/sh

sim_load_runtime_env() {
  sim_runtime_script_dir=$1

  if [ -z "${SIM_IMAGE:-}" ]; then
    sim_runtime_release_file=${SIM_RELEASE_FILE:-"$sim_runtime_script_dir/../../.sim-release-sha"}
    [ -r "$sim_runtime_release_file" ] || {
      echo "Cannot infer SIM_IMAGE: unreadable $sim_runtime_release_file" >&2
      return 1
    }
    sim_runtime_release_sha=$(cat "$sim_runtime_release_file")
    case "$sim_runtime_release_sha" in
      *[!0-9a-f]*|'') echo "Invalid SIM release SHA" >&2; return 1 ;;
    esac
    [ "${#sim_runtime_release_sha}" -eq 40 ] || {
      echo "Invalid SIM release SHA" >&2
      return 1
    }
    SIM_IMAGE="waar-sim:$sim_runtime_release_sha"
    export SIM_IMAGE
  fi
}
