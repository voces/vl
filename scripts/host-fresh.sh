#!/usr/bin/env bash
# Whether a host binary was built from this tree's host sources, so a tool that drives it can
# refuse a stale host by name instead of failing as if the compiler or the change were at fault.
# Kind: seed
# Siblings: scripts/fetch-host.sh installs the host and writes the stamp this reads.
#
#   scripts/host-fresh.sh [<vl>]   (default scripts/vl-host/target/release/vl; run from a checkout)
#
# The host's stamp is `<vl>.src-sha256`, which scripts/fetch-host.sh writes with the source hash it
# installed (downloaded or built). A stamp naming other sources than this tree's exits 1 with
# "stale host"; an unstamped host (a plain `cargo build`, or CI's cached binary) passes with a note.
set -uo pipefail
vl=${1:-scripts/vl-host/target/release/vl}
stamp="$vl.src-sha256"
if [ ! -f "$stamp" ]; then
  [ -n "${GITHUB_ACTIONS:-}" ] || echo "host-fresh: $vl has no source stamp; scripts/fetch-host.sh installs a stamped one" >&2
  exit 0
fi
want=$(bash "$(dirname "$0")/fetch-host.sh" --hash) || { echo "host-fresh: could not hash this tree's host sources" >&2; exit 0; }
have=$(cat "$stamp")
[ "$have" = "$want" ] && exit 0
echo "stale host: $vl was built from host sources ${have:0:12}, this tree's are ${want:0:12}; run scripts/fetch-host.sh" >&2
exit 1
