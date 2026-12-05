## `std:process`

- **Which clause admits it, and there is no consumer yet.** `std-design.md` D2's INVENTORY
  clause names "fs/io/args once WASI lands" and does NOT name process or env; ROADMAP row
  30 does, and it also names the intended consumers — the orchestrator scripts — which is
  a stronger warrant than `std:args` had. But no `.vl` outside `std/` imports either module
  today, so the same sentence applies: the dogfooding is the FOLLOW-UP, not the warrant.
  The first port is `scripts/seed-size.vl`, which routes around D1864 and D1865 rather than
  waiting for them.
- **Why `runProgram` and not `run`.** VL has no namespace import, and a module that both
  imports and declares a name is a HARD PARSE ERROR — the rule that made `std:args` export
  `programArgs` rather than `args`. `run` is the most-claimed verb in exactly the population
  this module serves (test runners, orchestrators, build scripts), so it is the stronger
  case of the two, not the weaker. `exit` keeps its bare spelling deliberately: it is the
  universal one (`Deno.exit`, `sys.exit`, `process::exit`) and nobody contests it.
- **Why `ProcessOutput` and not `ProcResult`.** std's other two uses of "Result" —
  `std:fs`'s `IoResult` and `std:json`'s internal `asResult` — both name the union that
  CARRIES the failure. Naming the success arm with the same word would put both readings in
  one file. Rust's is `std::process::Output` and Deno's is `CommandOutput`; both peers call
  the `{code, stdout, stderr}` triple output.
- **Why `runProgram` is three imports.** A wasm import answers ONE value and a finished
  child has three. `__proc_run__` spawns and answers the code; `__proc_out__` /
  `__proc_err__` read a per-instance cell it fills, cleared at the start of every run. The
  alternative — one length-prefixed block — copies both streams twice and needs byte-slicing
  in std; this shape copies once and the ambient cell never surfaces, because `runProgram`
  makes all three calls itself. **The ORDER is load-bearing and invisible to a caller**: the
  errno is `std:fs`'s shared cell, so it has to be read before the two stream fetches, which
  is why they are the only floor calls in this module that deliberately leave it alone.
- **Why NUL separates rather than terminates, and why std enforces the precondition.**
  `cmd` alone is a command with no arguments and `cmd\0` is a command with one EMPTY
  argument, which is lossless for a POSIX argv — but a VL `string` CAN carry a NUL
  (`decodeUtf8([97, 0, 98])` succeeds with `.length == 3`), so the premise is about the
  wrong type. Without the pre-flight `EINVAL` the child receives one more argument than the
  caller wrote, silently, while both sibling modules refuse the same byte loudly. This is
  the `emptyPathMsg` shape: one policy applied ahead of the host so the answer is the same
  everywhere. `tests/vl_std_process_test.ts` grades the refusal and the empty-argument
  round trip in one suite, because they are the two halves of the same encoding.
- **`exit` is void because VL has no `never`, and because `__trap__` already is.**
  `function pick(n: i32): i32 { __trap__("x") }` is `return type mismatch: expected i32,
  got void` today, so `exit(code: i32): i32` would make `exit` the only diverging call in
  the language that composes in a value position — and it would buy that by claiming an
  `i32` no execution produces, which `const x = exit(1)` would then type-check. Two
  divergence primitives that agree is no rule to memorise. If VL ever grows `never`, these
  two move together, which stays true only while they agree now.
- **`__proc_exit__` is the first host import returning nothing, and both emitter ladders
  that name the void intrinsics one by one were blind to it** — `wasmEmit.vl`'s
  statement-position `drop` decision and `emit_classify.vl`'s `stmtIsTailValue`, each a
  `vl check`-clean program becoming invalid wasm (`exit(3)` and
  `function bail(n: i32) { exit(n) }`). Both now ask `fsRetIsVoid` on the slot rather than
  a spelling; the two positions are pinned by `tests/vl_std_process_test.ts`.
- **`runProgramWith` and `ProcessOptions` (2026-12-04, IC-9 P5).** A working directory is the
  floor row `__proc_run_in__(dir, argv)`; its streams come back through `__proc_out__` and
  `__proc_err__` as `__proc_run__`'s do.
  - An options record, not `runProgramIn(dir, cmd, args)` (std-api-reviewer, shapes pass): two
    adjacent strings swap without a type error, and each later option (environment overrides
    are the likely next one) would need a new name. A record literal may leave a nullable field
    out, so a later `env: … | null` field breaks no call site. `runProgram`'s own signature is
    unchanged: an optional parameter would break a caller holding it as a function value. It is
    std's first options record; `ProcessOptions` pairs with `ProcessOutput`.
  - A missing working directory and a missing program are both `ENOENT` from every host, so on
    `ENOENT`/`ENOTDIR` std asks `pathKind(cwd)` once, after the failure, and names the
    directory when it is the cause. A success costs nothing and cannot race it.
  - `cmd` and relative arguments resolve from `cwd` on every engine, which is what the harness's
    `cd "$0" && exec "$@"` gave. Deno spawns into a `cwd` that is a file and reports a clean
    exit, so the JS shim checks the directory first; the native host learns it from `chdir`.
  - On Deno every spawn needs `--allow-env` as well as `--allow-run`: `spawnSync` reads the
    environment it hands the child. Before this, a program that spawned without also calling
    `getEnv` was refused on Deno; the floor parity program called `getEnv` and hid it.
- **stdin, environment edits and CPU time (2026-12-05, PORT-TESTS).** One floor row,
  `__proc_spawn__(cwd, argv, env, stdin)`, now carries every spawn; `__proc_run__` and
  `__proc_run_in__` are no longer called by std and stay in the table only because removing a row
  renumbers the import slots a seed was built against. `__proc_cpu__()` answers the last
  spawn's user plus system microseconds, -1 where unmeasured (the Deno shim cannot read a
  child's rusage), which std maps to `null` so a caller cannot mistake it for a zero.
  - Environment edits are a list of `{ name, value }`, not a map: order is the caller's, a
    `null` value removes, and a map would add a second type for one use. A name with `=` or a NUL
    cannot cross the block, so it is `EINVAL` ahead of the host, as an argument with a NUL is.
  - `stdin` is bytes, not a string, so a test can feed input that is not UTF-8.
  - The native host waits with `wait4(pid)` so the figure is the child's own, not the host's
    `RUSAGE_CHILDREN`, which other spawns on other threads would move.
- **Not here, and why:** no shell (the block is an argv, so nothing expands or splits); no
  streaming, pipelines or background processes.
