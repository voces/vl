# The command pump (`cli-pump`)

[Architecture](README.md) › `cli-pump`

**Status:** partial

**Invariant.** The seed alone parses a command line and decides compile policy, except for a line the
host answers whole without loading a seed. What an earlier command gave stands for a compile only where every fact that
compile was told is the same.

The host streams the arguments in and serves the commands `compiler/cli.vl:cliNext` answers, one at a
time. It reads for itself only what it needs before a seed is loaded, or on a cache hit, which loads
none: `--compiler`, `--root`, and a `vl run`'s `--`, after which every argument is the program's.

## Prevents by construction

A command compiled by a host path that differs from the seed's; a flag one side accepts and the
other ignores; a build flag that one command that runs a program takes and another drops; `vl run`, a `--batch` case and `vl build` compiling one file differently; a root that traps the
compiler in a worker losing another root's record; a wasm module that a command calls good and no rule has judged; a program that gets another value, or another refusal, for an `extern` by whether it runs as machine
code, as a module on an engine, in a batch or as a test;
under `tools/vl/native.vl`, a kept result that outlives a change of any file, folder, tool or other kept result that its
compile was told of.

## Interface

- **Parsing.** `compiler/cli_args.vl:argsRun`, `argsBatch`, `argsBuild`, `argsSeed` and `argsStd`.
  The first two read a `--` as the end of the command's own arguments, so the host's reading of it
  is theirs. `argsProgramFlag` reads `--extern` and the build flags (`SHARED_FLAGS`, `argsMemFlag`)
  for `argsRun`, `argsBatch` and `argsTest`, and `argsBuild` records from the same lists.
- **Lines the host answers.** `vl --version`, and `vl seed` with `--precompile`, `--cache-files` or
  `--cache-dir` (`scripts/vl-host/src/main.rs:seed_forms`), which are about the compiled forms the
  host keeps of a seed. A line naming one of those three is the host's whole, `--help` included.
- **The host's facts.** `scripts/vl-host/src/main.rs:host_argv` puts what only the host knows ahead
  of the caller's arguments: colour and terminals, the `-O` chain's variables, the resolved seed's
  path, and which std resolved with its hashes (`std_facts`).
- **`vl seed` and `vl std`.** `compiler/cli_build.vl:buildSeed` and `buildStd` answer from those
  facts, and read the seed's bytes and the embedded std's sources (`EMBEDDED_STD_QUERY`) as files.
  The seed `--compiler` names parses the line it is on, so `vl seed` answers only for one that loads.
- **Help.** A bare `vl`, a help screen and an unknown command go to `compiler/cli.vl:cliArgsStart`.
- **A run's compile.** `compiler/cli_build.vl:buildRunArgv` spells the `vl build` a run is, for a
  file, `-e` and stdin alike. The seed sets its own build flags (`compiler/cli.vl:cliArm`), and the
  host what the environment says (`scripts/vl-host/src/main.rs:arm_instance`).
- **A native program.** `vl build --target=` compiles with the modules that `compiler/cli_build.vl:setNativeTarget`
  was given (`NativeTarget.arm`), and asks it for the file. No program can import those modules. `tools/vl/linux_target.vl` alone gives them, so a compiler that
  doesn't import it refuses the flag. Such a build neither reads nor leaves the kept records of its modules
  (`compiler/core_build.vl:keepClosed`). The host marks the file it writes as one that can be run.
- **A second host.** `tools/vl/driver.vl` serves `vl build`, `check`, `fmt`, `seed`, `std`, `addr2line` and
  every help screen from `std`, in one program with the compiler. It is the compiler, so it names
  no seed, and it carries `std` (`tools/vl/std_carried.vl`), so it is one file. `tools/vl/native.vl`
  is its build that runs programs: `driver.vl:Programs` is all that the two builds differ by.
- **The verdict on a module.** `CMD_VALIDATE` and `CMD_COMPILED` ask for it. The Rust host asks its engine
  (`engine_verdict`); `tools/vl/driver.vl:verdictOn` asks `tools/vl/wasm_valid.vl:invalid`, which refuses what it has no
  rule for and reads the module with the readers of `compiler/wasm_read.vl`, which fail on a number that none has.
- **A write that fails** leaves a plain file as it was, and no new file (`driver.vl:write`, `main.rs:write_file`).
- **Its kept results** (`tools/vl/compile_cache.vl`). A kept result is served only where every fact that its compile was
  told, of a file, a folder, a tool or by way of another kept result, has the same digest again: a length and xxh64,
  which tell an edit, but not two files made to collide. The names of an action and a result are sha256. Each fact has a key:
  `driver.vl` notes it as the compiler is told it (`noteRead`), and `driver.vl:askAgain` asks for it anew, without ending
  or saying anything. What a lookup rests on is noted for whatever takes its result (`compile_cache.vl:kept`). Readers:
  `driver.vl:beginSession` (a whole command), `lookUpStep` (`-O`), and `native.vl:compileOrTake` (a test file, a case).
- **A run's program.** `CMD_RUN` ends the session with the module built, or with the entry as it was
  read when that is a prebuilt module. The host runs it once the compiler is dropped (`serve_run`).
  `tools/vl/native.vl` makes machine code instead at the end of the compile, and gets a module only for an engine.
- **A profile by line.** For `--profile=lines` the module that `CMD_RUN` carries counts its objects, and the host has a
  new instance of the seed write the report once the program ends ([`line-profile`](line-profile.md)).
- **A batch.** `compiler/cli.vl:cliRunBatch` names the cases and their flags in `CMD_RUN_BATCH`.
  The host (`serve_batch`) drives each as a `vl run` session of its own (`case_module`), so a batch
  has no compile of its own. Cases compile a chunk at a time before that chunk's programs run,
  so a case does not see a file an earlier case's program writes. `tools/vl/native.vl:runBatch` does the same with
  copies of itself. Each serves one `vl run` after the other (`driver.vl:serveCommand`) and writes the programs instead
  of running them. A copy that is done with one pauses until it is handed the next. A file that ends a copy which had
  others before it is tried once more in a fresh one.
- **A checked batch.** `vl check --batch` checks each root in a worker instance
  (`check_roots_pooled`), one with `--codegen`. A root the compiler traps on is tried once more in a
  fresh instance, then recorded with exit 70 (`compiler/cli.vl:cliBatchCrashed`), and the rest go on.
  The seed's own instance checks a root a worker hands back (the missing-import scan, a module the
  engine refused), and every root under `--fix`, which writes files, `$VL_FUEL`, a guest profile or a
  variable that prints rows per compile (`printing_rows`). A trap there ends the batch.
  `tools/vl/native.vl:checkAll` gives the roots to copies of itself in shares, with the same second try.
- **Braces under `--fix`.** The parser records a body without its braces only where it has no other syntax
  error in it or right behind it (`parser.vl:parseBracedBody`), since such a file is written without a
  build to compare it with.
- **A test run.** Under a build flag each file's module comes from a `vl run` session too
  (`build_test_file`, `case_module`), told by a host fact that the source is a test file
  (`compiler/cli_build.vl:buildOfTests`). With two workers or more, a thread with no file left to compile runs the files that
  have compiled (`compile_then_test`), so a file's tests may run before another file is compiled or its
  top level runs. With one worker, `-t` or `--no-capture`, every file is compiled, then every top level
  runs, then the tests. With under 4 GB free no test starts beside a compile. The seed plans and reports in file order either way.
  A copy of the native `vl` compiles its file in the seed's own instance, which sets the memory flags itself (`cliTestStart`).
- **`--extern`.** The seed reads the specs, and a host gives them their types (`main.rs:define_value`,
  `tools/vl/externs.vl`). Where one command line serves many programs, the host says at the end which name none of them has.
- **Host readers of the arguments.** `compiler_flag`, `root_flag`, `slash_path_args`, `seed_forms`, and
  `session_result`, which keys a run on its arguments up to the `--`.

## Gaps

- Both hosts mark a native program as one that can be run, each by its own code (`write_program`, `driver.vl:letRun`).
  The Rust host's goes with that host.
- `tools/vl/driver.vl` writes the `CMD_*` numbers by hand, and has a copy of the rule for a module's root. The
  numbers end when `compiler/cli.vl` exports them, and the copy when the compiler finds a module's root itself.
- `tools/vl/driver.vl` has a copy (`argvOf`, `refuse`) of which commands take the host's facts and which take
  `--compiler`. It goes when the compiler exports them.
- `tools/vl/driver.vl` has copies of what the environment tells a compile (`chainFacts`, `armCompiler`), of how many threads
  a tool gets (`coresFor`) and of how a file is written (`write`, `writeProgram`). The Rust host's go with that host; the
  numbers of the `-O` switches end when `compiler/opt_pipe.vl` exports them.
- `driver.vl:osError` turns WASI's numbers back into the system's, the inverse of `native/linux.vl:wasi`, which merges
  some and calls what it doesn't have an I/O error. It goes when a failure carries the system's own number.
- `tools/vl/native.vl` plans `vl test`, `vl run --batch` and `vl check` of several files as the Rust host does: how many
  compile, check and run at once, `$VL_JOBS`, how many cases compile before they run, and going on behind a test or a
  file that ended the program. The Rust host's copy goes with that host. `native.vl` and `native/tests.vl` also
  apply `-t` themselves, until the compiler hands the driver its plan (`cli.vl:cliTestPlanRun`).
- Two judges can differ on a module: an engine accepts instructions that the validator has no rule for, all of which
  the compiler never writes. The engine's verdict goes with the Rust host.
- `tools/vl/compile_cache.vl` has a copy of the cache's rules: which variables count, where the folder is, and what is removed
  from it. The form of its files is its own. The Rust host's copy (`compile_cache.rs`) goes with that host.
- A tool is known by its path, its bytes and what it says of its version, so what else it reads (another program, a file,
  a variable) is not seen. The Rust host knows a tool by the same.
- Which `vl` compiled is known by what the system says of its file, not by its bytes, so two builds to which a file system
  gives the same inode, size and times are taken for one. It ends when a build writes its own digest into the program.
- `tools/vl/engine.vl` finds an engine, reads what a module needs and starts it as `js_engine.rs` does. The Rust copy
  goes with that host. So does its copy of how an `--extern` value is read and refused (`tools/vl/externs.vl`).
- `tools/vl/version.vl` repeats the version of `scripts/vl-host/Cargo.toml`, which goes with that host.
- `pump_session` refuses build flags for a seed that exports `setMemoryPages`, which leaves them to the host. It goes
  when the published seed has no such export.
- `vl test` with no build flag compiles each file through `compile_test_file`, or in the seed's own
  instance (`compiler/cli.vl:cliTestCompileNow`) with no pool. Both go when every test file is a `vl run` session.
- `cli_pump` ignores `--compiler` for `vl std`, a help screen and an unknown command, by a list of its
  own. It goes when the seed `--compiler` names parses those lines too.
- The host finds `--compiler` and `--root` by spelling, so a flag's value spelled as one of them is
  taken for the flag (`vl run -e --compiler a.vl`). It goes when the seed's parse refuses such a value.
