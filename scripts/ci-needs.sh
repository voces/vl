#!/usr/bin/env bash
# Whether a pull request's changed paths reach a CI job: prints `true` or `false`.
# Kind: ci
#
#   git diff --name-only <base>...<head> | scripts/ci-needs.sh <job>
#
# Each job lists what makes it NEEDED: the compiler, std and host, the scripts that build or warm
# the seed it runs, CI's own definition, and the job's own inputs. Any changed path matching that
# list prints `true`. It fails closed: an empty or unreadable change list reaches every job, and so does
# any change to std, the host, the seed's scripts or ci.yml; only a path outside a job's list (a doc, a
# tool no job runs) skips it. ci.yml runs the job's steps only on `true`, and the job stays green
# either way, so CI's inherit and tree verdicts still see it.
#
# The files of `$new` are built into the compiler with both cores alone (compiler/entry_tooling.vl), so
# they leave the seed byte for byte as it is, and reach only the jobs that build that compiler.
# tests/vl-scripts/ci_needs.test.vl holds them out of compiler/entry.vl's imports.
#
#   l2, engine, cost, corpus   ci-cost part 2, engine parity, ci-cost part 1, checks-suites
#   today   every check of today's compiler alone: all but a change to `$new`, docs and the new core's own tests.
#           The saved IR units (compiler/ir_unit_store.vl), which only the tooling compiler has, use core/digest.vl.
#   core    the checks of the new core
#   host, floor   ci-embed-seed's two builds; neither reads the compiler
set -euo pipefail
job=${1:?usage: scripts/ci-needs.sh <job> < changed-paths}
new='^compiler/(core/|core_(ask|build|listing)\.vl$|entry_tooling\.vl$)'
shared='^(compiler/|std/|scripts/vl-host/|scripts/lib/|scripts/ci-needs\.sh$|scripts/(refresh-compiler|fetch-binaryen|fetch-seed|warm-seed|fixpoint-seed|seed-cache-trim)\.sh$|scripts/optimize-seed\.vl$|\.github/workflows/ci\.yml$|\.github/actions/|package(-lock)?\.json$|tests/support/)'
paths=$(cat); none=0
[ -n "$paths" ] || none=1
old=$(printf '%s\n' "$paths" | grep -Ev "$new" || true)
case "$job" in
  l2) paths=$old; own='^(scripts/self-compile|scripts/heap-headroom\.vl$|scripts/alloc-census\.vl$)' ;;
  engine) paths=$old; own='^(tests/cases/|scripts/engine-parity|tests/vl/engine\.test\.vl$|tests/fixtures/engine/|tests/node/engine_shim_rmtree\.ts$)' ;;
  cost) paths=$old; own='^(scripts/plumb-shape|tests/vl-scaling/)' ;;
  corpus) paths=$old; own='^(tests/cases/|tests/vl-oracle/)' ;;
  today) paths=$(printf '%s\n' "$paths" | grep -Fx compiler/core/digest.vl || true; printf '%s\n' "$old" | grep -Ev '^(docs/|[^/]*\.md$|tests/vl/core/|scripts/both-cores/)' || true); own='.' ;;
  core) own='^(tests/(cases|node|vl)/|bench/|docs/(spec|guide)/|lsp/src/|scripts/(both-cores|new-core-fixpoint|build-new-core|gate)|runtime/)' ;;
  host) shared='^(scripts/vl-host/|scripts/fetch-seed\.sh$|\.github/workflows/ci\.yml$)'; own=$shared ;;
  floor) shared='^(scripts/build-binary\.sh|\.github/workflows/release\.yml|scripts/vl-host/Cargo\.(toml|lock))$'; own=$shared ;;
  *) echo "ci-needs: unknown job $job" >&2; exit 2 ;;
esac
# `grep -q` stops at its first match, and a `printf` still writing into it would fail the pipeline.
if [ "$none" = 1 ] || grep -Eq "$shared|$own" <<< "$paths"; then echo true; else echo false; fi
