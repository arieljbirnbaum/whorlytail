#!/bin/bash
# Keeps and puts back the files that install and the migration change, except packages and accounts.
#   snapshot.sh take SERVICE...    (also notes which of the services are active)
#   snapshot.sh put-back
#   snapshot.sh drop
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=../layout.sh
. "$(dirname "$0")/../layout.sh"

managed_paths() {
  local path
  {
    printf '%s\n' "${host_files[@]#* }" "${shared_units[@]}" "$proxy_dir" "$library_dir" "$(dirname "$shared_env")"
    printf '%s\n' "$library_dir"-* "$unit_dir/${instance_unit%.service}"*.service.d
  } | while IFS= read -r path; do
    [ ! -e "$path" ] || printf '%s\n' "$path"
  done
}

command=$1
shift
case $command in
  take)
    rm -rf "$snapshot_dir.new"
    install -d -o root -g root -m 0700 "$snapshot_dir.new"
    managed_paths | tar -P -cf "$snapshot_dir.new/before.tar" --files-from=-
    for service in "$@"; do
      ! systemctl is-active --quiet "$service" || printf '%s\n' "$service"
    done >"$snapshot_dir.new/active-services"
    : >"$snapshot_dir.new/moved-instances"
    # Complete on the disk before the first change, in case the power fails.
    sync
    mv -T "$snapshot_dir.new" "$snapshot_dir"
    sync
    ;;
  put-back)
    managed_paths | xargs -r -d '\n' rm -rf
    tar -P -xf "$snapshot_dir/before.tar"
    ;;
  drop)
    sync
    rm -rf "$snapshot_dir.old"
    mv -T "$snapshot_dir" "$snapshot_dir.old"
    rm -rf "$snapshot_dir.old"
    ;;
esac
