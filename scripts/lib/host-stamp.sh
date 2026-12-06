# Shell function `host_stamp_mismatch`: whether the native host's source stamp is not this tree's.
# Source it: `. scripts/lib/host-stamp.sh`, then `host_stamp_mismatch <host-binary> <tree-root>...`.
# Kind: lib
# Siblings: scripts/lib/common.vl is VL helpers for the ported scripts; this is one bash predicate
# over the stamp scripts/fetch-host.sh writes beside the host, shared by land-check, refresh and the gate.

# Returns 0 and prints `<stamp12> <tree12>` when `<host>.src-sha256` names the host sources of none of the
# given trees (each a directory holding scripts/fetch-host.sh): the host is stale. A host is fresh when it
# matches ANY tree, so a branch behind master and a host built from master both pass. Returns 1 when one
# matches, and when there is no stamp or no tree to judge by.
host_stamp_mismatch() {
  local host=$1 tree want have first=""
  shift
  [ -e "$host.src-sha256" ] || return 1
  have=$(tr -d '[:space:]' < "$host.src-sha256")
  for tree in "$@"; do
    [ -x "$tree/scripts/fetch-host.sh" ] || continue
    want=$(cd "$tree" && bash scripts/fetch-host.sh --hash 2>/dev/null || true)
    [ -n "$want" ] || continue
    [ "$have" != "$want" ] || return 1
    [ -n "$first" ] || first=$want
  done
  [ -n "$first" ] || return 1
  echo "${have:0:12} ${first:0:12}"
}

# Prints the first line of `<log>` that says the host itself could not load or run a module (an
# `Error:` line, an unknown or unsupported import): the cause of a run that has only a backtrace to
# show. Returns 1 when there is none.
host_load_error() {
  grep -m1 -E '^Error: |unknown import|unsupported import|undefined import' "$1"
}
