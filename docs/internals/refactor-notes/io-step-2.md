# IO step 2: `print` removal, parked (coordinator, 2026-12-17, lane spin-down)

## 2a: the migration (this branch)

- `scripts/migrate-print.vl` rewrites `print(x)` to `stdout.writeLine(x)` with its import. It
  judges each rewrite with the checker and applies io.md's step-2 rows: `?? "null"` for a nullable,
  `as <base>` for a new type, and it follows an instance's refusal into the callee's body. It
  moves `@error-at` and `@trap` pins by line and column.
- The output commit on this branch is from the 2026-12-17 master. To resume: reset to master and
  re-run `vl run scripts/migrate-print.vl -- --write <roots>` (shards with `--scratch`). On
  2026-12-17 the run gave about 131k sites in 39k files, with 126 programs left on `print`: 8 bind
  `print`, about 95 are refusal cells (2b re-grades them), and about 20 are deeper nullables or
  literal unions. D19772 (merged) and D19785 cover the literal unions.
- Held for B1/B2: every printing file then imports `std:io`, and a batch recompiles std per file
  (D19758, D19759). Its proof is the corpus oracle, regress and the witnesses, all unchanged, with
  no class moving.

## 2b: removing print

Prerequisite: 2a has landed (every `print(` site migrated by `scripts/migrate-print.vl`; what is
left is the refusal cells, the programs that bind `print` themselves, and programs held in string
literals). 2b is the only part of step 2 that changes behaviour.

## Spec (spec-reviewer)

- **M5.3** (modules.md): `print` leaves the ambient functions row.
- **STD1.3** (std.md): drop "`print` and" from the ambient-set parenthesis.
- **STD1.4** (std.md, `print` takes one printable value): delete it. Its content moves:
  - the printable set is the hole's, governed by [L7.3a] (lexical.md). Check that L7.3a states
    that a container, a record, a map or a function value is refused, and keep STD1.4's Why
    (no compiler-invented format; Rust's `Display` line) on L7.3a if it isn't there already;
  - `null` no longer prints through the hole. That is the one meaning `print` had and the hole
    lacks; io.md's table writes `e ?? "null"`. State it as a hole fact in L7.3a's example set
    (`"\{x}"` with `x: i32 | null` is refused), cite D19725 for the union case.
- **STD2.3** (std.md, removal note): its example becomes the `print` one: `print(1)` is refused
  with "`print` was removed: write `stdout.writeLine(v)` with `import { stdout } from "std:io"`".
  The `toString` example moves to `stdout.writeLine`.
- **L7.3b** (lexical.md): "in a hole or through `print`" → "in a hole".
- **STD3.6** (std.md): any "as `print` does" wording, including the exit-code ranking, restated
  for `stdout` alone.
- **diagnostics.md**: the print-domain refusal entries go, and the removal note is added
  (D5.2 and D6.1 clauses that mention print).
- Cite D19671, D19676, D19692 and D19725 in the chapter text where each rule rests on them
  (coordinator's brief).

## Compiler

- **Delete:** `builtin_table.vl` `blPush("print", …)`; the `"print"` arity arm in
  `check_intrinsics.vl` (lines ~773/779); `check_diag_text.vl:printDomainStr`,
  `printRefRefusal`; the checker's `tyPrintsAsRef` and the generic pin "`g` prints its type
  parameter here"; `emit_sections.vl`'s print import block; `wasmEmit.vl:printStrTail` and the
  print call arms; the `PrintArm` closed set (and its `klSets` row in `lint.vl`); every
  `__print_*` name in the effects and purity tables. The LSP's builtin docs and completion for
  `print`.
- **Add (one arm):** a call of an unbound `print` is refused at check, naming the replacement
  (STD2.3's removal note). A program that declares its own `print` is unaffected.
- **Trap reason:** `__trap__(msg)` writes `msg` into the window under a reserved stream number,
  then traps. Proposed: stream 3 (0, 1, 2 are stdin, stdout, stderr; a forged `Stream` 3 from
  user code is dropped by `write`'s `s != 1 && s != 2` guard, so only the trap path writes it).
  `__trap_flush__` goes.

## Hosts

- **Native** (`main.rs`): delete the `__print_*` imports and `__print_str_flush__`, and
  `__trap_flush__`, with `print_str_flush`. The drain routes stream 3 into the trap report
  (raw bytes, after stdout's bytes): the report is stream 3's bytes, then `\n`.
- **Loader** (`runtime/loader.js`): delete `printImports`'s print rows; the `trap` option
  receives stream 3's decoded text.
- **Engine shim:** same as the loader.
- **std:wasm** (`wasm_embed.rs`, DENO-PORT's #13254):
  1. delete `bind_print_until_io_step2` and its Gaps line in `wasm-embed.md`;
  2. `send` routes stream 3 into the guest's `WasmError` message (and `trap_msg`), not -EBADF;
  3. the guest window is read through `main.rs:io_win`/`io_take`, so it follows.
  Tell DENO-PORT the stream number before the PR goes up.

## std:io (std-api-reviewer)

No export changes. The five comments that name `print` are rewritten (`write`'s "fails as
`print` does", `writeLine`'s "prints what `print(v)` prints", and the rest); the header loses any
`print` comparison.

## Corpus and tests

- **Re-grade:** the refusal cells left by 2a: `print-*-rejected`, `null-hole-join-print-refused`,
  and the rest of the list in 2a's `left` report. Each either becomes a `stdout.writeLine` refusal
  cell with the hole's message, or is deleted where it duplicates a hole cell.
- **Distilled baselines** quoting `print expects one scalar or string value` are re-recorded
  (`regress.vl`), each move named.
- **Programs in string literals** (about 144 `.vl` test files and the oracle's `.ts`
  generators) are migrated in 2b, by a string-literal pass of the same script where the string is
  a whole program, and by hand in the generators.
- **The six programs that bind `print`** keep their own `print`; a cell that tests shadowing the
  ambient `print` is re-pointed at another ambient name (`Map`) or deleted.

## Proof

Oracle, regress (every move named), witnesses, `capability-probes.vl --sites`, the 11-site size
and speed (io.md's instrument `scripts/perf/io-throughput.vl`), before and after.

## 2b: checklist
- Delete print host imports (__print_*, __print_str_flush__, __trap_flush__), emit_sections print block, wasmEmit printStrTail, loader printImports.
- Trap reason → window under a reserved stream number; tell DENO-PORT (session_01CnBfvY3hu8e2G612Qat7zc) the number.
- From DENO-PORT, after #13254 lands, in scripts/vl-host/src/wasm_embed.rs:
  1. delete bind_print_until_io_step2 (binds __print_* and __trap_flush__ for "program" guests), plus its Gaps line in docs/architecture/proposals/wasm-embed.md;
  2. `send` answers -EBADF for streams other than 1/2: route the reserved trap stream into the guest's WasmError message (send + trap_msg), else the trap reason is dropped silently;
  3. guest window read via main.rs:io_win/io_take (shared) — a layout change lands in both.
- Coordinator brief: spec-reviewer on moved text; cite D19671, D19676, D19692, D19725; rewrite the 5 std/io.vl comments naming print; std-api-reviewer for export changes; quote before/after size+speed on the 11-site program.
- Re-grade refusal cells quoting print's refusal (distilled baselines d14idx*, d401p*, etc.); 6+ cells binding print.
