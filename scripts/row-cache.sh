#!/usr/bin/env bash
# Runs one gate row through a read-set cache; used by `gate.sh --fast` only (the full gate and CI run cold).
# Kind: ci
# Siblings: scripts/ci-proof.sh lists the rows CI proves, and scripts/compile-cache-stats.sh reads the compile cache; this
# one caches a gate row's whole result, keyed on the files its trace read, and only for `gate.sh --fast`.
#
#   scripts/row-cache.sh <row name> -- <command...>
#
# A cold run is traced (`strace -f`, seccomp-filtered to file syscalls). The trace names every path the
# row's process tree opened, stat'ed, listed or executed, and a passing row stores a signature of that set
# beside a key of the seed, the host, the tool versions, the command and the environment. A later run with
# the same key replays the stored result when the signature still holds, and otherwise runs cold and
# stores a new one. The signature is the content hash of every repo file read, the entry list of every
# directory listed, the absence of every path probed, and (size, mtime) of toolchain files (node_modules,
# the host's target/, .git, files outside the repo; the seed in build/ is content-hashed). A path the row opened for writing is an
# intermediate and is left out; a row that writes a tracked file, a path the trace cannot spell, or a
# file modified while it ran is not stored. No strace, or no ptrace permission: the row runs plain.
#
# Env: ROW_CACHE=0 disables; ROW_CACHE_DIR (default ~/.cache/vl/gate-rows); ROW_CACHE_SALT mixes into the
# key (gate.sh passes its own hash, since it defines the commands); ROW_CACHE_VERBOSE=1 names the first
# changed inputs on a miss. A shell script because it wraps strace, sha256sum and the row's own command.
set -u
name="$1"; shift; [ "${1:-}" = -- ] && shift
[ "$#" -gt 0 ] || { echo "usage: row-cache.sh <row name> -- <command...>" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$ROOT"
plain() { exec "$@"; }
[ "${ROW_CACHE:-1}" = 0 ] && plain "$@"
command -v strace >/dev/null && command -v sha256sum >/dev/null || plain "$@"
pre=$(strace -qq -o /dev/null -e trace=openat true 2>&1) || { echo "row-cache: strace cannot trace here ($pre); running $name plain" >&2; plain "$@"; }

CACHE="${ROW_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/vl/gate-rows}"
VL="${VL:-$ROOT/scripts/vl-host/target/release/vl}"
SEED="${SEED:-$ROOT/build/vl-compiler.wasm}"
sha() { sha256sum | cut -c1-64; }
file_sha() { [ -r "$1" ] && sha256sum < "$1" | cut -c1-64 || echo none; }

# The key: everything that is an input and is not a file the trace can see.
key=$({
  printf 'row=%s\nroot=%s\nsalt=%s\n' "$name" "$ROOT" "${ROW_CACHE_SALT:-}"
  printf 'cmd=%s\n' "$(printf '%q ' "$@")"
  printf 'seed=%s\nhost=%s\n' "$(file_sha "$SEED")" "$(file_sha "$VL")"
  printf 'deno=%s\nnode=%s\n' "$(deno --version 2>/dev/null | head -1)" "$(node -v 2>/dev/null)"
  env | grep -E '^(VL_|GATE_|SELFHOST_|JOBS=|DENO|NODE_|LC_|LANG=|TZ=|SEED=|BENCH_|CI=)' | grep -v '^VL_TMP=' | LC_ALL=C sort
} | sha)
dir="$CACHE/$key"; mkdir -p "$CACHE"

# The directory prefixes the trace skips: scratch, the kernel's views, and the caches that derive from
# the key's own inputs (compiled forms of the seed, the deno transpile cache). Paths inside the repo are never skipped, except the seed's identity stamp (build/*.key, a stat of the seed file, covered by the seed hash in the key).
SKIP_RE="^(/proc|/dev|/sys|/run|/tmp|${TMPDIR:-/tmp}|$CACHE|$HOME/.cache|$HOME/.deno|$HOME/.npm)(/|\$)"

# split <paths> into the three NUL lists (repo content, toolchain stat, directory listings).
split_sets() {
  local reads="$1" lists="$2" w="$3"
  awk -v root="$ROOT"  \
    'BEGIN { RS = "\n" } {
       p = $0
       if (index(p, root "/") == 1 && p !~ "^" root "/(node_modules|scripts/vl-host/target|[.]git)(/|$)") printf "%s%c", p, 0 > (w "/repo.0")
       else printf "%s%c", p, 0 > (w "/tool.0")
     }' w="$w" "$reads"
  awk -v w="$w" '{ printf "%s%c", $0, 0 > (w "/lists.0") }' "$lists"
  : > /dev/null
}
# sig_of <dir holding reads.txt and lists.txt>: the deterministic signature text on stdout.
sig_of() {
  local d="$1"
  : > "$d/repo.0"; : > "$d/tool.0"; : > "$d/lists.0"
  split_sets "$d/reads.txt" "$d/lists.txt" "$d"
  { xargs -0 -r sha256sum < "$d/repo.0" 2>&1
    xargs -0 -r stat -L -c "%n|%F|%s|%Y" < "$d/tool.0" 2>&1 | awk -F"|" '$2 == "directory" { print $1 "|" $2; next } { print }'
    xargs -0 -r sh -c 'find "$@" -mindepth 1 -maxdepth 1 -printf "%p\n"' _ < "$d/lists.0" 2>&1 | LC_ALL=C sort
  }
}

if [ -s "$dir/sig.txt" ] && [ -s "$dir/reads.txt" ]; then
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/row-cache.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
  cp "$dir/reads.txt" "$tmp/reads.txt"; cp "$dir/lists.txt" "$tmp/lists.txt"
  if sig_of "$tmp" > "$tmp/sig.txt" 2>/dev/null && cmp -s "$tmp/sig.txt" "$dir/sig.txt"; then
    echo "row-cache: HIT $name (passed $(cat "$dir/when"); $(wc -l < "$dir/reads.txt") paths unchanged)"
    cat "$dir/out.txt" 2>/dev/null
    exit 0
  fi
  show=4; [ -n "${ROW_CACHE_VERBOSE:-}" ] && show=20
  echo "row-cache: miss $name (an input changed)"
  diff "$dir/sig.txt" "$tmp/sig.txt" | grep '^[<>]' | head -"$show" | sed 's/^/row-cache:   /' | cut -c1-200
  rm -rf "$tmp"; trap - EXIT
else
  echo "row-cache: miss $name (no entry)"
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/row-cache.XXXXXX"); trap 'rm -rf "$work"' EXIT
mkfifo "$work/fifo"
read -r -d '' AWKPROG <<'AWK'
function norm(p,   n, a, i, out, k, s) {
  n = split(p, a, "/"); k = 0
  for (i = 1; i <= n; i++) {
    if (a[i] == "" || a[i] == ".") continue
    if (a[i] == "..") { if (k > 0) k--; continue }
    s[++k] = a[i]
  }
  out = ""
  for (i = 1; i <= k; i++) out = out "/" s[i]
  return out == "" ? "/" : out
}
function absof(pid, dirfd, p,   base) {
  if (substr(p, 1, 1) == "/") return norm(p)
  base = (dirfd == "AT_FDCWD" || dirfd == "") ? ((pid in cwd) ? cwd[pid] : root) : dirfd
  return norm(base "/" p)
}
function emit(kind, p) { if (!((kind SUBSEP p) in seen)) { seen[kind SUBSEP p] = 1; print kind "\t" p } }
# first-argument directory: "AT_FDCWD", or N<path> (strace -y), else "".
function dirfdof(args,   m) {
  if (args ~ /^AT_FDCWD/) return "AT_FDCWD"
  if (match(args, /^[0-9]+<[^>]*>/)) { m = substr(args, RSTART, RLENGTH); sub(/^[0-9]+</, "", m); sub(/>$/, "", m); return m }
  return ""
}
# strace's C escapes in a quoted string: \\ \" \n \t and \ooo (octal byte); "" with BADFLAG set on anything else.
function unesc(s,   out, i, n, c, o, d) {
  out = ""; n = length(s); badesc = 0
  for (i = 1; i <= n; i++) {
    c = substr(s, i, 1)
    if (c != "\\") { out = out c; continue }
    i++; c = substr(s, i, 1)
    if (c == "\\" || c == "\"") out = out c
    else if (c == "t") out = out "\t"
    else if (c == "n") { badesc = 1; return "" }
    else if (c ~ /[0-7]/) {
      o = 0; d = 0
      while (d < 3 && substr(s, i, 1) ~ /[0-7]/) { o = o * 8 + substr(s, i, 1); i++; d++ }
      i--; out = out sprintf("%c", o)
    } else { badesc = 1; return "" }
  }
  return out
}
# the quoted strings of an argument list, in order; sets nstr and str[]; BAD on a cut, an unknown escape or a newline.
function strings(args, max,   rest, s) {
  nstr = 0; rest = args
  while (nstr < max && match(rest, /"([^"\\]|\\.)*"(\.\.\.)?/)) {
    s = substr(rest, RSTART, RLENGTH); rest = substr(rest, RSTART + RLENGTH)
    if (s ~ /\.\.\.$/) { print "BAD\t" s; str[++nstr] = ""; continue }
    u = unesc(substr(s, 2, length(s) - 2))
    if (badesc) { print "BAD\t" s; str[++nstr] = ""; continue }
    str[++nstr] = u
  }
}
{
  pid = $1; rest = $0; sub(/^[0-9]+ +/, "", rest)
  if (rest ~ /^<\.\.\. [a-z_0-9]+ resumed>/) {
    nm = rest; sub(/^<\.\.\. /, "", nm); sub(/ resumed>.*/, "", nm)
    if (nm ~ /^(clone|clone3|fork|vfork)$/ && match(rest, / = [0-9]+/)) cwd[substr(rest, RSTART + 3, RLENGTH - 3) + 0] = (pid in cwd) ? cwd[pid] : root
    else if (nm == "chdir" && (pid in pend) && rest ~ / = 0/) { cwd[pid] = pend[pid] }
    delete pend[pid]
    next
  }
  i = index(rest, "("); if (i == 0) next
  nm = substr(rest, 1, i - 1); if (nm !~ /^[a-z_0-9]+$/) next
  args = substr(rest, i + 1)
  if (nm ~ /^(clone|clone3|fork|vfork)$/) { if (match(args, / = [0-9]+$/)) cwd[substr(args, RSTART + 3, RLENGTH - 3) + 0] = (pid in cwd) ? cwd[pid] : root; next }
  if (nm == "fchdir") { d = dirfdof(args); if (d != "") cwd[pid] = d; next }
  if (nm == "chdir") { strings(args, 1); if (nstr >= 1) { p = absof(pid, "AT_FDCWD", str[1]); if (args ~ / = 0$/) cwd[pid] = p; else pend[pid] = p; emit("R", p) }; next }
  if (nm ~ /^getdents(64)?$/) { d = dirfdof(args); if (d != "") emit("L", norm(d)); next }
  if (nm ~ /^(openat|open|openat2|creat)$/) {
    isat = (nm == "openat" || nm == "openat2"); fd = isat ? dirfdof(args) : "AT_FDCWD"
    strings(args, 1); if (nstr < 1 || str[1] == "") next
    p = absof(pid, fd, str[1]); tail = args; gsub(/"([^"\\]|\\.)*"/, "", tail)
    if (nm == "creat" || tail ~ /O_WRONLY|O_RDWR|O_CREAT|O_TRUNC|O_TMPFILE/) emit("W", p); else emit("R", p)
    next
  }
  if (nm ~ /^(stat|lstat|access|readlink|execve|newfstatat|statx|faccessat|faccessat2|readlinkat|execveat|statfs)$/) {
    isat = (nm ~ /(at|at2|statx)$/ && nm != "stat" && nm != "lstat"); fd = isat ? dirfdof(args) : "AT_FDCWD"
    strings(args, 1); if (nstr < 1 || str[1] == "") next
    emit("R", absof(pid, fd, str[1])); next
  }
  if (nm ~ /^(mkdir|mkdirat|rmdir|unlink|unlinkat|rename|renameat|renameat2|symlink|symlinkat|link|linkat|truncate|chmod|fchmodat|utimensat)$/) {
    isat = (nm ~ /at/); fd = isat ? dirfdof(args) : "AT_FDCWD"
    strings(args, 2); for (j = 1; j <= nstr; j++) if (str[j] != "") emit("W", absof(pid, fd, str[j]))
    next
  }
}
AWK
LC_ALL=C awk -v root="$ROOT" "$AWKPROG" < "$work/fifo" > "$work/raw.txt" &
apid=$!
t0=$(date +%s.%N)
strace -f -qq -y -s 4096 --seccomp-bpf -o "$work/fifo" \
  -e trace=openat,open,openat2,creat,stat,lstat,newfstatat,statx,access,faccessat,faccessat2,readlink,readlinkat,statfs,execve,execveat,getdents,getdents64,chdir,fchdir,clone,clone3,fork,vfork,mkdir,mkdirat,rmdir,unlink,unlinkat,rename,renameat,renameat2,symlink,symlinkat,link,linkat,truncate,chmod,fchmodat,utimensat \
  "$@" > "$work/out.txt" 2>&1
rc=$?
wait "$apid"
cat "$work/out.txt"
[ "$rc" = 0 ] || exit "$rc"

# A passing row: store its read set unless something makes it unsound.
refuse() { echo "row-cache: not stored ($1)"; exit 0; }
grep -q '^BAD' "$work/raw.txt" && refuse "a path the trace cannot spell: $(grep -m1 '^BAD' "$work/raw.txt" | cut -c1-80)"
LC_ALL=C sort -u "$work/raw.txt" > "$work/raw.sorted"
awk -F'\t' '$1 == "W" { print $2 }' "$work/raw.sorted" | LC_ALL=C sort -u > "$work/writes.txt"
awk -F'\t' '$1 == "R" || $1 == "L" { print $2 }' "$work/raw.sorted" | LC_ALL=C sort -u > "$work/all.txt"
awk -F'\t' '$1 == "L" { print $2 }' "$work/raw.sorted" | LC_ALL=C sort -u > "$work/lists.all"
git ls-files -z | tr '\0' '\n' | sed "s|^|$ROOT/|" | LC_ALL=C sort > "$work/tracked.txt"
tw=$(LC_ALL=C comm -12 "$work/writes.txt" "$work/tracked.txt" | head -1)
[ -z "$tw" ] || refuse "the row writes a tracked file: $tw"
# Paths to sign: read or listed, not written by the row, not scratch.
LC_ALL=C comm -23 "$work/all.txt" "$work/writes.txt" | awk -v root="$ROOT/" -v re="$SKIP_RE" 'index($0, root) == 1 { print ($0 ~ "[.]key$" && index($0, root "build/") == 1) ? "" : $0; next } $0 !~ re' | grep -v '^$' > "$work/reads.txt"
LC_ALL=C comm -12 "$work/lists.all" "$work/reads.txt" > "$work/lists.txt"
# A tracked source modified after the row started was not the version it read.
newer=$(xargs -d '\n' -r find -L -maxdepth 0 -type f -newermt "@$t0" < "$work/reads.txt" 2>/dev/null | grep -v "^$ROOT/\(node_modules\|build\|scripts/vl-host/target\|\.git\)/" | head -1)
[ -z "$newer" ] || refuse "changed while the row ran: $newer"
sig_of "$work" > "$work/sig.txt" 2>/dev/null
rm -rf "$dir.new"; mkdir -p "$dir.new"
cp "$work/reads.txt" "$work/lists.txt" "$work/sig.txt" "$dir.new/"
tail -n 30 "$work/out.txt" > "$dir.new/out.txt"
date -u +%FT%TZ > "$dir.new/when"
rm -rf "$dir"; mv "$dir.new" "$dir"
echo "row-cache: stored $name ($(wc -l < "$work/reads.txt") paths)"
exit 0
