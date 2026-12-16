# The `-O` optimizer in VL — the port plan

Owner ruling (A), plan row T4 / L10: `-O` becomes a VL compiler pass over the emitted module,
identical for every host. The host's own optimizer — `scripts/vl-host/src/inline.rs` (since deleted),
`multivalue.rs`, `flat.rs` and the `-O` parts of `main.rs` — retired rung by rung (since R7
the three files are gone, and since R8 the host makes one call into the compiler's pipeline and
answers what it asks): each rung is
ported into `compiler/` BESIDE its Rust, selectable by an environment variable, graded
byte-identical against the Rust over tests/cases and the distilled corpus, then made the
default and its Rust deleted. Binaryen (`wasm-opt`) stays an external tool; what moves is
everything VL does to the module around it.

## How `-O` is wired today

`vl build -O` (and `-O3`, which wins when both are given) runs this chain in `build_cmd`
(`main.rs`), after the emitter's bytes are written to the sink:

| step | where | what it does |
| --- | --- | --- |
| strip `vl-src` | `strip_src`, which calls the compiler's `optStripSrc` | a `--source-map` build's source rows describe the emitter's bytes, which every later step rewrites; it is the only `-O` build whose module carries them |
| opt cache | `opt_cache_action` | keyed on the stripped bytes, the rung, `--names`, `--low-memory`, `--stable-layout`, the `wasm-opt` identity, the seed's digest and every `VL_*` variable; a hit skips the rest |
| the steps | `opt_pipeline`, which calls the compiler's `optPipeStart` (`compiler/opt_pipe.vl`) once and answers its requests | the five step rows below run in order on one instance; the host validates, prints, writes dumps and the source map, and runs the escape step's `wasm-opt`, and the compiler does the rest (see "One call") |
| inline step | the compiler's `optInline` (`compiler/opt_inline.vl`), `optInlineRewrite`, `optInlineFlatScan` and `optInlineFlatStep` (`compiler/opt_inline_scan.vl`) | a field holding a small unwritten record stores its fields in the parent; a list of such records holds them side by side; `$VL_OPT_NO_INLINE` skips it |
| multi-value step | the compiler's `optMultivalue` (`compiler/opt_multivalue.vl`) | a call site that only reads its small record result calls a twin returning the fields; `$VL_OPT_NO_MULTIVALUE` skips it |
| source-map remap | `remap` closure, on the pipeline's moves request | a step that moves code rebuilds the map from the rows each moved op carries |
| escape step | the compiler's `optEscapeChoose` / `optEscapeRestore` (`compiler/opt_escape.vl`), with the host's `wasm-opt` run between them | chooses callees whose struct argument never escapes, renames every function `L4c.<i>` / `L4n.<i>`, runs `wasm-opt -g --no-inline=L4n.* --always-inline-max-function-size 100000 --inlining`, restores the names |
| loop-chunk step | the compiler's `optChunk` (`compiler/opt_chunk.vl`) | every loop of run-once code moves into a chunk its driver re-enters ([`loop-chunk`](../architecture/proposals/loop-chunk.md)); skipped for an in-memory wasmtime run and under `$VL_OPT_NO_CHUNK` |
| the rung's argv | the compiler's `optRungArgv` (`compiler/opt_scan.vl`), which the pipeline's last answer carries | in order: `--no-inline=<name>` for each chunk, or, when the chunk step did not run, for each hot callee of run-once code (lane L8); `--low-memory-unused` at a `--low-memory-unused` of 1,024 bytes or more; `-g` under `--names`; `OPT_PASSES` (`--always-inline-max-function-size 16 -O`) or `RELEASE_PASSES` (`--closed-world -O3 --gufa -O3`); and `--skip-pass=ssa-nomerge` when a body has more than 8,192 `local.set`/`local.tee` |
| the rung | `optimize_in_place` | one `wasm-opt` run over the sink with the passes above |

The multi-value step is sound because a record type that no write anywhere in the module can reach
cannot change after it is made, a value that reaches only field reads has no observable identity,
and a producer's result is non-null, so reading the fields at the call and returning them as
multiple values changes nothing observable. A write is charged to the written type's subtyping
component because a subtype's value stands where its supertype is expected. A result takes at most
eight fields: past the return registers each field goes through a return area, which still beats the
allocation up to there. A record argument may be taken apart up to 64 fields, because an argument's
fields are ordinary parameters with no return area; past 64 the gain over the allocation falls off.
An `if` whose arms each choose a never-written record is a merge whose arms leave fields, sound for
the same reason: nothing writes the type.

The escape step exists because binaryen's heap2local removes a struct allocation only when it never
leaves its function, and a call is a way out, so a per-call struct handed to small helpers stays on
the heap unless exactly those helpers are inlined. The step forces them inline within size bounds,
never in a call cycle (binaryen would unroll it) and never into run-once code. It renames functions
and passes one `--no-inline` pattern because binaryen runs each pattern as its own pass over every
function. It runs only under `-O`, since `wasm-opt` is optional and machine-dependent and the
default build must not depend on it.

Run-once code gets its hot callees marked no-inline because V8 runs a wasm function on its baseline
tier until its next call, with no on-stack replacement, so code that runs once (the start function,
a once-called `main`) never leaves the baseline tier. Inlining a callee that is hot in such code's
loop would pin its body there; marked no-inline, those callees tier up as separate functions. A tiny
loop-free leaf is exempt: inlining it costs next to nothing on the baseline tier and lets a small
producer's allocation melt.

`OPT_PASSES` raises the always-inline size because at `-O` binaryen inlines a function with several
callers only up to size 2, so translated code's few-instruction register and memory helpers stay
calls, and V8 does not inline them inside a large function either. A larger size at `-O` reaches
`-O3`'s call count and speed for a fraction of its build cost; run-once no-inline marks still win
over the size. The size is 16 so that a helper whose fast path branches to an out-of-line slow call
(an x86-exact float operation) is inlined while the slow path stays a call; binaryen's partial
inlining cannot do this, since it splits only a body that starts with the `if`. `-O3` keeps its own
rule, under which a function that makes a call is never inlined as lightweight.

`ssa-nomerge` is skipped for a body with more than 8,192 sets because it gives every `local.set` a
local of its own, and past binaryen's 8,192-local limit `coalesce-locals` falls back to a quadratic
hash-map interference matrix, which dominated the build of translated units with huge functions. The
set count bounds the locals the pass can make, so a module under the bar keeps exactly its pass list
and only modules that would pay change.

Each `wasm-opt` run gets at most four worker threads unless `$BINARYEN_CORES` is set. Binaryen
defaults to one worker per core, and the extra workers mostly spin: four keep most of the wall-clock
gain for about the CPU and memory of one, and the output is identical at every count, which is what
a build of many units side by side pays for.

## Rungs, in order, each with its oracle

Each rung lands as a VL export the host calls, behind a selector variable with three values:
`rust` (the default until parity), `vl`, and `both`, which runs the two and fails the build
when they disagree. The general oracle is `scripts/opt-parity.sh VAR=rust VAR=vl` (removed in #11798; in git history): it builds every
program twice and compares exit status, the argv of every `wasm-opt` run (through a shim), and
the written module byte for byte; a timed-out build is UNCOMPARED, never agreeing. A side may also be the path of a `vl` binary,
which is how a retirement is graded: a host built before the Rust was deleted against the one
after, on one seed.

| rung | ports | selector | oracle beyond `opt-parity.sh` |
| --- | --- | --- | --- |
| R0 | a module reader: LEB128, value/heap/block types, every operator's immediates (`compiler/wasm_read.vl`) | — | R1's parity; it reads every module R1 reads |
| R1 | the run-once scan (`compiler/opt_scan.vl`); the default, its Rust deleted | retired (`$VL_OPT_RUNG_SCAN`) | the `wasm-opt` argv, which carries every mark the scan makes |
| R2 | the `vl-src` strip and the rung's argv (`compiler/opt_scan.vl`); the default, its Rust deleted | retired (`$VL_OPT_ARGV`) | argv identity, and the stripped bytes with their source map |
| R3 | the escape choice and its two renames (`compiler/opt_escape.vl`, `compiler/wasm_names.vl`); the default, its Rust deleted | retired (`$VL_OPT_ESCAPE`) | `$VL_OPT_ESCAPE_DUMP` byte-identical |
| R4 | a module writer: sections, types, bodies (`inline::assemble`, `type_section`, `encode_sub`, `finish_body`) (`compiler/wasm_write.vl`) | `$VL_OPT_ROUNDTRIP` (a check, not a side) | decode then encode is the identity over every module R1 reads |
| R5 | the multi-value step, with the host's last `rename_functions` (it names each twin `<name>.mv` under `--names`) (`compiler/opt_multivalue.vl`); the default, its Rust deleted | retired (`$VL_OPT_MULTIVALUE`) | `$VL_OPT_MV_DUMP` with `$VL_OPT_NO_INLINE=1`, and the moved rows a `--source-map` build remaps |
| R6a | the inline-record step's census: whether any field or element holds a leaf record (`compiler/opt_inline.vl`); the default, its Rust deleted | retired (`$VL_OPT_INLINE`) | the `$VL_INLINE_EXPLAIN` lines, and the module bytes |
| R6b | the inline-record step's walk, validator emulation, dataflow and decision (`compiler/opt_inline_scan.vl`); the default, its Rust deleted | retired (`$VL_OPT_INLINE`) | the decision text (`inline::decision_rust`), the `$VL_INLINE_EXPLAIN` lines, and the module bytes |
| R6c | the inline-record step's rewrite: new types, bodies and body moves (`compiler/opt_inline_scan.vl`, `optInlineRewrite`); the default, its Rust deleted (R6d) | retired (`$VL_OPT_INLINE`) | the step's module bytes and body moves under `both`, the `$VL_INLINE_EXPLAIN` lines, the built module, and the `--source-map` file |
| R7 | the list-flattening step: its scan, cost rule, rewrite and explain lines (`compiler/opt_inline_scan.vl`, `optInlineFlatScan`, `optInlineFlatStep`); the default, its Rust deleted | retired (`$VL_OPT_FLAT`) | `$VL_OPT_FLAT_DUMP`, the multi-value step's output, the `$VL_INLINE_EXPLAIN` lines, and the built module |
| R8 | the chain itself: the steps' order, their skips, the body-move composition and the roundtrip checks (`compiler/opt_pipe.vl`, `optPipeStart`); the host makes one call and answers requests | none (a host built before against the one after) | every dump, explain line and source map above, under each step's flags and faults |
| R9 | the JavaScript hosts answer the same requests (`compiler/optHost.ts`, binaryen.js); no compiler change | none (native `vl build -O` against the JS host) | the module bytes, at `-O` and `-O3`, with `--names` and `--low-memory-unused` |

The order is cheapest-first by what each needs: R1 and R2 only read; R3 rewrites one custom
section; R5 to R7 rewrite bodies and need R4. A rung's default switches, and its Rust is
deleted, in the PR after the one that proves parity, so a reviewer sees the port and the
deletion separately. When every rung is VL's, the host's chain is: hand the compiler the
emitted bytes, take back the module, the source-map rows and the `wasm-opt` argv, and run
`wasm-opt`. The cache stays in the host (it is the host's store); since R1 the seed's digest is
part of the opt key, because the compiler answers a rung.

Every rung is priced as it lands: `vl run scripts/seed-size.vl --compiler
build/vl-compiler.wasm -- --check` for the code it adds to the seed, and `plumb-shape-cost`
for the guest fuel and memory of the self-hosted step on a large unit.

## R1, landed beside the Rust

`compiler/opt_scan.vl` exports `optInReset`, `optInLoad`, `optRungScan`, `optOutLen`,
`optOutAt` and `optOutStore`. The host stages the module through linear memory in chunks,
calls `optRungScan`, and reads `optOut`: the extra pass on the first line (empty when none),
then one `--no-inline` name per line. While the Rust stood beside it, `$VL_OPT_RUNG_SCAN`
selected between them.

Parity, `VL_OPT_RUNG_SCAN=rust` against `vl`, every build `-O` unless noted:

| population | programs | identical | both refused | identical with a mark | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,212 | 4,113 | 1,099 | 1,184 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,261 | 1,883 | 378 | 1,257 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 0 | 0 |

"With a mark" counts builds whose argv carried a `--no-inline` or `--skip-pass`, so the
comparison was not of two empty answers. Only the plumb tail unit crosses the 8,192-set bound,
so the `--skip-pass=ssa-nomerge` arm is graded by that one program. `rust` against an unknown
value is reported as differing, which is the harness's control.

## R1, the default

The Rust scan, its selector and `SSA_SPLIT_MAX_SETS` are gone from the host; `rung_scan` (since R2, `rung_argv`) then
only stages the module and reads `optOut`, and a seed without `optInReset` refuses `-O` by
name. The oracle is `scripts/opt-parity.sh <vl before> <vl after>` (removed in #11798), both on one seed, where
the first host is the one built at the port's head (Rust the default). Every build `-O`
unless noted:

| population | programs | identical | both refused | identical with a mark | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,261 | 1,883 | 378 | 1,257 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 0 | 0 |

The control, the port's host against `VL_OPT_NO_MULTIVALUE=1` over tests/cases/closures,
differs on 15 of 605.

## R2, the rung's argv and the `vl-src` strip

`compiler/opt_scan.vl` adds `optRungArgv(rung, names, lowMemory)`, which writes the whole
`wasm-opt` pass list for the staged module to `optOut`, one argument per line (marks,
low-memory pass, `-g`, the rung's passes, the extra pass), and `optStripSrc`, which writes the
staged module without its `vl-src` section and answers 1, or 0 when there is none. The pass
lists `OPT_PASSES` and `RELEASE_PASSES` now live there; the tests that run a rung's passes by
hand read them from that file. `BINARYEN_FEATURES` stays in the host, because `--wat` and
`wasm-dis` share it.

**Only one `vl-src` strip under `-O` was live.** The seed omits `vl-src` from an optimized
build unless `--source-map` asks for it, `--names` or not. The strip in the host's opt block,
which the wiring table used to list first, therefore never found a section. The live one
was the source-map block's, which runs after the map is written. That one now calls
`optStripSrc`, and the opt-block strip is gone. The parity below shows the deletion is
safe: the Rust side kept the dead strip, the VL side never ran it, and every module agreed.

Parity of the port, `VL_OPT_ARGV=rust` against `vl`. Every build is `-O` unless noted:

| population | programs | identical | both refused | identical with a mark | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,261 | 1,883 | 378 | 1,257 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 0 | 0 |
| tests/cases, `--source-map` | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| tests/cases, `--names` | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| tests/cases, `--low-memory-unused` | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| tests/cases, `--names --source-map`, `both` against `vl` | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |

`opt-parity.sh` gained `--flag` for these rows, and it now compares a `--source-map` build's
map as well as its module. `both` fails a build whose two argvs or two stripped modules
differ, so the last row compares the two sides build by build. The control, `vl` against
`VL_OPT_NO_INLINE=1` over tests/cases/arrays, differs on 25 of 179.

Retirement: the host built at the port's head (Rust the default) against the host with the
Rust deleted, on one seed:

| population | programs | identical | both refused | identical with a mark | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,261 | 1,883 | 378 | 1,257 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 0 | 0 |
| tests/cases, `--names --source-map` | 5,213 | 4,114 | 1,099 | 1,184 | 0 | 0 |
| tests/cases, `--source-map --low-memory-unused=0x10000` | 5,213 | 4,045 | 1,168 | 1,160 | 0 | 0 |
| `-O3 --names`: tests/cases/arrays and closures | 784 | 660 | 124 | 154 | 0 | 0 |

The control, the port's host against `VL_OPT_NO_MULTIVALUE=1` over tests/cases/closures,
differs on 15 of 605. A seed without `optStripSrc` refuses `-O` by name.

## R3, the escape choice and its renames

`compiler/opt_escape.vl` exports `optEscapeChoose`, which chooses the callees for the staged
module and writes it to `optOut` with every chosen callee named `L4c.<index>` and every other
defined function `L4n.<index>` (answering 1, or 0 when nothing is chosen), and
`optEscapeRestore`, which takes the step's output and gives every function back the name it
had in the module `optEscapeChoose` renamed. `compiler/wasm_names.vl` is the name-section
reader and writer both use: it keeps every other subsection byte for byte, and writes one
`name` section at the end with minimal LEB lengths, as the host's `rename_functions` does.
The scan behind the choice is R1's, run in a full mode that also reads the type, function,
table and global sections and records each body's allocations and casts; `wasm_read.vl`
gained the heap-type immediates of `struct.new`, `ref.test`, `ref.cast` and `br_on_cast`.

While the Rust stood beside it, `$VL_OPT_ESCAPE` selected the side: unset or `rust` the
host's `escape_inline_choice` and `rename_functions`, `vl` the compiler's, `both` the two on
one compiler instance, failing the build when the renamed input or the restored output
differed. The host still runs `wasm-opt` between the two calls, and still checks that a
`--source-map` build's code did not move.

Parity of the port, `VL_OPT_ESCAPE=rust` against `vl`. `opt-parity.sh` now also compares the
step's own output (`$VL_OPT_ESCAPE_DUMP`, written before the rung strips the names `-O` does
not keep), and counts the builds that ran the step. Every build is `-O` unless noted:

| population | programs | identical | both refused | identical with a mark | identical through the step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,218 | 4,118 | 1,100 | 1,184 | 639 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 270 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 606 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,265 | 1,886 | 379 | 1,257 | 356 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 1 | 0 | 0 |
| tests/cases, `--source-map` | 5,218 | 4,118 | 1,100 | 1,184 | 639 | 0 | 0 |
| tests/cases, `--names` | 5,218 | 4,118 | 1,100 | 1,184 | 639 | 0 | 0 |
| tests/cases, `--names --source-map --low-memory-unused`, `both` against `vl` | 5,218 | 4,118 | 1,100 | 1,184 | 639 | 0 | 0 |

`both` fails a build whose two renamed inputs or two restored outputs differ, so the last row
compares the two sides build by build. The control, `vl` against `VL_OPT_NO_MULTIVALUE=1`
over tests/cases/closures, differs on 18 of 609; on 2 of them the written modules agree and
only the step's output differs, which is what the new comparison is for.

## R3, the default

The host's `escape_inline_choice`, `escape_expanded`, the `ModuleScan` behind them, the
escape-only bounds and prefixes, and the `$VL_OPT_ESCAPE` selector are gone; `escape_inline_step`
now stages the module, calls `optEscapeChoose`, runs `wasm-opt` on its answer and calls
`optEscapeRestore` on the same instance. A seed without `optEscapeChoose` refuses `-O` by name.
`rename_functions` stays in the host for one more rung: the multi-value step names each twin
`<name>.mv` under `--names` through it, so it left with R5's Rust. `opt-parity.sh` refuses a retired
selector (`$VL_OPT_RUNG_SCAN`, `$VL_OPT_ARGV`, `$VL_OPT_ESCAPE`) as a side, since the host
ignores it and both sides would be the same build.

Retirement: the host built at the port's head (Rust the default) against the host with the
Rust deleted, on one seed:

| population | programs | identical | both refused | identical with a mark | identical through the step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,222 | 4,120 | 1,102 | 1,184 | 639 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 270 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 606 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,265 | 1,886 | 379 | 1,257 | 356 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 1 | 0 | 0 |
| tests/cases, `--source-map` | 5,222 | 4,120 | 1,102 | 1,184 | 639 | 0 | 0 |
| tests/cases, `--names` | 5,222 | 4,120 | 1,102 | 1,184 | 639 | 0 | 0 |
| tests/cases, `--names --source-map --low-memory-unused=0x10000` | 5,222 | 4,051 | 1,171 | 1,160 | 620 | 0 | 0 |
| `-O3 --names`: tests/cases/arrays and closures | 788 | 663 | 125 | 154 | 86 | 0 | 0 |

The control, the port's host against `VL_OPT_NO_MULTIVALUE=1` over tests/cases/closures,
differs on 18 of 609, as it did for the port.

## R4, the module writer

`compiler/wasm_write.vl` decodes a module into a `WasmModule` and writes one back. `wmRead`
keeps the type section as rec groups of `WasmSubType`, the function section as a list of type
indices, and the code section as one `WasmBody` per function: its locals entries, and its code
as a slice of the bytes read. Every other section is kept as the span it was read from.
`wmWrite` writes those three sections from the model with minimal LEB128s, copies the rest in
input order, and reports where each body's code begins in the output, which a source-map remap
needs. A value type is one packed `i32`, its heap type's index readable without a lookup. The
decoder refuses a shared heap type and a descriptor form; the host's writer has neither.

R6 and R7 edit the model between the two calls. R5 reads through `wmRead` but writes its
three sections by appending to the bytes it read, as the host's step does. A new type goes in its own group at the end,
and a new function at the end of both lists, so no existing index moves and the copied
sections stay valid. A rewritten body gets new code bytes and `from` 0, and its new locals
are appended one entry per run of a type, as `finish_body` does. The Rust stays the
default until those rungs move onto this writer, and it is deleted with them.

`$VL_OPT_ROUNDTRIP=1` makes the build check the writer. The compiler's `optRoundTrip` decodes
the emitted module and every rung's input, writes each one back, and the build fails unless
every byte matches. `fault` flips a bit of the answer before the comparison, which is the
control. Parity is `VL_OPT_ROUNDTRIP=` against `VL_OPT_ROUNDTRIP=1`, so a module the writer
changed is a build the second side refused. Every build is `-O` unless noted:

| population | programs | identical | both refused | identical with a mark | identical through the step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases | 5,224 | 4,123 | 1,101 | 1,184 | 639 | 0 | 0 |
| distilled `cells/` | 1,477 | 1,223 | 254 | 1,103 | 270 | 0 | 0 |
| distilled `named/` | 8,647 | 4,919 | 3,728 | 1,295 | 606 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,267 | 1,889 | 378 | 1,257 | 356 | 0 | 0 |
| a generated plumb tail unit and its main, and `compiler/entry.vl` | 3 | 3 | 0 | 2 | 1 | 0 | 0 |

The control, `VL_OPT_ROUNDTRIP=1` against `fault` over tests/cases/closures, differs on 511 of
611: every program that builds. `tests/vl-opt/native_opt.test.vl` holds both on three
fixtures at both rungs.

The seed grew by 1.0%, from 5,309,038 to 5,363,983 bytes, and the self-compile's guest fuel
by 0.2%. The writer's own functions are 7,602 of those bytes. The rest is spread thinly over
functions this rung does not touch, and the one cause read off the disassembly is type
indices: the writer's record types take indices ahead of the compiler's busiest types, and an
index past 127 costs a second LEB byte at every use. `$127` becoming `$135` is one such shift.


## R5, the multi-value step, beside the Rust

`compiler/opt_multivalue.vl` exports `optMultivalue`, which reads the staged module through
`wmRead`, finds the record types a producer returns and every call site that only reads the
record's fields, and writes the module with a twin per producer that returns those fields as
multi-value. `optMultivalueMoves` hands back each rewritten body's move, which the host's
source-map remap reads, and `optMultivalueExplain` the `$VL_MV_EXPLAIN` report. The host keeps
`field_facts`, `scalarized`, the LEB writers, `concrete_index`, `function_names`, `BodyMove`
and `Num`, and validates the answer as before: a rewrite that does not validate is dropped.

`$VL_OPT_MULTIVALUE` selects the side: unset or `vl` the compiler's step, `rust` the host's,
`both` the two on one input, failing the build when the module bytes, the body moves, whether
it rewrites, or the explain lines differ. `opt-parity.sh` also compares the step's own output
(`$VL_OPT_MV_DUMP`). `VL_OPT_MULTIVALUE=rust` against `vl`, every build `-O` unless noted:

| population | programs | identical | both refused | identical with a mark | identical through the step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, a plumb tail unit and its main, and `compiler/entry.vl` | 15,348 | 10,265 | 5,083 | 3,582 | 1,515 | 0 | 0 |
| the same, `VL_OPT_NO_INLINE=1` | 15,348 | 10,265 | 5,083 | 3,586 | 1,519 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,267 | 1,889 | 378 | 1,257 | 356 | 0 | 0 |
| tests/cases, `--source-map` | 5,224 | 4,123 | 1,101 | 1,184 | 639 | 0 | 0 |
| tests/cases, `--names` | 5,224 | 4,123 | 1,101 | 1,184 | 639 | 0 | 0 |
| tests/cases, `--names --source-map`, `both` against `vl` | 5,224 | 4,123 | 1,101 | 1,184 | 639 | 0 | 0 |

Two controls over tests/cases/closures each differ on 26 of 611: `VL_MV_FAULT=0` against `1`
on the compiler's side, and `vl` against `VL_OPT_NO_MULTIVALUE=1`.
`tests/vl-opt/release_multivalue.test.vl` builds every fixture under `both` and runs
the fault test on each side.

The seed grew by 2.1%, from 5,364,991 to 5,475,793 bytes, and the self-compile's guest fuel by
2.75%. The plumb-shape fuel does not move, since it does not meter the optimizer's
instance.

The compiler's step is the default. On the module `compiler/entry.vl -O` hands the step
(5,475,793 bytes in, 5,502,539 out), the median of seven alternating runs is 215 ms for the
host's step and 326 ms for the compiler's, 1.52 times as long. The seed built at #3737's head
took 527 ms on the same host, and its guest fuel for the step falls from 4,162,443,666 to
1,832,179,732. Four changes account for this:

* the scan dispatches each operator through an arity table instead of a decoder;
* an unchanged body is copied whole into a rope of byte ranges;
* the per-local maps became dense tables;
* the host validates the input on a second thread while the step runs. An input that does
  not validate is stepped again with `valid` 0.

The remaining gap is bounded by:

* the seed being built without `-O`, so the small readers are calls;
* a bounds check and a push per byte through GC arrays;
* copying the module into the compiler and back out through linear memory;
* the scan visiting every operator of the module.

## R5, the default

The host's `multivalue_rust` and the step behind it (its planner, twin writer, merge rewrite
and explain report), `rename_functions`, and the `$VL_OPT_MULTIVALUE` selector are gone;
`multivalue_step` calls `optMultivalue` alone. The list-flattening step's cost rule asked the
Rust step which locals and parameters it would hold field by field; it now asks the compiler,
through `optMultivalueScalarized`, on a fresh instance per question. `multivalue.rs` keeps the
analysis `field_facts` reads, which the inline-record and flattening steps use, so it leaves
with R6 and R7. A seed without `optMultivalueScalarized` refuses such a build by name.

Retirement: the host built at #3749's head against the host with the Rust deleted, on one seed:

| population | programs | identical | both refused | identical with a mark | identical through the step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/` | 15,372 | 10,293 | 5,079 | 3,586 | 1,518 | 0 | 0 |
| `-O3`: `cells/`, tests/cases/arrays and closures | 2,272 | 1,899 | 373 | 1,257 | 356 | 0 | 0 |
| tests/cases, `--source-map` | 5,243 | 4,146 | 1,097 | 1,187 | 642 | 0 | 0 |
| tests/cases, `--names` | 5,243 | 4,146 | 1,097 | 1,187 | 642 | 0 | 0 |

The control, a host whose flattening step is told the multi-value step holds nothing, differs
on 4 of 5,243 tests/cases programs, so the question the compiler now answers changes output.

## R6a, the inline-record census, beside the Rust

The inline-record step is too large for one rung, so R6 lands in three: R6a the census, R6b the
walk and the decision with their full explain report, R6c the rewrite and its body moves.
`compiler/opt_inline.vl` exports `optInline`, which reads the staged module through `wmRead`
and answers whether any struct field or array element refers to a leaf record (1 to
`MV_RECORD_MAX_FIELDS` numeric fields, no subtype). When none does it writes the step's
`step skipped` explain line through `optOut` and the host skips the step. Any other module, and
any module the host's scan refuses before its census (a name section naming fields, struct
types in several rec groups, a type with several supertypes, bytes `wmRead` cannot decode), is
handed to the host's `inline_step` unchanged.

`$VL_OPT_INLINE` selects the side: unset or `rust` the host's step alone, `vl` the compiler's
census first, `both` the two, failing the build when the compiler skips a module and the host's
census (`inline::census_rust`) does not say the same line. `opt-parity.sh` now compares the
`$VL_INLINE_EXPLAIN` lines of both sides and counts the programs whose step was skipped.
`VL_OPT_INLINE=rust` against `vl`, on one seed:

| population | programs | identical | both refused | identical with a mark | identical skipping the step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/` | 15,372 | 10,293 | 5,079 | 3,586 | 8,718 | 0 | 0 |
| the same, `-O3` | 15,372 | 10,293 | 5,079 | 3,586 | 8,718 | 0 | 0 |
| tests/cases, `--source-map` | 5,248 | 4,151 | 1,097 | 1,188 | 3,451 | 0 | 0 |
| tests/cases, `--names` | 5,248 | 4,151 | 1,097 | 1,188 | 3,451 | 0 | 0 |

The control, `VL_INLINE_FAULT=1`, makes the compiler skip every module; over tests/cases it
differs on 700 of 5,248 (391 by explain lines alone, 277 by module bytes, 19 by argv, 7 by
escape output, 6 by multi-value output). `tests/vl-opt/release_inline.test.vl` runs a
skipped program under `vl` and `both`, the fault on each side, and an unknown selector.

The seed grew by 4,561 bytes (0.08%). The Rust stays the default until R6c: a census alone
deletes none of it.

## R6b, the inline-record walk and decision, beside the Rust

`compiler/opt_inline_scan.vl` exports `optInlineDecide(stable, rebox, valid, fault)`. It walks
every function body of the staged module, emulating the validator's operand stack, and runs the
step's dataflow: which locals and fields a candidate record reaches, which writes and nulls keep
a field boxed, which exports and stable-layout types pin one. It returns 1 with the decision in
`optOut`, or 0 when it cannot decide, and the host then decides alone. The decision is one line
per candidate field, `r {v}[ {why}]`, and one per parameter that would carry it,
`p {p} {j} {v} i {local} {arg}` when inlined or `p {p} {j} {v} n {why}` when not. The explain
report is printed from that text, so the two sides' `$VL_INLINE_EXPLAIN` lines agree by
construction once their decisions do.

Under `$VL_OPT_INLINE=vl` the host rewrites by the compiler's decision. Under `both` it also
computes its own (`inline::decision_rust`) and fails the build, printing both, when the two
texts differ. The rewrite itself, the long-form type encoder and the body moves are still the
host's: they are R6c. `VL_INLINE_FAULT=2` makes the compiler refuse every pair, with the reason
`refused by $VL_INLINE_FAULT`.

`VL_OPT_INLINE=rust` against `both`, on one seed, comparing module bytes, the `--source-map`
file, the explain lines and the exit code:

| population | programs | reach the decision | decided by the compiler | with candidate pairs | not decided | differ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,389 | 1,645 | 1,631 | 360 | 14 | 0 |
| the 1,645, `-O3` | 1,645 | 1,645 | 1,631 | 360 | 14 | 0 |
| the 1,645, `--stable-layout` | 1,645 | 1,645 | 1,631 | 360 | 14 | 0 |
| the 1,645, `--names` | 1,645 | 1,645 | 1,631 | 360 | 14 | 0 |
| the 1,645, `VL_INLINE_REBOX=1` | 1,645 | 1,645 | 1,631 | 360 | 14 | 0 |
| the 1,645, `--source-map` (`opt-parity.sh`) | 1,645 | 1,645 | 1,631 | 360 | 14 | 0 |

The 14 not decided are the `rv3310_*__isall` named cells, whose module does not validate; both
sides fail them identically. The control, `VL_INLINE_FAULT=2` under `both`, fails the build on
all 360 programs with candidate pairs. `tests/vl-opt/release_inline.test.vl` runs
seven decision shapes under `rust` and `both`, with and without `VL_INLINE_REBOX`, and the fault
on each side.

The seed grew by 86,677 bytes (1.56%). The Rust stays the default until R6c, which ports the
rewrite and deletes the host's step.

## R6c, the inline-record rewrite, beside the Rust

`compiler/opt_inline_scan.vl` exports `optInlineRewrite(stable, rebox, spill, valid, fault)`.
It decides as R6b did, then rewrites the module itself: the long-form record types, every body
a field's stores and reads touch, and each rewritten body's locals. It returns 1 with the module
in `optOut`, or 0 when it changes nothing. `optInlineMoves`, `optInlineExplain` and
`optInlineSummary` then hand the host the body moves the source map needs, the
`$VL_INLINE_EXPLAIN` lines and the summary. `optInlineDecide` and its decision text are retired,
and with them the host's `inline::decision_rust`: the two sides now agree on bytes, not on text.

Under `$VL_OPT_INLINE=vl` the host takes the compiler's module and moves. Under `both` it also
runs its own fields step and fails the build when the decision differs, or when the module
bytes or the body moves do. `VL_INLINE_FAULT=2` still refuses every field; `VL_INLINE_FAULT=3`
ends each rewritten body's locals with an empty `0 x i32` entry, a module that validates with
other bytes.

`VL_OPT_INLINE=rust` against `both`, on one seed, comparing module bytes, the `--source-map`
file, the explain lines and the exit code:

| population | programs | reach the decision | with candidate pairs | rewritten | differ |
| --- | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,399 | 1,633 | 360 | 190 | 0 |
| the 1,633, `-O3` | 1,633 | 1,633 | 360 | 190 | 0 |
| the 1,633, `--stable-layout` | 1,633 | 1,633 | 360 | 190 | 0 |
| the 1,633, `--names` | 1,633 | 1,633 | 360 | 190 | 0 |
| the 1,633, `VL_INLINE_REBOX=1` | 1,633 | 1,633 | 360 | 217 | 0 |
| the 1,633, `VL_INLINE_REBOX=1 VL_INLINE_SPILL=1` | 1,633 | 1,633 | 360 | 217 | 0 |
| the 1,633, `--source-map` (`opt-parity.sh`) | 1,633 | 1,633 | 360 | 190 | 0 |

R6b's 14 `rv3310_*__isall` cells now validate and no longer reach the step, so every program
that reaches it is decided by the compiler. The control, `VL_INLINE_FAULT=3`, differs on 155 of
the 190 rewritten programs; the other 35 are rewrites of types only, where every inlined field
has no store and no read, so no body changes. `VL_INLINE_FAULT=2` fails the build with
`decision differs`. All 25 `tests/fixtures/opt-inline` fixtures build under `both` at `-O` and
`-O3`, with and without `--stable-layout`, `VL_INLINE_REBOX` and `VL_INLINE_SPILL`.
`tests/vl-opt/release_inline.test.vl` runs both faults on each side.

The seed grew by 32,905 bytes (0.58%), net of the retired decision text. R6d made `vl` the
default and deleted the host's fields step.

## R6d, the default, the Rust deleted

The host's fields step and the decision behind it (`decide`, `fields_step`, `rewrite`, the
census and its read and use tallies) and the `$VL_OPT_INLINE` selector are gone.
`inline::inline_step` takes the compiler's module from `optInlineRewrite`, prints the
compiler's census and field lines under `$VL_INLINE_EXPLAIN`, and runs `flat::flat_step` on it.
A seed without `optInline` or `optInlineRewrite` refuses an `-O` build by name. `inline.rs`
keeps the scan, the qualifying rules, the non-null dataflow and the type encoders that
`flat.rs` uses, and `multivalue.rs` keeps `field_facts`; both leave with R7.
`VL_INLINE_FAULT` 1, 2 and 3 stay as the census, decision and rewrite controls, and
`opt-parity.sh` refuses `VL_OPT_INLINE=` as a side.

Before the deletion, `VL_OPT_INLINE=rust` against `both` on R6c's host, one seed:

| population | programs | identical | both refused | with a mark | skipping the step | through an escape step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,399 | 10,446 | 4,953 | 3,616 | 8,813 | 1,541 | 0 | 0 |

and over the 1,658 programs that reach the step or are `tests/fixtures/opt-inline` fixtures,
0 differ and 0 are uncompared under each of `-O3`, `--stable-layout`, `--names`,
`--source-map`, `-O3 --stable-layout`, `VL_INLINE_REBOX=1` and `VL_INLINE_REBOX=1
VL_INLINE_SPILL=1`.

Retirement: R6c's host against the host with the Rust deleted, on one seed (R6c rebased on
the master R6d branches from, so the population is 7 programs larger):

| population | programs | identical | both refused | with a mark | skipping the step | through an escape step | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,406 | 10,453 | 4,953 | 3,613 | 8,820 | 1,538 | 0 | 0 |
| the 1,633 that reach the step and the 25 fixtures, `-O3` | 1,658 | 1,658 | 0 | 714 | 1 | 293 | 0 | 0 |
| the same, `--stable-layout`, `--names`, `--source-map` or `-O3 --stable-layout` | 1,658 | 1,658 | 0 | 714 | 1 | 293 | 0 | 0 |
| the same, `VL_INLINE_REBOX=1`, with and without `VL_INLINE_SPILL=1` | 1,658 | 1,658 | 0 | 722 | 1 | 302 | 0 | 0 |

The control, R6c's host against the new host under `VL_INLINE_FAULT=3`, differs on 36 of the
1,633: 35 by the multi-value step's output, which reads the rewritten bodies before
`wasm-opt`, and 1 by its explain lines. The built modules agree, because `wasm-opt` re-encodes
the locals the fault pads.

The first retirement run differed on 14 programs, the `rv3310_*__isall` named cells, by
explain lines alone: their module does not validate, so the compiler's scan declines without a
line, and the deleted Rust had printed its own skip line. The host now prints that line when
the scan fails and the compiler printed nothing.

## R7, list flattening, the default, the Rust deleted

`compiler/opt_inline_scan.vl` exports `optInlineFlatScan(stable)` and `optInlineFlatStep(rebox,
spill, fault)`. The scan finds each list whose elements are small unwritten records and decides,
by the step's cost rule, whether to hold their fields side by side; the step asks the
multi-value step what it holds field by field, rewrites the list types and every body that
touches them, and leaves its body moves and `$VL_INLINE_EXPLAIN` lines for `optInlineMoves` and
`optInlineExplain`. The host's `flat_vl` runs the two on the record-field step's output and
composes the two steps' body moves for the source map. `VL_INLINE_FAULT=4` ends each body the
step rewrites with an empty `0 x i32` locals entry, a module that validates with other bytes.

With the step in VL, `flat.rs`, `inline.rs` and `multivalue.rs` are gone: what `flat.rs` read
from the other two (the scan, the qualifying rules, the non-null dataflow, the type encoders
and `field_facts`) is the compiler's now. `main.rs` keeps the body-move type the source map is
remapped with. `opt-parity.sh` compares `$VL_OPT_FLAT_DUMP`, the step's module, and refuses
`VL_OPT_FLAT=` as a side.

Before the deletion, `VL_OPT_FLAT=rust` against `VL_OPT_FLAT=vl` on one host and one seed:

| population | programs | identical | both refused | with a mark | skipping the inline-record step | through an escape step | flattening a list | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,505 | 10,532 | 4,973 | 3,616 | 8,886 | 1,549 | 592 | 0 | 0 |

and over the 1,646 programs that reach the step and the 25 `tests/fixtures/opt-inline`
fixtures, 0 differ and 0 are uncompared under each of `-O3`, `--stable-layout`, `--names`,
`--source-map`, `-O3 --stable-layout`, `VL_INLINE_REBOX=1` and `VL_INLINE_REBOX=1
VL_INLINE_SPILL=1`.

Retirement: that host against the host with the Rust deleted, on one seed:

| population | programs | identical | both refused | with a mark | skipping the inline-record step | through an escape step | flattening a list | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,505 | 10,532 | 4,973 | 3,616 | 8,886 | 1,549 | 592 | 0 | 0 |
| the 1,646 and the 25 fixtures, `-O`, `-O3`, `--names` or `--source-map` | 1,671 | 1,671 | 0 | 717 | 1 | 295 | 597 | 0 | 0 |
| the same, `--stable-layout`, at `-O` or `-O3` | 1,671 | 1,671 | 0 | 717 | 1 | 295 | 593 | 0 | 0 |
| the same, `VL_INLINE_REBOX=1`, with and without `VL_INLINE_SPILL=1` | 1,671 | 1,671 | 0 | 725 | 1 | 304 | 1,148 | 0 | 0 |

The control, the old host against the new under `VL_INLINE_FAULT=4` (which only the new host's
step reads), differs on 481 of the 1,671: 428 by the step's output and 53 by the multi-value
step's, which reads the padded bodies first. The other 116 that flatten a list rewrite no
body. The built modules agree, because `wasm-opt` re-encodes the locals the fault pads.

## R8, one call

`compiler/opt_pipe.vl` runs the chain the host used to run step by step: the inline-record
census and rewrite, the list-flattening scan and step, the multi-value step, the escape step and
the rung's argv, in that order, with the skips (`$VL_OPT_NO_INLINE`, `$VL_OPT_NO_FLAT`,
`$VL_OPT_NO_MULTIVALUE`), the faults, the composition of the steps' body moves and the
`$VL_OPT_ROUNDTRIP` checks. The host stages the emitted module with `optInLoad`, calls
`optPipeStart(rung, low, options, inlineFault)` once with one bit per flag or variable it read,
and answers each request until DONE; `optPipeResume(answer)` carries the answer, `optOut` what
each request carries.

The requests are what a guest cannot do: PRINT a line to stderr, VALIDATE a step's output
(answered 1, or 0 with the error staged), VALIDATE_INPUT (the emitter's module, validated on a
host thread while the compiler loads), MOVES (the body moves the source map is remapped with),
the four DUMP files, WASM_OPT (the escape step's inlining run, whose result the host stages
back), and ERROR, which ends the build with the message carried. DONE's argv, read with
`optPipeArgv`, is the rung's. Binaryen stays a host tool, as above: the escape step's `wasm-opt`
run is a request, and the rung is the host's last `optimize_in_place`.

What `main.rs` keeps for `-O`: the strip and the cache around the call, `opt_pipe_options`
(the environment read into bits, which refuses a `$VL_OPT_ROUNDTRIP` other than `1` or `fault`
as before), `opt_pipeline` (the request loop), the `remap` closure and the rung. `rung_argv`,
`opt_roundtrip_check`, `escape_restore_vl`, `escape_inline_step`, `inline_vl`,
`inline_rewrite_vl`, `flat_vl`, `multivalue_vl`, `multivalue_step` and their stream readers
are gone. The per-step exports stayed in `compiler/entry.vl` for that PR, so a host built before
it still ran on the new seed and could be graded against the one after.

The PR after drops them: the compiler's `-O` surface is the staging (`optInReset`, `optInLoad`,
`optOut*`), `optStripSrc` and the pipeline (`optPipeStart`, `optPipeResume`, `optPipeArgv`).
`optRungScan`, which nothing called since R2, is deleted. A host built before R8 cannot run
`-O` on a seed from after this; every CI host is built from its own commit's source. The
host is unchanged, and on it master's seed against this one differs on 0 of 15,512 programs
at `-O` (10,538 identical modules, 4,974 both refused, 0 uncompared). The table below is R8's.

The host built before the cut against the host after, on one seed:

| population | programs | identical | both refused | with a mark | skipping the inline-record step | through an escape step | flattening a list | differ | uncompared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tests/cases, distilled `cells/` and `named/`, `-O` | 15,510 | 10,536 | 4,974 | 3,616 | 8,890 | 1,549 | 592 | 0 | 0 |
| the 2,913 that reach a step and the 25 fixtures, `-O3`, `--names` or `--source-map` | 2,938 | 2,938 | 0 | 1,984 | 1,268 | 1,562 | 597 | 0 | 0 |
| the same, `--stable-layout`, at `-O` or `-O3` | 2,938 | 2,938 | 0 | 1,984 | 1,268 | 1,562 | 593 | 0 | 0 |
| the same, `VL_INLINE_REBOX=1`, with and without `VL_INLINE_SPILL=1` | 2,938 | 2,938 | 0 | 1,992 | 1,268 | 1,571 | 1,148 | 0 | 0 |
| the same, `$VL_OPT_NO_INLINE` | 2,938 | 2,938 | 0 | 1,991 | 0 | 1,569 | 0 | 0 | 0 |
| the same, `$VL_OPT_NO_FLAT` | 2,938 | 2,938 | 0 | 1,988 | 1,268 | 1,564 | 0 | 0 | 0 |
| the same, `$VL_OPT_NO_MULTIVALUE` | 2,938 | 2,938 | 0 | 2,031 | 1,268 | 1,617 | 597 | 0 | 0 |
| the same, `VL_MV_FAULT=1` | 2,938 | 2,938 | 0 | 2,030 | 1,268 | 1,613 | 591 | 0 | 0 |
| the same, `VL_INLINE_FAULT=1` | 2,938 | 2,938 | 0 | 1,991 | 2,938 | 1,569 | 0 | 0 | 0 |
| the same, `VL_INLINE_FAULT=2` | 2,938 | 2,938 | 0 | 1,987 | 1,268 | 1,567 | 596 | 0 | 0 |
| the same, `VL_INLINE_FAULT=3` or `4`, `VL_OPT_ROUNDTRIP=1`, or `VL_MV_EXPLAIN=1` | 2,938 | 2,938 | 0 | 1,984 | 1,268 | 1,562 | 597 | 0 | 0 |

The 2,913 are every program the `-O` row's verdicts put through the inline-record step, an
escape step or a flattened list. Under `VL_OPT_ROUNDTRIP=fault` no build reaches `wasm-opt` on
either side; a hand A/B of a fixture under it, under `VL_OPT_ROUNDTRIP=bogus` and under each
fault with both explain variables set gives the same exit status, module and stderr on both
hosts. `plumb-shape-cost` reads the same guest fuel on both hosts (8,653,308,342 main,
6,249,248,346 tail) and peak RSS 0.3 to 0.7 MB higher, inside its bar.

## R9, the JavaScript hosts

The Deno and playground hosts run `-O` through `compiler/optHost.ts`, a leaf adapter with no
compiler logic: `optimizeModule` stages the emitted bytes, calls `optStripSrc` and
`optPipeStart` on a seed instance of its own, and answers each request with binaryen.js (pinned
130, as the native host's `wasm-opt`). VALIDATE is `new WebAssembly.Module`, VALIDATE_INPUT is
`WebAssembly.validate`, WASM_OPT and DONE's argv run through `runWasmOpt`, MOVES and the DUMP
requests are answered 0, and ERROR throws. The compile itself is the checker's `setOptimized`,
as `vl build -O` sets it.

`runWasmOpt` reproduces `wasm-opt`'s CLI over binaryen.js: `-g`, `--closed-world`,
`--low-memory-unused`, `--always-inline-max-function-size` and `--skip-pass=` apply to the
whole run; each `-O<n>` runs the passes queued before it and then the default pipeline at its
own levels (`-O` is 2/1, `-O<n>` is n/0), and a pass after it runs at that level;
`--no-inline=` is a pass argument; and when any `-O` ran, the binary is written from optimised
StackIR, as the CLI does. Without that last one 5 of the first 6 modules differed by 3 to 8
bytes. A flag the compiler never emits is refused.

The JS hosts do not serve `--source-map` under `-O` (no MOVES remap) or the dump files, and
the `$VL_*` option bits are whatever the caller passes; the playground's `-O` switch builds as
`vl build -O --names` does.

Native `vl build` (the pinned `wasm-opt`) against the JS host, byte for byte:

| population | modules | identical | differ |
| --- | ---: | ---: | ---: |
| every `tests/fixtures/opt-*/*.vl` (71 programs), `-O` and `-O3` | 142 | 142 | 0 |
| escape, multi-value and flattening fixtures, `--names` | 42 | 42 | 0 |
| those and `opt-loop`, `--low-memory-unused=4096` | 48 | 48 | 0 |
| every 40th of `tests/cases/**/*.vl` that native builds, `-O` and `-O3` | 250 | 250 | 0 |

`tests/vl_opt_js_host_test.ts` holds six programs (four fixtures and two that import std) under
four variants, and turning off the StackIR write reds it. It needs binaryen.js from
`node_modules`, so ci-native, which has none, skips it, and the merge queue runs it.
`playground/verify.ts` runs an `-O` and an `-O3` build through the bundled playground.
