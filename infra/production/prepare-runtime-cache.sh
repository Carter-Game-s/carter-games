#!/usr/bin/env bash
set -euo pipefail

release=$(realpath -e "${1:?Supply the release directory}")
revision=${2:?Supply the full revision}
[[ $revision =~ ^[0-9a-f]{40}$ ]] || exit 2
[[ $release == /opt/carter-games-production/releases/* ]] || exit 2

runtime=/var/lib/carter-games/next-cache
install -d -o carter-games -g carter-games -m 0750 "$runtime/images" "$runtime/$revision/routes"

link_cache() {
  local link=$1 target=$2
  if [[ -L $link ]]; then
    [[ $(readlink "$link") == "$target" ]] || {
      echo "Cache link points to an unexpected directory" >&2
      exit 1
    }
  elif [[ -e $link ]]; then
    echo "Existing cache directory requires inspection before migration" >&2
    exit 1
  else
    ln -s "$target" "$link"
  fi
}
link_cache "$release/.next/cache/images" "$runtime/images"
link_cache "$release/.next/server/route-cache" "$runtime/$revision/routes"
