# R4 flip worklist (notag A/B), not a PR

`VL_TEST_FAULT=notag=1` makes the check tag no set (`check_elab_cap.vl:fnTagMark`), so the only ids
are the ones FNREP decides (`fnSetDecidedTag`): an upper bound on the flip's fallout.
Measured on master 182303a829 with the gate move (`claude/notag-gate-fntagmark`). `worklist.tsv`: file,
DIFF, the default run's and the notag run's last 300 bytes, and for a row the gate move made fail,
the step that owns it.

Recipe (from a checkout with a fresh `build/vl-compiler.wasm`, `VL_STD=$PWD/std`):
1. List the @run files: `grep -rl '^// @run' tests/cases --include=*.vl` (multi-file cases: their `entry.vl`).
2. Per file, run `timeout 10 vl run --compiler build/vl-compiler.wasm F` with and without `VL_TEST_FAULT=notag=1`; compare stdout+stderr+rc.
3. Fan out with `xargs -P 6 -n 1`; about 6 min for 9,486 files. `flip/ab1.sh` is the per-file step.
4. Do not use the in-process oracle under notag: one batch case loops and hangs the shard.
A slice's worklist is the rows whose notag outcome names its mechanism; it is done when they match.
