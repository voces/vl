# `vl` CLI design — the brain is VL, the host is a pump

The native `vl` tool (`build`/`check`/`run`/`fmt`/`test`) follows the same
charter as the compiler and the test runner (`docs/internals/test-runner-design.md`):

> **The brain is VL; Rust is the mechanism pump.** The Rust host owns only the
> mechanism the wasm capability model cannot express, exposed as RAW primitives,
> never policy. The walk recursion, skip lists, glob matching, diagnostic
> formatting, severity gating, and fix application are VL code.

This matters because the Rust host is scheduled to shrink to a thin WASI shim and
then become optional (ROADMAP H-M2). Policy written in Rust dies with it; policy
written in VL survives the WASI transition unchanged — `listDir` becomes
`fd_readdir`, `readFile` becomes `path_open`+`fd_read`, and the VL code that
consumes them does not move.

A first cut of `check`/`fmt` put policy (glob matcher, dir walk, the
pretty/concise diagnostic formatter, severity gating) in the Rust host. This doc
specifies the protocol that moves it into VL, and the migration that retires the
host-side policy.

## What stays host, what moves to VL

**Host (raw mechanism only):**

- `listDir(path)` → entries `(name, isDir)` — one directory, no recursion, no
  skip-list, no glob (those are VL).
- `readFile(path)` → bytes / not-found.
- `writeFile(path, bytes)`.
- stdout / stderr line sinks; the process exit code.
- argv (passed through verbatim).
- wasm instantiation + execution + trap catching (for `vl run` — a capability VL
  cannot express), and the binaryen shell-outs (`wasm-opt` / `wasm-dis` for `-O` /
  `--wat` — external processes).

**VL (all policy):** argv interpretation, the directory walk (recursion +
`SKIP_DIRS` + `--exclude`/`--ignore` glob matching), running the checker
(`check`/`lint`/`format` — already VL, called directly in-module), diagnostic
formatting (concise + pretty/caret, severity ordering, the display floor and the
exit gate), `--fix` edit computation + application, the summary line, and the
exit-code decision.

`run` and `build` keep their host mechanism (execute wasm / shell binaryen) but
their *policy* (arg parsing, which file, output framing) is VL on the same
protocol; the host only performs the capability step the VL program asks for.

## The command-queue protocol

Identical in shape to the H3 module-fetch loop and the test runner: **the linker
stays EMPTY (no host-function imports)**. The VL program is a state machine over
its own globals; the host pumps it, executes the raw command it asks for, commits
the result back, and loops. Nothing in VL blocks on I/O — each `cliNext()` returns
the next command the program needs, the host satisfies it, and the next
`cliNext()` resumes from the program's explicit state (a work-stack of pending
directories/files, the accumulated diagnostics, the output buffer).

### Exports (driver / `cli.vl`)

```
// Argv — the host pushes each argument before the run loop.
cliArgReset()
cliArgPush(cp: i32)        // one code point
cliArgCommit()             // end the current argument

// The run loop — the host calls cliNext() until it returns CMD_DONE.
cliNext() -> i32           // a CMD_* code; advances the state machine

// Payload of the CURRENT command (valid until the next cliNext()):
cliCmdPathLen() / cliCmdPathAt(j)      // LIST_DIR / READ_FILE / WRITE_FILE path
cliCmdDataLen() / cliCmdDataAt(j)      // WRITE_FILE / PRINT_* payload (code points)
cliCmdDataStore(off, count) -> written // …and its BULK twin (see below)

// Commit the host's result for the current command:
cliDirEntryPush(namePush…, isDir: i32) // one entry of a LIST_DIR result
cliDirCommit()                         // end the directory listing
cliFileCommit(found: i32, dataPush…)   // READ_FILE result (found=0 ⇒ missing)
cliWriteCommit()                       // WRITE_FILE acknowledged

// After CMD_DONE:
cliExitCode() -> i32
```

(`namePush…` / `dataPush…` mirror the existing per-code-point push idiom —
`modKeyPush` / `srcPush` — so the host streams strings the same way it already
does.)

**File CONTENT rides a bulk path** (`perf-program.md` §6). `CMD_READ_FILE`'s
result is the only payload on this protocol big enough to matter — every `.vl`
file `vl check` / `vl fmt` / `vl test` reads arrives through it — so alongside
`cliResultPush(cp)` the driver exports

```
cliResultLoad(count: i32)   // append the `count` UTF-32LE code points the host
                            // wrote at byte 0 of the module's exported linear
                            // memory (`memory`, probed by the host as `ioMem`
                            // then `memory`); `compiler/driver.vl`'s `srcLoad`
                            // header owns the protocol
```

The two are alternatives, not a sequence: the host uses `cliResultLoad` when the
module exports it AND a memory, and falls back to `cliResultPush` per code point
otherwise, so an old seed and an old host both keep working.

**The host-BOUND payload rides one too** (`perf-program.md` §7). `cliCmdData` is
where a whole formatted file leaves the module — `vl fmt compiler` moved
**4,520,527 code points, one host call each, 87 ms** — so alongside
`cliCmdDataAt(j)` the driver exports

```
cliCmdDataStore(off: i32, count: i32) -> written
                            // write `written` = min(count, cliCmdDataLen() - off)
                            // UTF-32LE code points at byte 0 of the module's
                            // exported linear memory, starting from `off`, and
                            // return the count; `compiler/driver.vl`'s
                            // `rbyteStore` header owns the OUT protocol
```

Same presence probe, same both-directions fallback, and the same window
(`ioMem`, then `memory`) as the intake half — the host's `StrOut` chunks at
`memory_size / 4` = 16,384 code points and copies each chunk out in one read. A
return of 0, a negative, or more than `count` FAILS the read rather than being
retried: re-asking from the same offset is an infinite loop.

**`cliCmdPath` deliberately has no `Store` twin.** It carries one path — tens of
code points, 0 ms at every volume measured — and leaving it on the per-code-point
accessor keeps the host's presence probe exercised in production, on every
`vl check`, instead of only against an old seed. Argv and directory entries stay
per-code-point for the same reason.

### Command codes

```
CMD_DONE       0   // the program is finished; read cliExitCode()
CMD_LIST_DIR   1   // list cliCmdPath(); commit entries via cliDirEntryPush + cliDirCommit
CMD_READ_FILE  2   // read cliCmdPath(); commit via cliFileCommit(found, data)
CMD_WRITE_FILE 3   // write cliCmdData() to cliCmdPath(); commit via cliWriteCommit
CMD_PRINT_OUT  4   // write cliCmdData() (+ newline) to stdout; no commit
CMD_PRINT_ERR  5   // write cliCmdData() (+ newline) to stderr; no commit
CMD_READ_STDIN 6   // slurp stdin as text; commit via cliFileCommit(found, data). Stdin that is
                   // not UTF-8 ends the run (rc 1) naming the offset of its first bad byte
CMD_TEST_*   7-9   // see `test` below
CMD_VALIDATE  10   // validate the module now in rbyte*; commit via cliValidateCommit(ok)
CMD_TEST_ENQUEUE 11 // queue cliCmdPath() for `vl test`'s compile pool; no commit
CMD_TEST_COMPILE 12 // compile every queued file; commit each via cliTestCompiledCommit(status)
CMD_CHECK_*  13-15  // see `vl check`'s root pool
CMD_READ_FILE_BYTES 16 // read cliCmdPath()'s bytes into cliBytesIn*; commit via cliFileCommit(found)
CMD_REALPATH 17     // resolve cliCmdPath() to its real path; commit it via cliFileCommit(found)
CMD_READ_STDIN_BYTES 18 // read stdin's bytes into cliBytesIn*; commit via cliFileCommit(found)
CMD_DEFINE    19   // `vl test`: one `--extern NAME=VALUE` from cliCmdData(); no commit
CMD_CACHE_GET 20   // look up cache entry kind cliCmdPath(), key cliCmdData(); commit via
                   // cliFileCommit(found, data); a miss records reads until CMD_CACHE_PUT
CMD_CACHE_PUT 21   // store cliCmdData() under the open lookup's reads; no commit
```

20 and 21 are `vl type`'s and need no generation bump, on the same argument as 16 to 18: only a
`type` session issues them, and a host routes `type` to the pump only once it serves them.

16 to 18 are `vl addr2line`'s and need no generation bump: only an `addr2line` session
issues them, a host routes `addr2line` to the pump only once it serves them, and a seed
that predates them refuses `addr2line` with a usage error rather than a wrong answer.

11 and 12 are NEGOTIATED rather than covered by the ABI generation below: the brain issues
them only after the host has called `cliTestPoolStage(1)`, which a host that does not know
them never calls, and a seed without that export is never asked. Either mismatched pair
falls back to compiling every test file in the one instance, which is correct output, so
neither needed a generation bump (`vl-test-design.md`, "The compile pool").

### The host↔seed ABI generation

The seed exports `hostAbi()` (`compiler/driver.vl`) and a `vl` binary carries a
matching `HOST_ABI`. **They are compared with `==`, and a mismatch is a hard error**
— the same posture as a missing `wasm-opt`, and for the same reason: the two
artifacts do not fail loudly when they disagree, they produce **wrong output at a
successful exit code**.

| generation | contract |
| --- | --- |
| 1 | strings are UTF-32 code points (pre-#1848) |
| 2 | strings are UTF-8 bytes |

The number covers the **guest→host string element unit**, the **bulk `Load`/`Store`
packing** over the staging window, and the **`CMD_*` table above**. Bump it in the
same commit that changes any of them, in all three places (`hostAbi()`, `HOST_ABI`,
and `EXPECTED_ABI` in `tests/vl/seed_abi.test.vl`).

**What went wrong without it.** #1848 flipped the string element unit while adding,
removing and re-typing nothing — so every export probe still succeeded, the ABI
negotiation reported "compatible", and the host read `4 * count` bytes where the
seed wrote `count`. The overshoot landed in the host's own leftover UTF-32 image of
the last file it staged, which decoded perfectly, so a stale `vl test` printed
readable chunks of `std/test.vl` and exited 0. `resolve_compiler` used to prefer a
**CWD-relative** `./build/vl-compiler.wasm` over the binary's own embedded seed, so
a released `vl` run inside a checkout picked up whatever was on disk — see
[Where a `vl` binary finds std and its seed](#where-a-vl-binary-finds-std-and-its-seed),
which is the rule that replaced it (D1574).

Only the string channel was silent. `CMD_VALIDATE = 10` was already loud on an old
host, whose dispatch bails on an unknown code — the string path is quiet precisely
because it was designed for graceful probing.

**A seed exporting nothing here predates the stamp**, which is the exact vintage
that produces the bug, so absent counts as a mismatch rather than a pass.

#### The generation gap took the seed-publish pipeline down (2026-08-25)

Recorded because it is the ask's own bug, happening to the project's own release
pipeline, and because the workflow's comments asserted it could not.

`seed-latest` is pinned at **`a45c4843`** — the commit immediately BEFORE #1848, so
it speaks **generation 1** while every current `vl` binary speaks generation 2.
`publish-seed.yml` bootstraps by self-compiling current source with that seed:

```
$ vl check x.vl --compiler <released seed-latest>
[^@^@^@H^@^@^@I^@^@^@N^@^@^@T^@^@^@]^@^@^@:^@^@^@ ...
```

Raw UTF-32LE, at exit 0. Reproduced directly, not inferred.

**The fixpoint does not catch it, and the workflow said it would.** Its comment read
*"the fixpoint step re-proves it regardless, so a cache hit never weakens the gate."*
The corruption is SELF-CONSISTENT — stage1 is built with mangled string literals,
stage2 and stage3 inherit them, and `stage3 == stage4` holds byte-for-byte over a
compiler that miscompiles. This is precisely the "fixpointing-but-miscompiling seed"
the corpus-oracle gate was added to backstop, and **the oracle is doing its job**:
every `publish-seed` run since #1848 has failed there, on `@hint`/`@error` cases whose
expected text contains an em dash (U+2014 arriving as its low byte, 0x14).

**Why it could not self-heal — and it was not what it looked like.** Both inputs were
generation 1: the warm path replayed the workflow's own cached seed and the cold path
fetched `seed-latest`. But the reason the cache never refreshed is that **the two
workflows keyed the same artifact into different namespaces** — `publish-seed` on
`vl-seed-`, `ci` on `vl-seedpair-`, over the identical `hashFiles('compiler/*.vl')`
input. Nothing but `publish-seed` ever wrote a `vl-seed-` entry, and it only writes one
when it SUCCEEDS, so a single failure froze the namespace at 2026-08-23 21:01 and every
later run restored that same frozen entry by restore-key.

Meanwhile `ci.yml` was passing **this very same corpus oracle on the very same commits**
off its own healthy `vl-seedpair-` entry. The source was never sick; only this job's
bootstrap input was, and the two jobs could not see each other's seeds.

**The fix is structural, not manual:** share the namespace. `ci` refreshes the seed on
every non-docs push, so a failure here can no longer freeze the input this job
bootstraps from, and the first green run re-points `seed-latest` through the full gate —
which repairs the cold path too. It costs no soundness: the fixpoint, the corpus oracle
and the native suites still gate whatever is restored, which is exactly how the stale
entry was caught rather than published.

**What the stamp would have changed.** Nothing about the corruption — it would have
refused to produce it. The host check names both generations at the FIRST bootstrap
step, instead of surfacing three steps later as an em-dash diff in a corpus fixture,
over a candidate seed that should never have been built. That is the whole argument
for the check being an error rather than a warning, and it is no longer hypothetical.

The set is deliberately tiny and grows only when a subcommand needs a genuinely
new capability. Diagnostics print on stderr (`CMD_PRINT_ERR`); program output and
formatted source print on stdout.

### The host pump (Rust)

```rust
push_argv(&inst, &mut store, &args);          // cliArgReset / cliArgPush / cliArgCommit
loop {
    match cli_next(&inst, &mut store)? {
        CMD_DONE => break,
        CMD_LIST_DIR  => { for e in read_dir(path)? { dir_entry_push(e) } dir_commit() }
        CMD_READ_FILE => { let r = read(path); file_commit(r.is_ok(), r.unwrap_or_default()) }
        CMD_WRITE_FILE => { write(path, data)?; write_commit() }
        CMD_PRINT_OUT => stdout.write_line(data),
        CMD_PRINT_ERR => stderr.write_line(data),
        _ => bail!("unknown CLI command"),
    }
}
std::process::exit(cli_exit_code(&inst, &mut store)?);
```

That is the *entire* host CLI surface — generic across every subcommand. It does
no policy: no skip-list, no glob, no formatting, no severity, no exit logic. New
subcommands (`test`) reuse the same pump unchanged.

### The VL program

A `cli.vl` module, joined into the compile alongside the driver, that:

1. reads argv, classifies the subcommand and flags (`--severity`, `--concise`,
   `--exclude`, `--include-std`, `--skip-imports`, `-w`, `--fix`, …);
2. drives the work: for `check`/`fmt`, push the target onto a work-stack; while it
   has pending directories, emit `CMD_LIST_DIR` and, on each committed entry,
   apply `SKIP_DIRS` + the glob matcher (VL) to decide recurse / collect / skip;
   for each collected file emit `CMD_READ_FILE`;
3. on a committed file, runs the compiler **in-module, by direct VL call** (not
   through the `srcPush` ABI) — `check` + `lint` (or `format`) — and gets
   diagnostics as VL data;
4. formats them (VL): the concise `path: sev [L:C] msg` line or the pretty
   caret block, severity-ordered, filtered by the display floor; emits each via
   `CMD_PRINT_ERR`; for `fmt -w` emits `CMD_WRITE_FILE`, else `CMD_PRINT_OUT`;
5. computes `--fix` edits from the lint codes + ranges and emits `CMD_WRITE_FILE`;
6. tallies, emits the summary, sets `cliExitCode()`, returns `CMD_DONE`.

Because the CLI program lives in the same wasm module as the compiler, steps 3–5
call the existing lexer/parser/typecheck/lint/format/diagnostic functions
directly — no second copy of the compiler, no ABI marshalling inside the module.
The only ABI is the host I/O command-queue above.

Color: the host can't be asked "are you a TTY?" without a primitive, so the host
passes `--color=auto|always|never` resolution into argv (it knows `isatty` +
`NO_COLOR`), and the VL formatter honors the resolved flag — keeping the
TTY-detection (mechanism) in the host and the ANSI rendering (policy) in VL.

**A caller's own `--color=` is an override, and is resolved in the host.** The
synthetic argument is appended AFTER user argv and `cliParseArgs` takes the last
one it sees, so `vl check --color=always | less -R` used to resolve to `never` —
the flag was accepted and then overruled. `ColorChoice` in the host now folds the
two together before either is sent: `always`/`never` win over the isatty rule (and
over `NO_COLOR`, which the NO_COLOR spec asks to honor only "when it is not
overridden by a command-line option"), `auto` is the default and asks `color_ok`.
An unrecognized value is exit 2 rather than a silent "never". The VL side is
unchanged and still only ever sees `always` or `never`.

The same flag reaches `vl run`, where it gates a running program's own `print`
output — see docs/internals/serde-design.md §"Print, templates, and color", Stage C0. That
is the one path where escapes are produced by the HOST rather than by VL: the
per-type print imports know a value's type, which is what makes Node's split
(`console.log(5)` colors, `console.log("s")` does not) expressible at all.

## `check --json` — machine-readable diagnostics

`vl check <path> --json` replaces the pretty/concise stderr rendering with **one
JSON array on a single stdout line** (via `CMD_PRINT_OUT`), so editors and CI
consume diagnostics with `JSON.parse(stdout)` instead of screen-scraping. One
object per diagnostic, in the same order the pretty renderer would print them
(per file, position-sorted); an empty run (clean tree, or no `.vl` files found)
still emits a parseable `[]`.

```json
[{"file":"src/a.vl","severity":"info","stage":"lint","code":"prefer-const",
  "line":3,"col":1,"endCol":4,
  "message":"`x` is never reassigned; use `const` instead of `let`"},
 {"file":"src/a.vl","severity":"error","stage":"type",
  "line":6,"col":14,"endLine":8,"endCol":2,
  "message":"cannot assign {x: string} to 'p' of type P"}]
```

Fields:

- `file` — the diagnostic's owning file: the imported module's path for a
  graph-compile error, else the checked file (same resolution as the pretty
  label).
- `severity` — `"error" | "warning" | "info" | "hint"`.
- `stage` — the pipeline phase that produced it, always present. Eight values, in
  pipeline order: `read` (a `--batch` entry the host could not read), `import`
  (module order/validate — an unresolvable specifier, a cycle), `parse`, `type`,
  `emit`, `validate` (the engine's verdict on the emitted module, under
  `--codegen`), `lint`, `fix` (an edit `--fix` declined). The first four are the
  driver's own (`diagStage`, over the same index math as every other `diag*`
  accessor: `P.diags` is the front end's stream, `T.diags` the checker's, and the
  trailing `emitErr` the emitter's one refusal, with the module phase's findings a
  prefix of `P.diags`); the other four are `compiler/cli.vl`'s report. The
  checker's advisory streams — `redundant-type`, `dead-coalesce-default`,
  `dead-null-test`, `deep-record-compare`, `collapsed-arm-value-test`, `same-type-members`,
  `test-cannot-tell` — are `type`, since the phase is what `stage` names
  and `severity` is what says whether it refused.
- `code` — the stable machine id: the lint rule id (`prefer-const`,
  `unused-variable`, …) or `redundant-type` for the annotation hint. **Omitted**
  for compile (parse/type/emit/resolution) errors — those carry no code.
- `line` (1-based), `col` (1-based, inclusive), `endCol` (1-based, EXCLUSIVE).
  Both **omitted** for a positionless diagnostic.
- `endLine` (1-based) — the line `endCol` counts from, present **only when the
  span ends on a later line than `line`**. A single-line diagnostic's object is
  therefore byte-for-byte what it was before spans grew a line, and a consumer
  that never reads `endLine` keeps reading a one-line span correctly. `endCol -
  col` is the caret-span length (≥ 1) only while `endLine` is absent: an end on a
  later line is a column of THAT line and may sit anywhere, `0` included, so a
  consumer must read the two together.
- `message` — the diagnostic text, unstyled.

A checker diagnostic spans the node its message names (#2659), and a node spans
lines whenever the author wrote it over several — a call with its arguments on
their own lines, a struct literal, an `if` condition, a template. The pretty
renderer keeps its one-line block: it draws the FIRST line of the span and
underlines from `col` to the end of that line's text.

**`stage` is per DIAGNOSTIC; the summary's note is per FILE.** The human summary ends
`Found 1 error. (type error)` from `cliLastStage`, which is the whole file's return
code — one label for however many diagnostics the file produced, and absent from
`--json` altogether. A lossless-recovered parse reports its parse mistake AND the
checker's type errors in one run, so the two are not the same fact.

**The column base is the SAME on every channel.** The compiler carries columns 0-based
internally (the lexer's convention, and the corpus `@error-at` directive's) and every
renderer shifts once: `--concise`'s `[line:col]`, `--json`'s `col`/`endCol`, the pretty
block's `at file:line:col`, and the `path:line:col: message` that `vl run` / `vl build`
print from the host. The host was the exception until the code-quality survey found it: it
printed the raw 0-based column, so one diagnostic reached column 15 under `run` and 16
under `check`, and a suite pinned both. `tests/vl/diag_position.test.vl` now runs
one diagnostic through three channels and requires one column.

Semantics shared with the human renderers, unchanged: `--severity` sets both the
display floor and the exit gate exactly as in pretty mode, and the exit codes are
identical (0 clean, 1 gating diagnostics, 2 usage/read error — usage and
cannot-read errors keep their stderr message and emit no JSON). ANSI is never
emitted in `--json` mode regardless of the host-resolved `--color`; the human
summary line is suppressed (stderr keeps only notes like the `--fix` count, so
stdout stays pure JSON).

## `check --batch` — many paths, one verdict record per file

`vl check --batch <path>... --json` checks MANY paths in ONE process and writes **one
JSON record per input file, one per line**, in argv order (each directory target's own
files sorted inside it):

```json
{"file":"src/a.vl","exit":1,"diagnostics":[{"file":"src/a.vl","severity":"error","stage":"type","line":1,"col":14,"endCol":17,"message":"cannot assign string to 'x' of type i32"}]}
{"file":"src/b.vl","exit":0,"diagnostics":[]}
```

`exit` is the code `vl check <file>` ALONE would carry (0 clean, 1 gating, 2 unreadable,
70 an invalid emitted module), and the diagnostics are the same objects the flat array
holds. The process exit code is still the run's aggregate.

**Why records and not the flat array.** A file with no findings contributes nothing to
an array, so a caller batching a file list cannot tell a clean file from one that was
never checked — a typo'd path, or a walk that skipped it, reads exactly like a pass.
A record per file removes the ambiguity by construction, and an entry the host cannot
read gets its own record (`exit` 2, one diagnostic at stage `read`) rather than the
directory walk's silent skip.

**Each NAMED path is graded exactly as `vl check <path>` grades it** — same module-graph
lint scope, same report, same exit — which is what makes a batch a schedule change and
not a semantic one. `tests/vl/check_json.test.vl` asserts that equality directly rather
than spot-checking a field, and `tests/vl-align/native_align.test.vl` is the consumer:
its ~2,989 per-case `vl check` spawns are 77% process floor
(`docs/internals/test-timing-2026-09.md` §5a).

`--batch` without `--json` takes the same many paths and prints the ordinary aggregate
report; the per-file exit code has no human rendering, so it is `--json`'s alone.

**Without `--batch`, several paths are one aggregate run** (`vl check`, `vl fmt` and `vl
test`; diderven DV-102). Each target is walked in argv order and keeps the shape its own
target gives it — a named file is graded as `vl check <file>`, a walked one as a directory
run. A file reached twice (named twice, `./a.vl` beside `a.vl`, or by its directory and by
name) is checked once; `cliPathKey` compares the two spellings with `.` and `..` segments
collapsed lexically. Every named file is read before any work starts, so a MISSING one exits
2 naming it with nothing printed, fixed or formatted. A file that exists but does not PARSE
is not that: it is reported as its own parse error and the other files still run, exactly as
one bad file in a directory run does. Single-path `--json` is byte-identical to what it was
apart from the `stage` key.

## `check --budget` — a per-file lint ratchet held by the lint

`vl check --budget <baseline.json>` reads the baseline first (`ST_BUDGET_READ`), walks its
`targets` with its `exclude` globs (named paths narrow that population), clears
`--skip-imports`, and counts every shown finding of a code the baseline's `total` names,
once per position, named `"<checkout-relative path>: <trimmed source line>"`. Its stdout is
the ratchet's verdict — `<label> budget ok — …` (exit 0) or `<label> budget REGRESSED — …`
with one line per file whose count rose (exit 1) — and no diagnostics. `--budget-why`
compares the baseline's stored `entries` with this run, by name (`LEFT`, `ENTERED`, count
moved). `--write-baseline` rewrites the baseline from this run — its `label`/`targets`/`exclude`
kept, one file row and one entry per line with a blank line after each, and a row or entry the
loaded baseline held kept at zero, so two lowerings of different rows edit separate hunks and
merge without a conflict (`tests/vl-scripts/budget_merge.test.vl`) — unless it names a `writer`, which
then owns it and is what the remedy line names. It records no commit. `--exempt-codes` prints the codes whose `total` is still above
zero, for `lint-self.sh`. `compiler/cli_budget.vl`; the first ratchet on it is interp
(architecture-refactor-plan T2), which has no script any more: `tests/vl-scripts/budget_mode.test.vl`
holds the three verbs to one answer.

`--budget`, `--budget-why` and `--findings` take the next token as their value whatever it
is, like `--severity` (owner ruling, 2026-10-14): `vl check --budget --help` is a usage
error, exit 2, not help. The host's `value_flags` lists every flag `cliParseArgs` takes a
value for, so its help scan skips the same token; `tests/vl-scripts/cli_host_tables.test.vl` holds the
two tables equal.

## A prefixed import is not linted (`--include-std`)

A `vl check` target resolves its whole module graph, so every `import … from
"std:…"` puts std's own source under the same lint tier as the file being
checked. None of it is the author's to fix: `vl check tools/replay-info.vl` in an
external consumer printed 44 warnings, **42 of them inside std**, burying the two
that were about the target (glean VL-014, `~/glean/docs/vl-issues.md`; D1601).

So a module reached through a **prefixed** specifier — its key carries a scheme,
`<scheme>:…` (`modKeyScheme`, `compiler/driver.vl`) — is not linted at all: the
lint pass skips it, so its findings are never computed, not computed and then
hidden. The rule is the prefix, not the name `std`: a future package prefix
(`vlp:foo`) falls under it unchanged. `--include-std` lints std's modules again;
no flag yet opts another prefix back in, because none exists. A prefixed
module's lint counts nowhere: not in the error/warning tally, not in the
`--severity` gate, not in the JSON array. A run that skipped one says so on
stderr in both human and `--json` mode, without a count — the count would cost
the very lint the rule saves — as `(std: modules not linted — --include-std
lints them)` or `(modules under a package prefix not linted)`.

Two boundaries the rule keeps:

- **Errors are always shown.** A type error inside std means the toolchain is
  broken, not the program, and hiding it would leave a build failing with no
  diagnostic at all.
- **std's own author is unaffected.** `vl check std/fmt.vl` names its target
  `std/fmt.vl`, not `std:fmt`, so `scripts/lint-self.sh`'s `std/` run still
  gates on everything std reports.

The complementary half is in the lint: `comment-block-too-long`,
`comment-shouting`, `comment-history` and `comment-measurement-uncited` implement
`docs/internals/comment-style.md`, which is the **compiler's** rubric, and are
skipped for a std module — std's comments are consumer API surface and are graded
by `std-comment-audience` against `std-api-review.md` §4 instead.

## A relative import is linted and shown (`--skip-imports` opts out)

A single-file check lints every module of the resolved graph it reaches through
a RELATIVE specifier (`./x`, `../y`), and reports their warnings and hints with
the named file's. Those modules are the author's own code, so their findings are
the author's to fix.

This reverses PL-055's default (owner ruling, 2026-10-24). PL-055 (plumb,
`~/plumb/docs/vl-issues.md`) had `vl check src/ntempest/hierarchy.vl` print 103
diagnostics, 62 of them from the three modules it imports, and withheld a
non-error from any module but the named file unless `--include-imports` was
passed. That hid an import's findings from every single-file check of a project
whose entry is the only file anyone checks. Plumb's escape hatch is now
`--skip-imports`: no relative import is linted — its lint is not computed — and
the named file's findings are unchanged. It is explicitly asked for, so it is not
announced. `--include-imports` is still accepted and only undoes an earlier
`--skip-imports`, so an existing invocation keeps working and means what it did.
`--skip-imports` does not reach std and `--include-std` does not reach relative
imports; the two are independent.

The boundaries, and why each is where it is:

- **Errors are always shown**, from any module, under either flag. A type error
  in an import fails the build of the named file; hiding it would leave a failing
  check with no diagnostic. The checker's errors do not come from the lint, so
  skipping a module's lint drops none of them; no lint rule is error-tier (a `step 0`
  range, once the one that was, is the checker's `checkRangeNeverRuns` alone).
- **Skipping a module's lint loses nothing in the modules still linted.** The
  graph facts a rule reads across modules (map and function globals, hole
  fields, readers) are built from every module's SOURCE before any module is
  linted, never from another module's findings, and each module lints on its own
  arena.
- **`--exclude` reaches imports.** A pattern that matches an import's key (the
  path the report labels it with) or its basename drops that module's warnings
  and hints. It is explicitly asked for, so it is not announced; errors survive
  it for the reason above.
- **The whole-graph lint is the default.** `scripts/lint-self.sh` on
  `compiler/entry.vl` covers every compiler module through the entry; `vl check
  --budget` clears `--skip-imports` itself.
- **The editor is unaffected.** The LSP lints the open document and reports
  per document; it never went through this report.

## Where a `vl` binary finds std and its seed

**std ships INSIDE the binary, a pin is one file, and every on-disk copy is a
DEVELOPMENT override that is explicit and announced.** (Owner question 2026-09-03;
[spec STD2.2](../spec/std.md#std2-2); rows D1573 and D1574.)

Resolution, first hit wins:

| | seed | std |
| --- | --- | --- |
| explicit | `--compiler <wasm>` | — |
| explicit, announced | `$VL_COMPILER_WASM` | `$VL_STD` |
| development tree | `./build/vl-compiler.wasm`, then `<tree>/build/vl-compiler.wasm` | `<tree>/std` |
| always present | the seed embedded in this binary | the std embedded in this binary |

A **development tree** is a directory holding `compiler/entry.vl` AND a real `std/`
(`is_dev_tree`), found by walking the ancestors of the **EXE** — never a fixed depth,
because a binary copied or symlinked to another depth then resolves nothing. Two
markers rather than one: a lone `std/` is also what a release layout has beside a
pinned binary, and adopting *that* is the silent pairing D1573 is about.

**A DISTRIBUTION build (`--features embed-seed`) takes NEITHER development rung.**
The feature bakes the seed in, and a binary carrying its own seed is the shipped
artifact rather than a checkout's build output — so the same flag decides that the
filesystem is not consulted at all. **The current directory is never consulted by a
released `vl`.** A development build keeps `./build/vl-compiler.wasm`, because that
is how the repo's own scripts drive a freshly built seed.

Both defects this replaces were silent, and both are one command to see now:

- **D1573** — a `vl` on `PATH` paired a current seed with the `std/` of a checkout
  37 commits behind, because the host walked the EXE's ancestors for a `std/` and
  took the first one it found. Nothing warned.
- **D1574** — the same binary was two different compilers depending on the current
  directory: `dist/vl seed | wc -c` read 1,832,652 inside `~/vl` (a stale
  `./build/vl-compiler.wasm`) and 2,046,575 from anywhere else (the embedded seed).

`vl --version` now names both resolutions and the rung each came from, plus the
commit the binary was built from and a digest for EACH of the seed and the std — a
byte count alone cannot tell two same-sized seeds apart, which is what a consumer
pinning a copy of `dist/vl` needs to diff between builds without a round-trip; when
a development override is in effect it says so, and prints the embedded std digest
beside it so the difference is the thing you see. A distribution binary also prints
one stderr line the moment `$VL_STD` or `$VL_COMPILER_WASM` is honoured. A
development build does not — it *is* the exception, `$VL_STD` is how its own gates
pin the tree under test, and the announcement would be one line per invocation
across every suite.

### `vl std` — the sibling of `vl seed`

`vl seed` writes a development tree's seed for a tool to bundle (a released `vl` refuses: it
embeds the native form, which V8 cannot run); `vl std` answers the same for the sources. `--list` and `--hash` say
what is in the binary, `--dump <dir>` writes it out, and a bare `vl std` answers the
other question — which std THIS run will use, and whether the two differ.

The embedded copy is `scripts/vl-host/src/std_embedded.rs`, **generated by
`deno task gen-std`** — the same invocation, over the same walk, that writes the
editor's `std/embedded.ts`. One generator, so the CLI and the editor cannot end up
disagreeing about std, and `tests/std_embedded_test.ts` fails on either being stale
without needing a binary or a seed. It is checked in rather than staged by
`build.rs` so that editing std needs no Rust toolchain. The identity both print is
FNV-1a 64 over `<name>\0<length>\0<source>\0` per module in sorted order;
`tests/vl/std_cmd.test.vl` makes the host and the generator hash **the same tree**
and compares, so the digest is cross-checked rather than trusted.

CI asserts the distribution contract from a directory with no tree above it
(`ci-embed-seed`): a program importing `std:array`, `std:fmt` and `std:json` runs
from `/tmp`, `vl std --dump` diffs clean against the tree's `std/`, and a planted
`./build/vl-compiler.wasm` leaves `vl seed --path` saying `embedded`.

## defaultScope, std, and sync

Three layers, kept distinct:

- **The `cli*` protocol exports are compiler/driver-only — NOT `defaultScope`.**
  They are the host-pump ABI (the yield queue); no VL program calls `cliNext()`.
  `defaultScope` (the always-in-scope builtins — `print`, `Map`, …) is untouched.
  I/O is rightly *not* a global builtin anyway — like most languages, the fs/os
  surface should be an explicit `std:` import, not ambient.

- **The pure policy helpers are ordinary VL and CAN graduate to `std:` now**,
  independent of any host capability: the glob matcher, the diagnostic renderer,
  path utilities. They do no I/O, need no imports, and run anywhere — so they can
  move to std libraries whenever useful, and `cli.vl` would import them from there.

- **The I/O itself (`listDir`/`readFile`/`writeFile`/argv/stdout) becomes a std
  surface (`std:fs` / `std:os` / `std:io`) at the WASI transition, not before** —
  and this is the load-bearing constraint. A std `fs.readFile(path): string` that
  returns synchronously requires a host-function IMPORT the wasm calls (WASI's
  `path_open` + `fd_read`). But the seed is instantiated with an EMPTY linker by
  every consumer today — the playground (`new WebAssembly.Instance(m, {})`), the
  Node/LSP checker, `cases_wasm`, and the Rust host all provide no imports. A wasm
  module's declared imports are mandatory at instantiation, so adding I/O imports
  to the seed would break all of them. The command-queue (exports only — nothing
  to provide) is exactly what keeps one seed runnable by every host. So I/O stays
  the compiler-internal yield protocol until the host is a WASI runtime supplying
  `fd_*`; then `std:fs`/`std:os` wrap those imports as sync functions, `cli.vl`
  consumes std like any program, and the command-queue's commands map 1:1 onto the
  WASI calls (`CMD_LIST_DIR` ≈ `fd_readdir`, …) — the VL policy is unchanged.

**Sync: yes — everything is synchronous; VL has no async/await.** Under the
command-queue the CLI is a *state machine* (it returns the next command and is
resumed with the result): sync semantics, structured as a yield loop rather than
straight-line `readFile()` calls. Under WASI the same operations become
straight-line sync imports. No async is introduced either way.

## `test`

Landed on this pump, as this document predicted ("New subcommands (`test`) reuse
the same pump unchanged"). Three commands were added — the `CMD_RUN_WASM`-shaped
capability the protocol was missing, split into the three steps a runner actually
needs:

| code | command | host mechanism |
| ---- | ------- | -------------- |
| 7 | `CMD_TEST_STASH` | keep the module the brain just emitted (`rbyteLen`/`rbyteAt`/`rbyteStore`) |
| 8 | `CMD_TEST_COLLECT` | instantiate each stashed module across a thread pool, read its `vlt*` registry back |
| 9 | `CMD_TEST_RUN` | run the brain's plan across the pool, catching a trap per test |
| 11 | `CMD_TEST_ENQUEUE` | queue one discovered file for the compile pool |
| 12 | `CMD_TEST_COMPILE` | compile every queued file, each in a fresh compiler instance, and commit the outcomes in queue order |

Everything else — discovery (the same walk with a `*.test.vl` predicate),
compilation, the plan, `-t` filtering, the report and the exit code — is VL in
`cli.vl`. Shipped shape: `docs/internals/vl-test-design.md`.

## `check --codegen` validates its own output

| code | command | host mechanism |
| ---- | ------- | -------------- |
| 10 | `CMD_VALIDATE` | `Module::validate` over the module in `rbyte*`; the verdict returns through `cliValidateCommit(ok)`, with the engine's own message on `cliResult*` when `ok = 0` |

The FOURTH thing a VL program cannot do for itself, beside listing a directory,
reading a file and executing wasm: **decide whether bytes are a module.** The
validator lives in the engine and the engine is the host's.

That gap had a cost. `compileSrc()` returning 0 means "the emitter ran to
completion", which is a strictly weaker claim than "these bytes load" — so
`--codegen`, the flag whose whole promise is *this program lowers*, exited 0 over
programs that could not load. `build` and `run` had covered themselves for a while
(`validate_written_module`; `Module::new` validates before it translates) and
`check` had not, purely because its bytes never left the guest. They do now, on the
same `rbyte*` readback channel `CMD_TEST_STASH` already used — no new mechanism.

The verdict lands as a **positionless `error` with code `invalid-module`**: the
validator names a wasm offset and no map from one back to a VL span exists, so the
diagnostic names the file, says the fault is the compiler's rather than the
program's, and passes the engine's reason through verbatim. `--no-validate` opts
out, mirroring `vl build --no-validate`.

Measured over `tests/cases` (2,075 files): **11 flagged, and all 11 are exactly the
files the corpus already marks `@no-instantiate`** — no false positives, nothing
missed. That set equality is a test
(`tests/vl/check_codegen.test.vl`), so a fixed defect and a newly-introduced one
both redden the suite.

The commit is probed lazily, inside the arm, so a seed predating this command still
runs under a host that has it.

## `run` and `build`

- **`run`**: VL parses args + reads the source (`CMD_READ_FILE`) / takes `-e`/stdin
  (argv / a `CMD_READ_STDIN` later), then asks the host to compile+execute. Wasm
  execution is a host capability (a new `CMD_RUN_WASM` carrying the emitted bytes,
  or — simpler near-term — `run` stays a host path until the protocol matures,
  since its policy is thin). Trap → exit code is host mechanism surfaced back.
- **`build`**: VL owns arg parsing + the output path decision; the host writes the
  `.wasm` (`CMD_WRITE_FILE`) and runs binaryen for `-O`/`-O3`/`--wat` (process
  spawn — mechanism, a `CMD_OPTIMIZE` / `CMD_DISASM` or kept as a host step keyed
  off a flag the VL program surfaces).

`run`/`build` are lower priority for the migration than `check`/`fmt` (their
policy is thin and already mostly host-mechanism), so they can stay on today's
host path until the protocol is proven on `check`.

### The user-module cache (host)

Every path that instantiates a user module — `run` (a `.wasm` or the module a `.vl`
compiled to), `run --batch`, `test` — gets its `Module` from `user_module` in the host,
which keeps Cranelift's output under `<cache dir>/modules/<sha256(wasm)>-<engine tag>.cwasm`.
The cache dir is the embedded seed's: `$VL_CACHE_DIR` · `$XDG_CACHE_HOME/vl` ·
`$HOME/.cache/vl` · `%LOCALAPPDATA%\vl`.

| variable | effect |
| --- | --- |
| `VL_NO_CACHE=<scopes>` | `1` or `all`: no read and no write in the module and compile caches; `modules` or `compile` (a comma list) names one; the seed's cache stays on |
| `VL_CACHE_MAX_MB=<n>` | the one prune target for the whole cache root (seeds, `modules/`, `compile/`, `args/`), default 2048; least recently used first, a soft bound pruned at most once a minute (`prune_user_cache`); a hit refreshes its entry's mtime |
| `VL_CACHE_TRACE=1` | one stderr line per lookup: `hit`, `miss`, `rejected (<why>)`, `off`; `vl: seed cache compile: <path>` when this run compiles the seed |

On Unix the cache root and `modules/` are used only when owned by the effective uid with no
group/other write bit (`private_cache_dir`, created 0700); otherwise the module compiles
uncached (`rejected (unsafe dir)`) and the embedded seed's cache is skipped with a note.
An entry is an envelope — magic, SHA-256 of the wasm, the engine tag, SHA-256 of the
artifact, its length, the artifact — and every field is checked before
`Module::deserialize` runs. A failing entry is recompiled and rewritten; writes are
temp-file + rename. `tests/vl/module_cache.test.vl` pins hit, each rejection, opt-out,
pruning order and throttle.

`Module::deserialize` is safe only on unmodified `serialize` output, so every entry is an envelope
checked on the in-memory bytes that are then loaded, which rules out truncation, a torn write or a
renamed file. The digest is not a MAC, so the argument needs a directory only the user can write,
hence the ownership and mode check above. Opt-out is an environment variable because the host sets
up its engine before any guest parses flags; wasmtime's own cache is not used because its hits are
not checked before `deserialize`.

A module up to 64 KiB validates and compiles on a one-thread rayon pool of the calling thread,
because wasmtime's fan-out over the global pool only spins for a module of a few functions; larger
modules keep the fan-out, where it saves several times the wall. It is a per-call pool, not
`Config::parallel_compilation(false)`, because one engine serves modules of every size.

### The seed cache (host)

An on-disk seed (`build/vl-compiler.wasm`, `--compiler`, `$VL_COMPILER_WASM`) is Cranelift-compiled
once per engine configuration and kept as `<seed cache>/seed-<content key>-<engine tag>.cwasm`,
never beside the seed. The seed cache is `$VL_SEED_CACHE_DIR`, else `seed/` under the cache dir
above; it is separate so a run that isolates `$VL_CACHE_DIR` does not recompile the seed. It passes
the same `private_cache_dir` check or the seed runs uncached with a stderr note, and keeps the
eight most recently used seeds. `vl seed --cache-dir` prints the directory and `vl seed
--cache-files` this seed's entries; `tests/vl-seed/seed_cache.test.vl` pins it.

The compiled seed is read only from a private per-user cache, never from beside the seed, because a
sidecar committed to a checkout the user cloned is owned by that user, so neither a directory check
nor a digest (which is not a MAC) could reject a planted one; verifying a full-artifact hash before
each load costs too much on every run. The content key is memoised in `<seed>.key` by the seed's
stat (device, inode, size, mtime and ctime), so a process need not read and hash the seed to find
its entry. A ctime cannot be set back and a replaced file has a new inode, so a memo goes stale only
by not matching; the racy-clean window is closed as git closes it. When the seed is read anyway its
key is checked against the memo, and entries stay content-keyed, so a byte-identical seed in another
worktree still hits.

### The compile cache (host, on by default outside CI)

`VL_COMPILE_CACHE=1` keeps the module a `vl build`, a `vl run` of a source file, or a pooled `vl test` file, emitted (or the
error the compiler refused it with, which a hit prints again with exit 1) under
`<cache dir>/compile/`, keyed on the seed, the host build, the keyed environment, what the host
stages and every module the compiler was handed (incremental-compilation-design.md §4.1, S1).
Under `-O`/`-O3` it also keeps the optimized module (and its `--source-map` map), keyed on the
bytes the `-O` chain was given, so a hit skips the host's steps and `wasm-opt` (S2); its trace
lines read `-O hit`, `-O miss`, …. On by default; off under `VL_NO_CACHE=compile` (or `1`), and
when `$CI` is set unless `VL_COMPILE_CACHE=1`. `VL_NO_COMPILE_CACHE=1` and `VL_COMPILE_CACHE=0`
still mean `VL_NO_CACHE=compile`, and `VL_COMPILE_CACHE_MAX_MB` `VL_CACHE_MAX_MB`, each with a
one-line warning.

A `vl run` of a source file is a compile-cache action, so an unchanged re-run skips the check and
emit as well as the Cranelift compile; a miss compiles the module once, reusing the validity check's
compile for the run. The user module keeps Cranelift's default tier: Winch cannot compile WasmGC,
Pulley runs far slower, and `OptLevel::None` saves time only on very large modules while slowing
real programs, a compile the module cache already removes on a re-run.

| variable | effect |
| --- | --- |
| `VL_COMPILE_CACHE_TRACE=1` | one stderr line per lookup: `hit`, `miss`, `stored`, `verified`, `off (<why>)`, `rejected (corrupt result)` before the miss a damaged entry becomes |
| `VL_COMPILE_CACHE_TRACE=log` | the same lines, each after its Unix second, appended to `<cache dir>/compile/trace.log` (stops at 16 MiB) instead of stderr, plus `MISMATCH result <key>` before a verify mismatch exits 71; `scripts/compile-cache-stats.vl` counts them per kind |
| `VL_COMPILE_CACHE_VERIFY=1` | every hit also compiles cold; a difference exits **71** |
| `VL_COMPILE_CACHE_VERIFY=sample:N` | 1 hit in N, chosen by the result key and the UTC day (`sample:N@<day>` fixes the day) |

### `build` flags (today's host surface)

`build` is the one command whose flags are still parsed entirely in Rust
(`main.rs`), not in `cli.vl` — so this is where they are written down.

| flag | what it does |
|---|---|
| `-o <out.wasm>` | output path (default: the input with `.vl` → `.wasm`) |
| `-o -` | write the module BYTES to stdout and nothing to disk |
| `-O` | one open-world `wasm-opt -O`, inlining functions up to size 16 (optimizer-in-vl.md); shrinks the module and usually speeds it up, but slows some shapes (below) |
| `-O3` | **release profile** — `wasm-opt --closed-world -O3 --gufa -O3` |
| `--wat` | also dump a `.wat` beside the module (`wasm-dis`), AFTER optimization |
| `--dts <file.d.ts>` | also write a TypeScript declaration of the module's host boundary (`VlImports`, `VlExports`), generated by the compiler (extern-design.md §6); a path of its own, so it combines with `-o -`, and it turns the compile cache off for the build |
| `--names` | embed the wasm `name` custom section (legible trap backtraces) |
| `--no-validate` | skip the "will the engine instantiate this" check |
| `--import-memory` | import the memory as `env.memory` instead of defining and exporting it |
| `--shared-memory=<pages>` | declare the memory SHARED with a max of `<pages>` (1..65536), imported or defined; every instance allocates from `std:buffer` through one pointer in the memory |
| `--initial-memory=<size>` | the memory's initial size: bytes or `KiB`/`MiB`/`GiB`, a whole number of 64 KiB pages up to 4 GiB (default 64 KiB); a `std:buffer` under it never grows the memory, so never detaches a host's views (D3560) |
| `--max-memory=<size>` | the memory's max, same units, at least the initial size; refused beside `--shared-memory`, which declares the max itself |
| `--heap-base=<n>` | first byte `std:buffer` may hand out (default 1024; nonzero multiple of 8) |
| `--heap-limit=<n>` | one past the last; a `Buffer` past it traps (default 2^31-8; a multiple of 8) |
| `--low-memory-unused[=<bytes>]` | with `-O`/`-O3`: promise no access reaches the first `<bytes>` (default 1024; decimal or `0x`, 1..2^31-1), so `p + C` and `(p + C) as% i32` move `C` into the memarg while `C` plus the access's offset is below it; a heap base inside the region exits 2 (`docs/architecture/ir-closed/README.md`) |
| `--stable-layout` | with `-O`/`-O3`: keep the layout of every record and list an export or import can reach through fields, list elements and union boxes; by default only a record a boundary signature names keeps it, and a list of nested records may be flattened (inline-records-design.md §6 Q2, S2); without an optimizing rung exits 2 |
| `--compiler <f>` | the compiler module to compile with |

The layout flags are parsed strictly: a misspelled `--heap-*`/`--import*`/`--shared*`/`--initial*`/
`--max-mem*` flag, the space-separated `--heap-base 0x10000`, `--import-memory=<anything>`, a bare
`--shared-memory` or one outside 1..65536, a size that is not a whole number of pages, an initial
size above the max, `--max-memory` beside `--shared-memory`, a `--heap-base` at or past the max,
or a repeated layout flag
exits 2 instead of quietly building the default layout. A unit that allocates from
`std:buffer` under `--import-memory` with no `--heap-base` builds, with a warning: its heap
starts at 1024, like every other such unit. With `--shared-memory` there is no warning: shared
units with the same window allocate through one header (below).

A unit owns only its heap window `[base, limit)`, so separately compiled units can share one
memory. Under `--import-memory` the memory is not re-exported, because N units exporting `memory`
conflict in `wasm-merge`, and the window is baked into each unit's own globals rather than
imported, since under `wasm-merge` an import is per name, not per unit. The layout flags parse
strictly because a silent default window puts a unit's heap at 1024, possibly inside the host's
image. The initial and maximum size are build flags, as in other wasm toolchains, so a memory that
starts large enough never grows and never detaches a host's views. A size must be whole pages and is
refused rather than rounded, since a rounded size is a different contract from the one the build
line names; `--max-memory` conflicts with `--shared-memory` rather than aliasing it, so neither has
to win.

Sharing is a per-build flag, never an emitter default, and shares only linear memory: each instance
keeps its own GC heap and globals. Without `--import-memory` the module defines and exports a shared
memory, the one shape `vl run` can execute and one a host thread can read without a grow detaching
its views. A shared memory must declare a max, so the ceiling is part of the build's contract.

The `vl-src` section, which maps a trap offset to the source line, is emitted only under `--names`:
it is one row per statement, about a quarter of a `--names` build, too large to carry by default for
a failure most runs never have. It shares the flag with the name section because a line with no
function name beside it is not a legible frame, and as a custom section it changes nothing for a host
that does not read it. `--source-map` is a flag of its own rather than part of `--names` because the
map is a second file beside the module, while `--names` only changes the module itself; `-o -` has
nowhere to put the map, so `--source-map -o -` is refused.

#### Linking units to ONE memory (the provider recipe)

`--import-memory` units each import `env.memory`. `wasm-merge` resolves an import against the
input module whose NAME matches, so link a one-line provider named `env` first:

```sh
# env.wat: (module (import "host" "memory" (memory 1)) (export "memory" (memory 0)))
wasm-as env.wat -o env.wasm
vl build a.vl -o a.wasm --import-memory --heap-base=0x100000 --heap-limit=0x200000
vl build b.vl -o b.wasm --import-memory --heap-base=0x200000 --heap-limit=0x300000
wasm-merge env.wasm env a.wasm a b.wasm b -o linked.wasm \
  --enable-gc --enable-reference-types --enable-bulk-memory --enable-tail-call
```

The result imports exactly one memory, `host.memory`, and needs no multi-memory support. The
provider cannot itself import `env.memory`, and `linked.wasm` re-exports it as `memory`.

Without the provider, `wasm-merge` keeps one memory import per unit (multi-memory).
**Under `--shared-memory`, every instance may allocate from `std:buffer`.** The bump pointer
lives in the memory, in the heap window's first 8 bytes, and `Buffer` claims from it with a
`cmpxchg`, so instances of one module — and separately built shared units with the same window —
never overlap; the first `Buf` is at `heap base + 8`. `bufferRelease` reclaims only an
instance's own `Buf`s at the top. Top-level code still runs once per instance.

The header is claimed with a `cmpxchg` loop rather than `fetch_add` because `fetch_add` cannot
refuse a request past the limit. The loop grows before it claims and takes no lock, since a Worker
terminated inside a lock would hang every other instance. A release that is not the instance's own
top run keeps everything, a leak rather than a corruption. The shared path is std source selected by
the std-internal `__memory_shared__()` fold, not an allocator the emitter writes, so the concurrency
code is reviewed as VL.

Units built with `--shared-memory=<pages>` need a provider that imports the memory shared with
the same max, `(memory 1 <pages> shared)`, and `--enable-threads` on the `wasm-merge` line.

#### Declared memory limits and V8 performance

Deno 2.9.6's V8 runs with no wasm trap handler, so every linear-memory access carries an
explicit bounds check. Measured on plumb's guest workload (PL-039, 2026-09-25): a growable
shared memory (`--shared-memory=<pages>` with min < max) makes TurboFan re-read the memory
size after every store instead of keeping it in a register, costing ~9–11% per frame;
declaring the memory fixed-size (min == max) removes that penalty. Separately, declaring a
minimum above the program's constant addresses lets V8 drop those bounds checks at compile
time — about −9.5%, even on a non-shared build. Node 24 runs the trap handler and showed
no gap either way (browsers, untested, are expected to match). When importing the memory (`--import-memory`), the host that
creates it must set `initial` ≥ the declared minimum.

#### Linking units' `extern` names through a facade (the facade recipe)

Every `extern function` / `extern let` / `extern const` is imported from the module named
`extern`, whichever unit defines it. With more than two units no single unit can be the one
named `extern`, so a generated FACADE takes that name: it imports each name from the unit that
exports it and re-exports it under the same name.

```sh
# facade.wat — one import/export pair per extern name, pointing at its defining unit:
# (module
#   (import "ua" "rax" (global $rax (mut i64)))  (export "rax" (global $rax))
#   (import "ua" "incr" (func $incr))            (export "incr" (func $incr)))
wasm-as facade.wat -o facade.wasm
wasm-merge facade.wasm extern ua.wasm ua ub.wasm ub -o linked.wasm \
  --rename-export-conflicts \
  --enable-gc --enable-reference-types --enable-bulk-memory --enable-tail-call
```

Each unit's `extern.<name>` import resolves through the facade to the defining unit. After the
merge a function call is a direct call and a global access is a `global.get`/`global.set` on the
defining unit's own global, and no `extern` import is left. `--rename-export-conflicts` is needed
because the facade's re-export and the defining unit's own export share a name (the renamed
copies are the only trace). An imported MUTABLE global re-exported through the facade is still
one cell (pinned in `tests/vl/extern_global.test.vl`). The facade is the recipe for now, not an
`extern … from "module"` clause (extern-design.md §3 gives the reason). Add the
memory provider from the recipe above as one more input when the units use `--import-memory`.

When the global only needs a value, not another unit's cell — a test of functions that never
read it, say — `vl run p.vl --extern CTXB=0` defines it in the host (D2636). Without an
`--extern` for every declared extern global `vl run` refuses, naming the flag; refusing only a
global the program reads is ROADMAP `C-extern-read`.

#### The output channel is RULED: a file by default, stdout only when asked

`vl build main.vl` writes `main.wasm` beside the source and prints nothing to stdout.
That default is the `cc` one and it is deliberate: a compiler that writes a binary to
stdout unasked destroys a terminal on a typo, and every caller in this tree already
passes `-o` — 76 invocation sites across `scripts/`, `.github/`, `tests/` and `bench/`,
**zero** of which rely on the default.

The pipeline case is served by the POSIX spelling instead. **`-o -` writes the module
bytes to stdout and creates no file**, so `vl build p.vl -o - | …` is a stream. It
composes with everything else: `-O`/`-O3` optimize through a temporary and the optimized
bytes are what reach stdout, and validation still runs. Two refusals, both loud:
`--wat` needs a path to write the `.wat` beside and cannot combine with `-o -`, and
`-o -` onto a TERMINAL is refused rather than spewed (redirect or pipe it).

**This is `vl seed`'s convention, not a new one.** That command already streams raw wasm
to stdout and already refuses a tty in those words (*"writes N bytes of wasm to stdout,
and stdout is a terminal"*), pinned by `tests/vl/vl_help.test.vl`. `build` differs in one
place on purpose: its tty refusal exits **2**, because `vl help build`'s own table reads
*0 wrote a valid module; 1 compile/optimize/validate failure; 2 usage*, and asking for a
binary on a terminal is usage, not a compile failure. `vl seed` bails at 1 and has no
such table to answer to.

**The status line is stderr, on every path.** `wrote main.wasm (150 bytes)` is chatter
about the run, not the run's output, and it used to go to stdout — so
`vl build p.vl > out.bin` left `out.bin` holding that sentence while the module sat in
`p.wasm`, which is what ROADMAP row 9 filed. This is the same rule `check --json` states
one section up (*"the human summary line is suppressed … so stdout stays pure"*),
applied to the one command that had not adopted it: **stdout carries the artifact and
nothing else.**

*The alternative, and why not.* `ROADMAP.md`'s Track C bullet recorded
"`vl build` to stdout when no `-o` (decided: yes, pipe-friendly)" — making stdout the
DEFAULT. That buys the same pipeline this does, and costs a breaking change to a
documented surface (this table, and `vl help build`'s `writes main.wasm`) for no
measured consumer, plus the terminal-spew footgun on every bare `vl build`. `-o -` is
the narrower spelling that reaches the same programs, so the default stands and the
bullet is retired.

Three rules hold across the two optimization rungs, and they are the contract:

- **Both carry the same feature enables** (`--enable-reference-types
  --enable-gc --enable-bulk-memory`, the shared `BINARYEN_FEATURES` that `--wat`
  also uses). Never `-all` — it turns on post-3.0 features wasmtime then refuses
  to load.
- **A missing binaryen is a soft no-op, not a failure**: a note naming the flag on
  stderr, the unoptimized module left on disk, exit 0. `$VL_WASM_OPT` /
  `$VL_WASM_DIS` override the PATH scan.
- **`-O3` outranks `-O`** when both are given; it is a superset of `-O`'s effect
  on every measured shape.

**What the rungs buy in speed** (the 2026-11-29 sweep, `bench/results/summary.md`; coordinator
ruling 2026-11-29). Both rungs shrink every module. On speed, `-O` is 0.96× and `-O3` 0.95× the
default build by geometric mean over the 47 benchmarks, but `-O` is more than 10% slower on seven:
`arith/mixed-width` 2.25×, `recursion/treewalk` 2.02×, `collections/struct-array-scan` 1.40×,
`strings/substr-search` 1.20×, `arith/bitcount` 1.19×, `arrays/struct-aos` 1.14× and
`collections/map-i32` 1.12×. That family is [D17936](inventory/archive.md). Nine are more than 10%
faster. The rungs are not sold as speed rungs until that row closes.

`-O3` is a PROFILE, not a level passed through — its load-bearing member,
`--closed-world`, is a claim about the module boundary (scalar-only, [spec M2.5](../spec/modules.md#m2-5))
rather than an optimization level, and the level itself is measurably not the
lever. What it buys, what each flag is worth, and the two scratch shapes that do
NOT melt: `docs/internals/opt-profile-design.md`.

## The process floor (`std:process`, `std:env`)

Beneath `std:process` and `std:env` sit five host imports, appended to the same slot
table `std:fs` and `std:args` use (`compiler/typecheck.vl`, `fsIntrinsicSlot` and its
five sibling readers). They share that family's out-of-band error channel: a failing
call answers empty or `-errno` and `__fs_errno__()` carries the positive WASI errno.

| import | signature | answers |
| --- | --- | --- |
| `__proc_spawn__` | `(u8[], u8[], u8[], u8[]) -> i32` | the child's exit code, or `-errno` if it never started |
| `__proc_out__` | `() -> u8[]` | the last run's captured stdout |
| `__proc_err__` | `() -> u8[]` | the last run's captured stderr |
| `__proc_exit__` | `(i32) -> ()` | nothing — it never returns |
| `__env_get__` | `(u8[]) -> u8[]` | the variable's value, EMPTY with `errno` set otherwise |

**`runProgram` is three imports because a wasm import answers ONE value** and a finished
child has three: a code and two streams. `__proc_spawn__` performs the spawn and the two
fetches read what it captured, out of a per-instance cell cleared at the start of every
run — the same ambient shape `__fs_errno__` already is, and invisible above the floor
because `std:process.runProgram` makes all three calls itself, in that order.

**The argument block is the command and its arguments with one `0x00` between each.**
NUL SEPARATES, it does not terminate: `cmd` alone is a command with no arguments and
`cmd\0` is a command with one EMPTY argument. That is lossless for a POSIX argv, where a
NUL cannot appear inside an element — but a VL `string` CAN carry one, so the precondition
is enforced above the floor rather than assumed: `std:process` answers `EINVAL` for a NUL
in `cmd` or in any argument, the one policy applied ahead of the host the way `std:fs`
rejects an empty path. Without it a child receives one more argument than the caller
wrote, silently. There is no shell, so nothing expands a glob or splits on a space, and
the child gets no stdin.

**A non-zero exit is an ANSWER, not a failure.** `errno` is 0 whenever the child ran, and
the exit code is whatever it was — which is why `std:process.runProgram` tests the errno rather
than the sign of the result: an exit status is the child's own number and a platform is
free to make it negative. A child killed by a signal has no exit code at all and answers
`128 + signal`, the shell's own convention.

**`__proc_exit__` is the only import that returns nothing** (`fsRetIsVoid`, one slot). VL
has no `never`, so `std:process.exit` is a void function documented as never returning,
and a caller inside a function must still produce that function's own result. Two emitter
ladders name the void intrinsics one by one and both needed the slot-table question rather
than a name: the statement-position `drop` decision (`wasmEmit.vl`) and the tail-value
classifier (`emit_classify.vl`). A miss in either is check-clean invalid wasm.

**The two hosts do not implement the same set, and cannot.** `scripts/vl-host/src/main.rs`
implements all five. `tests/support/runWasm.ts` implements
`__proc_exit__` alone — it unwinds as `VLExitError` carrying the code, because a test runner
has no process to end — and refuses the other four with the message the filesystem floor
already uses there: WasmGC values are opaque to JS and cannot be constructed from it. That
is a measured wall in V8, not an omission, so a `tests/cases/` fixture touching them carries
`// @skip` and the coverage lives in `tests/vl/std_process.test.vl` against the native host.

## Exit codes, and which module trapped

The whole table. The VL side names the codes it picks as `CliExit` in `compiler/cli.vl`, and
`tests/vl-scripts/cli_host_tables.test.vl` holds that union, this table and the host's
`EXIT_COMPILER_BUG` to one list:

| code | meaning | decided by |
| --- | --- | --- |
| 0 | success | VL policy / the host's `Ok(())` |
| 1 | the program or its compilation failed | `report`, `cliExitCode` |
| 2 | usage — unparseable command line, unreadable input | `arg_error`, `cliUsageErr` |
| 3 | `vl fmt` only: the formatted output failed to re-parse | `cli.vl` |
| 70 | **the COMPILER itself crashed**, or `vl check --codegen` emitted a module the engine refused | `report` / `EXIT_COMPILER_BUG`; `cliCheckExit` |
| 141 | `vl run` only: the program's standard output reader went away (STD3.6) | the host's `stdout_or_stop` / `EXIT_STDOUT_CLOSED` |

**70 exists because a trap does not say which module raised it.** Two wasm modules
are live in a `vl run`: the seed the host loaded as the compiler, and the module it
instantiated from the compile result. wasmtime renders a trap out of either one
identically — `wasm trap: out of bounds array access` over a backtrace of
`<unknown>!<wasm function N>` frames, since the seed carries no name section — so a
compiler crash arrives wearing the user's own error. D1500 is the measured cost: the
first external VL consumer hit a seed bug on the first compile of a DEFLATE decoder
and went looking for an out-of-range index in their decoder.

**The attribution is recorded at the CALL BOUNDARY, never read off the message.**
`from_compiler` / `from_user` wrap the failing wasm call itself and write
`FAULT_IN_COMPILER`; the banner needs that flag AND a `Trap` in the cause chain, so
a link or I/O failure that never entered a module cannot be blamed on one. Both
arms write, which is what keeps the flag fresh: `vl test` runs user modules inside
the same process that drives the compiler and DISCARDS their failures into a
per-test outcome, so a one-way "the compiler faulted" latch would go stale the first
time a test trapped.

Where each side is marked:

- **compiler** — `load_compiler`'s instantiate (the seed's own start function),
  every call in `compile_vl_instance` (`compileSrc`, the staging and readback
  accessors, `diag_report`), `run_batch`'s per-case instantiate, and `cli_pump` as
  a whole, since its user modules are loaded only inside the two `*_test_file`
  functions that swallow their own errors.
- **user** — `run_program_with`'s `Module::new` and `instantiate_program`'s
  instantiate, which is the single door into a compiled program from `vl run`,
  `--batch` and both `vl test` phases.

A non-zero `rc` back from `compileSrc` is the compiler REPORTING on the program and
is deliberately not a fault: it reaches `report` through the same function as a trap
would, which is what makes it the control worth keeping in the suite
(`tests/vl/compiler_trap_banner.test.vl` pins both directions — a host that
bannered every trap is the same defect with the blame reversed).

## Migration sequence

1. **Protocol foundation + `vl check` (single file) in VL** — land the
   command-queue exports + host pump; the VL `check` policy (run check+lint,
   format, severity, exit) for one file. Retire the Rust-side check formatting
   (#432) on this path.
2. **`vl check` over a directory** — VL walk + `SKIP_DIRS` + glob `--exclude`/
   `--ignore` over `CMD_LIST_DIR`. Supersedes the closed #433.
3. **`vl fmt` in VL** — walk + write/stdout/`--check` over the same protocol;
   retire the Rust-side fmt walk/glob (#429).
4. **`vl check --fix`** — VL fix-edit computation (prefer-const; `redundant-type`,
   which removes an explicit annotation the initializer already infers) + `CMD_WRITE_FILE`.
   MODULE-AWARE: the fixes are computed in `cliCheckCurFile` AFTER the resolved
   module compile (so the checker's types are reliable), from the entry module's
   findings (`redunModuleAt == 0`); the file is written, then re-checked for the
   report. (`cliComputeFixes` only reads the populated redun + lint streams.)
5. **Retire `cli.ts` + the `cli_*` tests** — DONE. The behavioral tests were
   repointed to drive the native `vl` binary (`vl_check_severity`/`_codegen`/
   `_exclude`/`_fix`) and `compiler/cli.ts` is deleted, along with the `deno compile`
   release path it fed (`build-binary.ts`/`smoke-binary.ts` → native
   `build-binary.sh`). See `CHANGELOG.md`.
6. **`run`/`build` policy** — move arg parsing/output framing onto the protocol if
   it pays; keep wasm-exec + binaryen as host capabilities.

Each step rebuilds the seed (the `.vl` CLI is in the compiled source), so the
native fixpoint + golden gates apply.

## Why the pump and not WASI now (decision)

The pump is **bespoke**, not a standard — it mirrors the in-repo module-fetch
loop. WASI is the standard. We chose the pump for the near term anyway, for three
reasons (heaviest first):

1. **ABI mismatch with WASI Preview 1.** Preview 1 is linear-memory/iovec-based
   (`path_open(path_ptr, path_len)`, `fd_read` into memory); VL is WasmGC —
   strings/arrays are GC refs, not memory regions. Bridging Preview 1 means a
   linear memory + a GC↔linear *copy at every syscall* (the marshalling H-M2's
   roadmap entry plans as its one emitter prerequisite). The pump instead uses
   VL's existing GC-native per-code-point accessors (`srcPush`/`diagMsgAt`/…) —
   zero marshalling. Preview 2 (native `string`/`list`) is the clean fit but its
   async/tooling story is still settling.
2. **The seed is import-free and most embedders do no I/O.** wasmtime gives WASI
   p1 for free, but **browsers don't implement WASI** — the playground checks code
   in-memory and would have to ship a JS WASI shim for imports it never calls.
   The pump (exports only) runs identically in wasmtime, deno, and the browser.
3. **Consistency** — the module-fetch loop is already this exact empty-linker queue.

This does **not** handcuff VL to Preview 2. The WASI transport, when it lands, can
be *either* the roadmap's marshal-copy (H-M2: a linear memory + GC→linear copies)
*or* native unmanaged linear-memory string/array objects (a larger language
feature — a distinct unmanaged type with its own ops + lifetime/arena story — that
makes WASI/FFI zero-copy). **The VL policy (walk, glob, formatting, severity, fix)
is identical under all three**; only the I/O transport differs. The pump unblocks
the CLI now and defers the transport choice.

## WASI end-state

Every command code maps onto a WASI primitive — `CMD_LIST_DIR` ≈ `fd_readdir`,
`CMD_READ_FILE` ≈ `path_open`+`fd_read`, `CMD_WRITE_FILE` ≈ `fd_write`,
`CMD_PRINT_*` ≈ `fd_write` to 1/2, argv ≈ `args_get`. When the host becomes a WASI
shim (or a stock WASI runtime), the VL CLI program is unchanged; only the queue's
transport swaps (per the marshal-copy or native-linear-objects choice above).
