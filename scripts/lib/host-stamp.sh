# Shell function `host_stamp_mismatch`: whether the native host's source stamp is not this tree's.
# Source it: `. scripts/lib/host-stamp.sh`, then `host_stamp_mismatch <host-binary> <tree-root>`.
# Kind: lib
# Siblings: scripts/lib/common.vl is VL helpers for the ported scripts; this is one bash predicate
# over the stamp scripts/fetch-host.sh writes beside the host, shared by land-check, refresh and the gate.

# Returns 0 and prints `<stamp12> <tree12>` when `<host>.src-sha256` names other host sources than
# `<tree-root>/scripts/fetch-host.sh --hash` does: the host is stale for this tree. Returns 1 when
# they match, and when there is no stamp or no fetch-host.sh to judge by.
host_stamp_mismatch() {
  local host=$1 tree=$2 want have
  [ -e "$host.src-sha256" ] && [ -x "$tree/scripts/fetch-host.sh" ] || return 1
  want=$(cd "$tree" && bash scripts/fetch-host.sh --hash 2>/dev/null || true)
  have=$(tr -d '[:space:]' < "$host.src-sha256")
  [ -n "$want" ] && [ "$have" != "$want" ] || return 1
  echo "${have:0:12} ${want:0:12}"
}

# Prints the first line of `<log>` that says the host itself could not load or run a module (an
# `Error:` line, an unknown or unsupported import): the cause of a run that has only a backtrace to
# show. Returns 1 when there is none.
host_load_error() {
  grep -m1 -E '^Error: |unknown import|unsupported import|undefined import' "$1"
}
