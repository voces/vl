#!/usr/bin/env bash
# Print the plain fixpoint of a working seed (default build/vl-compiler.wasm): the seed itself,
# or, when `refresh-compiler.sh --optimized` derived it, the fixpoint beside it. Exits 1, never
# falls back, when the fixpoint the marker names is missing or altered (scripts/lib/fixpoint-seed.sh).
# Kind: seed
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib/fixpoint-seed.sh
fixpoint_seed "${1:-build/vl-compiler.wasm}"
