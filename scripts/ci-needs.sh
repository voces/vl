#!/usr/bin/env bash
# Whether a pull request's changed paths reach a CI job or the PR sweep: prints `true` or `false`.
# Kind: ci
#
#   git diff --name-only <base>...<head> | scripts/ci-needs.sh <job>
#
# Each job lists what makes it NEEDED: the compiler, std and host, the scripts that build or warm
# the seed it runs, CI's own definition, and the job's own inputs. Any changed path matching that
# list prints `true`. It fails closed to every job: an empty or unreadable change list, and any
# change to the compiler, std, host, the seed's scripts or ci.yml, reaches every job; only a path
# outside every job's list (a doc, a tool no job runs) skips. ci.yml runs the job's steps only on
# `true`, and the job stays green either way, so CI's inherit and tree verdicts still see it.
set -euo pipefail
job=${1:?usage: scripts/ci-needs.sh <l2|engine|release|sweep> < changed-paths}
shared='^(compiler/|std/|scripts/vl-host/|scripts/lib/|scripts/ci-needs\.sh$|scripts/(refresh-compiler|optimize-seed|fetch-binaryen|fetch-seed|warm-seed|fixpoint-seed|seed-cache-trim)\.sh$|\.github/workflows/ci\.yml$|\.github/actions/|deno\.(json|lock)$|\.dvmrc$|package(-lock)?\.json$|tests/support/)'
case "$job" in
  l2) own='^(scripts/self-compile|scripts/alloc-census\.ts$)' ;;
  engine) own='^(tests/cases/|scripts/engine-parity|tests/vl/engine\.test\.vl$|tests/fixtures/engine/|tests/node/engine_shim_rmtree\.ts$)' ;;
  release) own='^(tests/selfhost_native_(opt|release)|tests/vl_(buffer_view_bounds|getter_body|closure_lift)_shape_test\.ts$|tests/fixtures/|tests/cases/|scripts/ci-shard\.sh$)' ;;
  sweep) own='^(\.github/workflows/sweep\.yml$|tests/cases/|tests/vl-heavy/|tests/node/|tests/vl-scripts/capability_matrix\.test\.vl$|scripts/(sweep|matrix-select|capability-|silent-sweep/|oracle/|shared-instance-diff|row-fit|fnrep|tooling-surface|registration-census|vl-test\.sh)|docs/internals/inventory)' ;;
  *) echo "ci-needs: unknown job $job" >&2; exit 2 ;;
esac
paths=$(cat)
if [ -z "$paths" ] || printf '%s\n' "$paths" | grep -Eq "$shared|$own"; then echo true; else echo false; fi
