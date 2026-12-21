//! The in-wasm CLI's command-queue pump (docs/cli-design.md): the host ABI handshake, the I/O
//! commands it services, and test-only fault injection.

use std::sync::atomic::{AtomicU64, Ordering};
use wasmtime::*;
use crate::{
    color_ok, compile_cache, EXIT_FAILED, MAIN_THREAD_STACK, note_compiling, note_trap_site,
    seed_unloaded,
};
use crate::commands::{arm_check, codegen_check_file, codegen_check_stores, inlay_probe};
use crate::compile::{
    DIR_QUERY, arm_compile, BytesOut, invalid_claims, LinkOpts, name_heap_types, Names,
    read_guest_str, read_module_key, report_compile, reports_on, RootIn, stage_vl_root_and_cwd,
    staged_root_and_cwd, StrIn, StrOut,
};
use crate::compile_cache::by_module_size;
use crate::engine::{
    copying_seed_engine, finish_guest_profile, maybe_install_gc_stats, print_compile_gc_stats,
    seed_engine,
};
use crate::optimize::{load_staged, real_path};
use crate::program::{GLOBAL_DEFINES, STRICT_DEFINES, STUB_EXTERNS, unused_defines_error};
use crate::seed::{
    compiler_hash, CompilerSource, load_compiler_keep, resolve_compiler, std_source, StdSource,
};
use crate::test_runner::{
    check_pool_parents, check_root_workers, check_roots_pooled, collect_test_file,
    compile_pool_allowed, compile_test_file_pooled, keep_module, keep_modules_dir, parallel_map,
    parallel_map_stack, report_check_run, run_test_file, test_compile_workers, test_engine,
    test_trace_on, test_trace_stamp, test_worker_count, TestFile, TestOutcome, TestRegistry,
};

// ── `vl check` — driven by the in-wasm CLI command-queue (docs/cli-design.md) ──
// The host is a thin PUMP: push argv, then call `cliNext()` until CMD_DONE,
// servicing each raw I/O command (read a file, print a line) and committing the
// result back. ALL policy — arg parsing, running the checker in-module,
// diagnostic formatting, severity gating, the exit code — lives in `cli.vl`
// inside the seed, so it survives the host's planned shrink to a WASI shim.

pub(crate) const CMD_DONE: i32 = 0;
pub(crate) const CMD_LIST_DIR: i32 = 1;
pub(crate) const CMD_READ_FILE: i32 = 2;
const CMD_WRITE_FILE: i32 = 3;
pub(crate) const CMD_PRINT_OUT: i32 = 4;
pub(crate) const CMD_PRINT_ERR: i32 = 5;
const CMD_READ_STDIN: i32 = 6;
pub(crate) const CMD_TEST_STASH: i32 = 7;
const CMD_TEST_COLLECT: i32 = 8;
const CMD_TEST_RUN: i32 = 9;
const CMD_VALIDATE: i32 = 10;
const CMD_TEST_ENQUEUE: i32 = 11;
const CMD_TEST_COMPILE: i32 = 12;
const CMD_CHECK_ENQUEUE: i32 = 13;
const CMD_CHECK_POOL: i32 = 14;
pub(crate) const CMD_CHECK_ROOT_DONE: i32 = 15;
const CMD_READ_FILE_BYTES: i32 = 16;
const CMD_REALPATH: i32 = 17;
const CMD_READ_STDIN_BYTES: i32 = 18;
const CMD_DEFINE: i32 = 19;
// The guest's own cache lookup (`vl type`'s listing): `cliCmdPath` names the action kind and
// `cliCmdData` its key; the reply is staged like a file read. On a miss the host records the
// module reads until CMD_CACHE_PUT hands over `cliCmdData` to store under them.
const CMD_CACHE_GET: i32 = 20;
const CMD_CACHE_PUT: i32 = 21;

// ── TEST-ONLY fault injection ($VL_FAULT_INJECT) ──────────────────────────────
//
// One host-side seam, corrupted on demand, so the validate-and-render path can be
// exercised WITHOUT a live compiler bug.
//
// The path `vl check --codegen` takes when a module does not validate — emit →
// CMD_VALIDATE → `Module::validate` → `cliResult` → `cliValidateCommit(0)` →
// cli.vl's positionless `invalid-module` diagnostic → a non-zero exit — could
// previously only be reached by a program the compiler MISCOMPILES. Its test
// therefore had to name a live defect, and every fix to that defect reddened the
// test and forced someone to find another one; over one day that constant was
// re-pointed five times. Both ways out of that are bad: loosen the assertion until
// something matches, or leave a real defect unfixed to feed a test.
//
// So the corruption is injected BETWEEN emission and validation. The emitter really
// ran, the bytes really came off the `rbyte` channel, wasmtime's real validator
// really rejects them, its real message really crosses back through `cliResult`,
// and cli.vl really renders and really exits non-zero. Only the REASON the bytes
// are bad is synthetic. A test that called the renderer with a canned string, or a
// host that validated a hand-authored `.wasm` handed to it directly, would prove
// none of that wiring — see the design note in tests/vl/check_codegen.test.vl.
//
// It cannot be reached by accident: an unmistakable variable name AND a named
// value, neither of which any normal invocation sets. With the variable unset —
// which is every real run — `fault_injection` returns `None` before touching
// anything, and the seam at CMD_VALIDATE is a single `if` over that `None`.
//
// An UNRECOGNIZED value is a hard error, not a silent no-op. A typo in the value
// would otherwise leave the injecting test measuring nothing while exiting exactly
// the way an uninjected run does — the "test that passes by looking at nothing"
// failure this whole change exists to remove.

/// `$VL_FAULT_INJECT`, checked by `scripts/fault-inject.vl`: unset or empty is `None` (every
/// real run). Called once before the pump loop, so a bad value fails the invocation up front.
pub(crate) fn fault_injection() -> Result<Option<String>> {
    let raw = std::env::var("VL_FAULT_INJECT").unwrap_or_default();
    if raw.is_empty() {
        return Ok(None);
    }
    run_fault_script(&[raw.clone()])?;
    Ok(Some(raw))
}

/// Rewrites `bytes` by `fault` through `scripts/fault-inject.vl`. One entry point, so the
/// three seams cannot disagree about what a fault name means.
pub(crate) fn inject_fault(fault: &str, bytes: &mut Vec<u8>) -> Result<()> {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let tag = format!(
        "vl-fault-{}-{}",
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    );
    let dir = std::env::temp_dir();
    let (input, output) = (dir.join(format!("{tag}.in")), dir.join(format!("{tag}.out")));
    std::fs::write(&input, &bytes[..])?;
    let paths = [&input, &output].map(|p| p.to_string_lossy().into_owned());
    let out = run_fault_script(&[fault.to_string(), paths[0].clone(), paths[1].clone()])
        .and_then(|()| Ok(std::fs::read(&output)?));
    let _ = std::fs::remove_file(&input);
    let _ = std::fs::remove_file(&output);
    *bytes = out?;
    Ok(())
}

/// Runs the checkout's `scripts/fault-inject.vl` with `args` as a child `vl run` of this
/// binary, without `$VL_FAULT_INJECT`: a child, so the compile it makes cannot overwrite the
/// trap attribution this process is keeping. Its refusal becomes this run's error, verbatim.
fn run_fault_script(args: &[String]) -> Result<()> {
    let script = match std_source() {
        (StdSource::Dir(d), _) => d.parent().map(|r| r.join("scripts/fault-inject.vl")),
        _ => None,
    }
    .filter(|p| p.is_file());
    let Some(script) = script else {
        bail!("vl: $VL_FAULT_INJECT needs the checkout's scripts/fault-inject.vl");
    };
    let out = std::process::Command::new(std::env::current_exe()?)
        .arg("run")
        .arg(&script)
        .arg("--")
        .args(args)
        .env_remove("VL_FAULT_INJECT")
        .output()?;
    if !out.status.success() {
        let said = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if said.is_empty() {
            bail!(
                "vl: scripts/fault-inject.vl failed: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            );
        }
        bail!("{said}");
    }
    Ok(())
}

/// The host↔seed contract generation this binary speaks. Checked against the seed's
/// exported `hostAbi()` before the seed is trusted; a mismatch is a hard error.
///
/// Covers the guest→host string element unit, the bulk `Load`/`Store` packing over
/// the staging window, and the `CMD_*` table above. Bump in the SAME commit that
/// changes any of them, and bump `hostAbi()` in `compiler/driver.vl` with it — that
/// function's header carries the generation table and the reasoning.
///
///   1  strings are UTF-32 code points (pre-#1848)
///   2  strings are UTF-8 bytes
pub(crate) const HOST_ABI: i32 = 2;

/// Refuse a seed this binary cannot talk to.
///
/// WHY THIS IS AN ERROR AND NOT A WARNING. The two artifacts do not fail loudly when
/// they disagree — they produce WRONG OUTPUT AT A SUCCESSFUL EXIT CODE. #1848 flipped
/// a string's element unit from a code point to a byte while adding, removing and
/// re-typing nothing, so every export probe still succeeds and the negotiation reports
/// "compatible"; the host then reads `4 * count` bytes where the seed wrote `count`,
/// and the overshoot lands in its own leftover UTF-32 image of the last file it staged,
/// which decodes perfectly. A stale `vl test` printed readable chunks of `std/test.vl`
/// and exited 0, and a working feature was graded as broken on that output.
///
/// A seed exporting nothing here predates the stamp — which is exactly the vintage that
/// produces the bug — so absent is a mismatch, not a pass.
pub(crate) fn check_seed_abi(store: &mut Store<()>, inst: &Instance, source: &CompilerSource) -> Result<()> {
    let seed = inst
        .get_typed_func::<(), i32>(&mut *store, "hostAbi")
        .ok()
        .and_then(|f| f.call(&mut *store, ()).ok());
    if seed == Some(HOST_ABI) {
        return Ok(());
    }
    let seed_line = match seed {
        Some(v) => format!("the seed speaks host ABI {v}"),
        None => "the seed exports no `hostAbi` — it predates ABI versioning (ABI 1 or older)"
            .to_string(),
    };
    // Name the RESOLVED seed: the resolution order is itself the surprise. A
    // DEVELOPMENT build still prefers `./build/vl-compiler.wasm` over anything it
    // was built with; a distribution build takes no filesystem rung at all
    // (`resolve_compiler`), which is what stopped a released binary being two
    // compilers depending on where it ran (D1574).
    let where_ = match source {
        CompilerSource::Path(p) => {
            let meta = std::fs::metadata(p).ok();
            match meta.map(|m| m.len()) {
                Some(n) => format!("{p}  ({n} bytes)"),
                None => p.clone(),
            }
        }
        CompilerSource::Embedded(b) => {
            format!("embedded in this binary ({} bytes)", b.len())
        }
    };
    bail!(
        "compiler seed ABI mismatch — this `vl` binary and this seed cannot talk to each other\n\
         \n\
         \x20 this vl host speaks host ABI {HOST_ABI}\n\
         \x20 {seed_line}\n\
         \x20 seed: {where_}\n\
         \n\
         The host<->seed contract — the string element unit, the bulk Load/Store packing,\n\
         and the CMD_* command table (docs/internals/cli-design.md) — changed between\n\
         these two builds. Running them together produces WRONG OUTPUT at a successful\n\
         exit code, not a crash, so this is an error rather than a warning.\n\
         \n\
         Fix one of:\n\
         \x20 rebuild the seed for this host    scripts/refresh-compiler.sh\n\
         \x20 fetch a matching rolling seed     scripts/fetch-seed.sh\n\
         \x20 rebuild the host for this seed    (cd scripts/vl-host && cargo build --release)\n\
         \x20 point at a matching seed          --compiler <a seed that speaks ABI {HOST_ABI}>\n\
         \n\
         `vl --version` names the seed and the std this binary resolved, and which\n\
         rung each came from."
    )
}

/// Read a string payload via a bare `<prefix>Len()` / `<prefix>At(j)` accessor pair
/// (one UTF-32 code point per `At`) off an instance that is NOT the compiler — a
/// `vl test` module's `vltFailLen`/`vltFailAt`, whose exports come from `std:test`
/// and carry no bulk twin. Payloads inside the compiler go through `StrOut`, which
/// takes the bulk path when the seed offers one.
pub(crate) fn read_cli_str(
    store: &mut Store<()>,
    len: &TypedFunc<(), i32>,
    at: &TypedFunc<i32, i32>,
) -> Result<String> {
    let n = len.call(&mut *store, ())?;
    read_guest_str(n, |j| Ok(at.call(&mut *store, j)?))
}

/// Windows only: a host path argument (`compiler\entry.vl`) is handed to the guest with `/`
/// separators. Module keys are `/`-separated (the guest joins a relative import onto its
/// importer's directory by splitting at `/`), and Windows reads a `/` path as well as a `\` one.
/// Only an argument that names a `.vl` file or an existing path is touched, and everything
/// from a literal `--` onward belongs to the program and passes through unchanged.
fn slash_path_args(args: &[String]) -> Vec<String> {
    let sep = args.iter().position(|a| a == "--").unwrap_or(args.len());
    args.iter()
        .enumerate()
        .map(|(i, a)| {
            let is_path = i < sep
                && a.contains('\\')
                && (a.ends_with(".vl") || std::path::Path::new(a).exists());
            if cfg!(windows) && is_path {
                a.replace('\\', "/")
            } else {
                a.clone()
            }
        })
        .collect()
}

/// `vl check` (and, later, every subcommand) over the command-queue pump. The host
/// performs only raw mechanism: load the compiler module, resolve the compiler
/// path + TTY colour, stream argv in, then loop servicing file reads and line
/// prints until the VL program reports CMD_DONE, and exit with its code.
pub(crate) fn cli_pump(args: &[String]) -> Result<()> {
    use std::io::IsTerminal;
    let args = &slash_path_args(args)[..];
    // `vl test` stages the `--extern`s the seed hands over (CMD_DEFINE) for every test module,
    // and stubs an extern none supplies.
    if args.first().map(String::as_str) == Some("test") {
        STRICT_DEFINES.store(false, Ordering::Relaxed);
        STUB_EXTERNS.store(true, Ordering::Relaxed);
    }
    // The seed to load is the one `--compiler` names: the one flag the host reads.
    let mut compiler: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--compiler" {
            compiler = args.get(i + 1).cloned();
            i += 1;
        }
        i += 1;
    }
    let compiler = resolve_compiler(compiler);
    if args.first().map(String::as_str) == Some("check")
        && std::env::var("VL_INLAY_PROBE").is_ok_and(|v| v == "1")
    {
        return inlay_probe(args, &compiler);
    }

    // TEST-ONLY, and `None` on every real run — see the `$VL_FAULT_INJECT` block
    // above CMD_VALIDATE. Read HERE rather than at the seam so an unrecognized
    // value fails the invocation up front instead of at whichever file first
    // validates (and never, on a run that validates nothing).
    let fault = fault_injection()?;

    // TTY + NO_COLOR + TERM is host mechanism; the VL formatter can't probe isatty, so the
    // resolved `auto` rides in as a trailing `--color=always|never`. A caller's own `--color=`
    // is checked and applied by the seed.
    let color_arg = if color_ok(std::io::stdout().is_terminal()) {
        "--color=always"
    } else {
        "--color=never"
    };

    let gc_stats = maybe_install_gc_stats();
    let mut code = if args.first().map(String::as_str) == Some("check") {
        check_cached(args, &compiler, color_arg, fault.as_deref())?
    } else {
        pump_session(args, &compiler, color_arg, fault.as_deref(), &mut PumpOut::default())?
    };
    finish_guest_profile();
    if gc_stats {
        print_compile_gc_stats();
    }
    if let Some(msg) = unused_defines_error() {
        eprintln!("vl test: {msg}");
        code = code.max(EXIT_FAILED);
    }
    std::process::exit(code);
}

/// What a pump session prints. By default each line goes straight to its stream; under the
/// compile cache (`capture`) the lines are kept in order instead, as a `check` action's
/// result, and `side_effect` notes a run that wrote a file or read stdin, which stores nothing.
#[derive(Default)]
pub(crate) struct PumpOut {
    pub(crate) capture: Option<Vec<(bool, String)>>,
    pub(crate) side_effect: bool,
    /// How many commands the guest issued other than printing and finishing.
    pub(crate) requests: usize,
}

impl PumpOut {
    /// Raw stdout text (no added newline).
    fn out(&mut self, data: String) -> Result<()> {
        match self.capture.as_mut() {
            Some(lines) => lines.push((false, data)),
            None => {
                use std::io::Write;
                write!(std::io::stdout(), "{data}")?;
            }
        }
        Ok(())
    }

    /// One stderr line (a newline is added).
    fn err(&mut self, line: String) -> Result<()> {
        match self.capture.as_mut() {
            Some(lines) => lines.push((true, line)),
            None => {
                use std::io::Write;
                writeln!(std::io::stderr(), "{line}")?;
            }
        }
        Ok(())
    }
}

/// Print captured lines exactly as a streaming session would have.
pub(crate) fn print_pump_lines(lines: &[(bool, String)]) {
    use std::io::Write;
    let (mut out, mut err) = (std::io::stdout(), std::io::stderr());
    for (to_err, text) in lines {
        let _ = if *to_err {
            out.flush().and_then(|_| writeln!(err, "{text}"))
        } else {
            err.flush().and_then(|_| write!(out, "{text}"))
        };
    }
    let _ = out.flush();
    let _ = err.flush();
}

/// A whole `vl check` run as one compile-cache action (kind `check`): keyed on the
/// seed, the argv the guest is given (with the synthetic `--color=`), the VL root and the cwd; its
/// transcript is every module read, root query and directory listing of the run and of its
/// pool workers. The result is the printed lines in order and the exit code. A run that wrote
/// a file (`--fix`, `--write-baseline`) or read stdin is never stored, so a hit never stands in
/// for a write: by the transcript argument a hit's run would have written nothing either.
fn check_cached(
    args: &[String],
    compiler: &CompilerSource,
    color_arg: &str,
    fault: Option<&str>,
) -> Result<i32> {
    let action = compile_cache::Action::new("check", || {
        let (root, cwd) = staged_root_and_cwd();
        let mut argv: Vec<&str> = args.iter().map(String::as_str).collect();
        argv.push(color_arg);
        Some(vec![
            compiler_hash(compiler)?.to_vec(),
            argv.join("\0").into_bytes(),
            root.into_bytes(),
            cwd.into_bytes(),
        ])
    })
    .map(compile_cache::Action::process_wide);
    if action.is_none() {
        return pump_session(args, compiler, color_arg, fault, &mut PumpOut::default());
    }
    let run = compile_cache::serve(
        action.as_ref(),
        &read_module_key,
        || {
            let mut sink = PumpOut { capture: Some(Vec::new()), side_effect: false, requests: 0 };
            match pump_session(args, compiler, color_arg, fault, &mut sink) {
                Ok(code) => Ok((code, sink)),
                Err(e) => {
                    print_pump_lines(sink.capture.as_deref().unwrap_or_default());
                    Err(e)
                }
            }
        },
        |r| {
            let (code, sink) = r.as_ref().ok()?;
            (!sink.side_effect).then(|| pack_check_result(*code, sink))
        },
        |bytes| match unpack_check_result(&bytes) {
            Some(r) => Ok(r),
            None => {
                eprintln!("vl: compile cache: a malformed cached check result");
                std::process::exit(compile_cache::EXIT_CACHE_MISMATCH);
            }
        },
    )?;
    let (code, sink) = run;
    print_pump_lines(sink.capture.as_deref().unwrap_or_default());
    Ok(code)
}

/// A `check` result as one stored blob: the exit code, then per printed line its stream
/// (`0` stdout, `1` stderr), its length and its text.
pub(crate) fn pack_check_result(code: i32, sink: &PumpOut) -> Vec<u8> {
    let mut v = code.to_le_bytes().to_vec();
    for (to_err, text) in sink.capture.as_deref().unwrap_or_default() {
        v.push(*to_err as u8);
        v.extend_from_slice(&(text.len() as u64).to_le_bytes());
        v.extend_from_slice(text.as_bytes());
    }
    v
}

pub(crate) fn unpack_check_result(b: &[u8]) -> Option<(i32, PumpOut)> {
    let code = i32::from_le_bytes(b.get(..4)?.try_into().ok()?);
    let mut lines = Vec::new();
    let mut at = 4;
    while at < b.len() {
        let to_err = match b[at] {
            0 => false,
            1 => true,
            _ => return None,
        };
        let n = u64::from_le_bytes(b.get(at + 1..at + 9)?.try_into().ok()?) as usize;
        let text = b.get(at + 9..(at + 9).checked_add(n)?)?;
        lines.push((to_err, String::from_utf8(text.to_vec()).ok()?));
        at += 9 + n;
    }
    Some((code, PumpOut { capture: Some(lines), side_effect: false, requests: 0 }))
}

/// One pump session in a fresh compiler instance: load the compiler, stage argv (with
/// `color_arg` last), the VL root and the cwd, then service commands until CMD_DONE, printing
/// through `sink`. Returns the guest's exit code.
pub(crate) fn pump_session(
    args: &[String],
    compiler: &CompilerSource,
    color_arg: &str,
    fault: Option<&str>,
    sink: &mut PumpOut,
) -> Result<i32> {
    use std::io::Write;
    // A COLLECTING collector: the copying engine `vl build`/`vl run` compile under, so the
    // two load one `.cwasm` sidecar (`copying_seed_engine`). The pump drives one
    // compiler instance across every file a directory walk finds, so its garbage grows
    // with the FILE COUNT; under the null collector the heap only ever grows and a walk
    // of a few dozen files dies with `wasm trap: allocation size too large`. Two copies
    // of this repo's own `compiler/` (54 files) were enough.
    let engine = match std::env::var("VL_PUMP_GC").ok().as_deref() {
        Some("null") => seed_engine(Collector::Null)?,
        Some("refcount") => seed_engine(Collector::DeferredReferenceCounting)?,
        _ => copying_seed_engine()?,
    };
    // The seed reads the command line, so one that does not load ends the run with the remedy.
    let ((mut store, inst), compiler_module) = match load_compiler_keep(&engine, compiler) {
        Ok(loaded) => loaded,
        Err(e) if e.chain().any(|c| c.downcast_ref::<Trap>().is_some()) => return Err(e),
        Err(e) => seed_unloaded(e),
    };
    if args.first().map(String::as_str) == Some("args")
        && inst.get_typed_func::<(), i32>(&mut store, "cliArgsParses").is_err()
    {
        bail!("this compiler seed predates the command-line parser (no `cliArgsParses` export)");
    }

    let arg_reset = inst.get_typed_func::<(), i32>(&mut store, "cliArgReset")?;
    let arg_push = inst.get_typed_func::<i32, i32>(&mut store, "cliArgPush")?;
    let arg_commit = inst.get_typed_func::<(), i32>(&mut store, "cliArgCommit")?;
    arg_reset.call(&mut store, ())?;
    for a in args {
        for ch in a.chars() {
            arg_push.call(&mut store, ch as i32)?;
        }
        arg_commit.call(&mut store, ())?;
    }
    for ch in color_arg.chars() {
        arg_push.call(&mut store, ch as i32)?;
    }
    arg_commit.call(&mut store, ())?;

    stage_vl_root_and_cwd(&mut store, &inst)?;
    let keep_dir = keep_modules_dir(&mut store, &inst)?;
    // A `--codegen` check arms its instance as `vl run` arms a compile, so its verdict is run's
    // whether or not the cache is on; names (a strippable tail) only when run reuses the module.
    let reuse_file = codegen_check_file(args);
    let codegen = args.first().map(String::as_str) == Some("check")
        && args.iter().any(|a| a == "--codegen");
    if codegen {
        let names = if reuse_file.is_some() { Names::Full } else { Names::Off };
        arm_compile(&mut store, &inst, names, LinkOpts::default())?;
    } else {
        arm_check(&mut store, &inst)?;
    }
    // `vl test`'s compile pool. A seed without the export compiles every test file in
    // this one instance, as before the pool existed.
    if compile_pool_allowed() {
        if let Ok(stage) = inst.get_typed_func::<i32, i32>(&mut store, "cliTestPoolStage") {
            stage.call(&mut store, 1)?;
        }
    }
    // `vl check`'s root pool, the same way: a seed without it checks every root here.
    if compile_pool_allowed() {
        if let Ok(stage) = inst.get_typed_func::<(i32, i32), i32>(&mut store, "cliCheckPoolStage")
        {
            stage.call(&mut store, (1, -1))?;
        }
    }

    let next = inst.get_typed_func::<(), i32>(&mut store, "cliNext")?;
    let cmd_path = StrOut::probe(&mut store, &inst, "cliCmdPath")?;
    let cmd_data = StrOut::probe(&mut store, &inst, "cliCmdData")?;
    let result_in = StrIn::probe(&mut store, &inst, "cliResult")?;
    let file_commit = inst.get_typed_func::<i32, i32>(&mut store, "cliFileCommit")?;
    let root_in = RootIn::probe(&mut store, &inst);
    let dir_name_push =inst.get_typed_func::<i32, i32>(&mut store, "cliDirNamePush")?;
    let dir_entry_push = inst.get_typed_func::<i32, i32>(&mut store, "cliDirEntryPush")?;
    let dir_commit = inst.get_typed_func::<i32, i32>(&mut store, "cliDirCommit")?;
    let exit_code = inst.get_typed_func::<(), i32>(&mut store, "cliExitCode")?;

    // `vl test` state: the modules the brain has handed over (CMD_TEST_STASH), then
    // what collection learned about each (CMD_TEST_COLLECT), reused by the run.
    let mut test_files: Vec<TestFile> = Vec::new();
    let mut test_queue: Vec<String> = Vec::new();
    let mut test_regs: Vec<TestRegistry> = Vec::new();
    let mut test_engine_slot: Option<Engine> = None;
    let mut check_queue: Vec<(String, i32)> = Vec::new();
    // The open guest lookup, and whether the session had already done something a replay
    // cannot re-ask when it was opened: one done since then means its result is not stored.
    let mut guest_pending: Option<(compile_cache::GuestPending, bool)> = None;

    loop {
        let step = next.call(&mut store, ());
        if step.is_err() {
            note_trap_site(&mut store, &inst);
        }
        let cmd = step?;
        if !matches!(cmd, CMD_DONE | CMD_PRINT_OUT | CMD_PRINT_ERR) {
            sink.requests += 1;
        }
        match cmd {
            CMD_DONE => break,
            CMD_LIST_DIR => {
                // List one directory (no recursion, no skip-list, no glob — all VL
                // policy). `cliDirCommit(1)` when the path is a directory (entries
                // streamed first), `0` when it is a file or does not exist, so the
                // VL program can classify a file-vs-directory target.
                // Served through `read_module_key`, so a compile-cache recording sees it.
                let path = cmd_path.read(&mut store)?;
                match read_module_key(&format!("{DIR_QUERY}{path}")) {
                    Some(listing) => {
                        for entry in listing.split_terminator('\0') {
                            let mut chars = entry.chars();
                            let is_dir = chars.next() == Some('1');
                            for ch in chars {
                                dir_name_push.call(&mut store, ch as i32)?;
                            }
                            dir_entry_push.call(&mut store, if is_dir { 1 } else { 0 })?;
                        }
                        dir_commit.call(&mut store, 1)?;
                    }
                    None => {
                        // Not a directory (a file, or missing) — no entries.
                        dir_commit.call(&mut store, 0)?;
                    }
                }
            }
            CMD_READ_FILE => {
                let path = cmd_path.read(&mut store)?;
                // The pump compiles what it is handed, so the file most recently
                // delivered is the one a trap after this point died inside — the
                // closest the HOST can get to a name the guest owns. A `std:` key
                // is EXCLUDED: it is a dependency of the file under compilation,
                // never the thing a reporter should be told to send.
                if !path.starts_with("std:") {
                    note_compiling(&path);
                }
                // A missing file commits `found = 0` (the VL program raises its own
                // unresolvable-import / cannot-read diagnostic).
                RootIn::note(&root_in, &mut store, &path)?;
                let data = read_module_key(&path);
                match data {
                    Some(s) => {
                        result_in.send(&mut store, &s)?;
                        file_commit.call(&mut store, 1)?;
                    }
                    None => {
                        file_commit.call(&mut store, 0)?;
                    }
                }
            }
            CMD_WRITE_FILE => {
                // Write the formatted (or fixed) contents back to disk. Path +
                // data both ride the current-command payload.
                let path = cmd_path.read(&mut store)?;
                let data = cmd_data.read(&mut store)?;
                sink.side_effect = true;
                std::fs::write(&path, data.as_bytes())
                    .map_err(|e| Error::from(e).context(format!("writing `{path}`")))?;
            }
            CMD_READ_STDIN => {
                // `… | vl fmt` — slurp stdin and commit it like a file read. A text read: stdin
                // that is not UTF-8 stops the run naming its first bad byte, never replaced or
                // dropped; a caller that wants bytes asks CMD_READ_STDIN_BYTES.
                use std::io::Read;
                sink.side_effect = true;
                let mut raw = Vec::new();
                std::io::stdin().read_to_end(&mut raw)?;
                match String::from_utf8(raw) {
                    Ok(s) => {
                        result_in.send(&mut store, &s)?;
                        file_commit.call(&mut store, 1)?;
                    }
                    Err(e) => {
                        let sub = args.first().map_or("", String::as_str);
                        sink.err(format!(
                            "vl {sub}: stdin is not UTF-8: invalid byte at offset {}",
                            e.utf8_error().valid_up_to()
                        ))?;
                        return Ok(EXIT_FAILED);
                    }
                }
            }
            CMD_CACHE_GET => {
                // The guest names the kind and the key; the host adds the seed's hash, the root
                // and the cwd, and serves the cache (thin-host: it decides nothing).
                let kind = cmd_path.read(&mut store)?;
                let key = cmd_data.read(&mut store)?;
                if let Some((p, _)) = guest_pending.take() {
                    p.abandon();
                }
                let action = compile_cache::Action::new(&kind, || {
                    let (root, cwd) = staged_root_and_cwd();
                    Some(vec![
                        compiler_hash(compiler)?.to_vec(),
                        key.clone().into_bytes(),
                        root.into_bytes(),
                        cwd.into_bytes(),
                    ])
                });
                match action.map(|a| a.guest_get(&read_module_key)) {
                    Some(compile_cache::GuestGet::Hit(bytes)) => {
                        result_in.send(&mut store, &String::from_utf8_lossy(&bytes))?;
                        file_commit.call(&mut store, 1)?;
                    }
                    Some(compile_cache::GuestGet::Miss(p)) => {
                        guest_pending = Some((p, sink.side_effect));
                        file_commit.call(&mut store, 0)?;
                    }
                    None => {
                        file_commit.call(&mut store, 0)?;
                    }
                }
            }
            CMD_CACHE_PUT => {
                let data = cmd_data.read(&mut store)?;
                if let Some((p, side_before)) = guest_pending.take() {
                    if sink.side_effect && !side_before {
                        p.abandon();
                    } else {
                        p.put(data.as_bytes());
                    }
                }
            }
            CMD_DEFINE => {
                // One `vl test --extern NAME=VALUE`, already checked by the seed.
                sink.side_effect = true;
                let spec = cmd_data.read(&mut store)?;
                if let Some((name, value)) = spec.split_once('=') {
                    GLOBAL_DEFINES.lock().unwrap().push((name.to_string(), value.to_string()));
                }
            }
            CMD_READ_STDIN_BYTES => {
                // Stdin's raw bytes into `cliBytesIn`, as CMD_READ_FILE_BYTES stages a file's.
                use std::io::Read;
                sink.side_effect = true;
                let mut raw = Vec::new();
                std::io::stdin().read_to_end(&mut raw)?;
                let reset = inst.get_typed_func::<(), i32>(&mut store, "cliBytesInReset")?;
                let load = inst.get_typed_func::<i32, i32>(&mut store, "cliBytesInLoad")?;
                reset.call(&mut store, ())?;
                load_staged(&mut store, &inst, &load, &raw)?;
                file_commit.call(&mut store, 1)?;
            }
            CMD_READ_FILE_BYTES => {
                // Raw bytes through the staging memory into `cliBytesIn`; a miss commits 0. Not a
                // recorded read, so a run that issues it stores nothing.
                sink.side_effect = true;
                let path = cmd_path.read(&mut store)?;
                match std::fs::read(&path) {
                    Ok(bytes) => {
                        let reset = inst.get_typed_func::<(), i32>(&mut store, "cliBytesInReset")?;
                        let load = inst.get_typed_func::<i32, i32>(&mut store, "cliBytesInLoad")?;
                        reset.call(&mut store, ())?;
                        load_staged(&mut store, &inst, &load, &bytes)?;
                        file_commit.call(&mut store, 1)?;
                    }
                    Err(_) => {
                        file_commit.call(&mut store, 0)?;
                    }
                }
            }
            CMD_REALPATH => {
                sink.side_effect = true;
                let path = cmd_path.read(&mut store)?;
                match real_path(&path) {
                    Some(real) => {
                        result_in.send(&mut store, &real)?;
                        file_commit.call(&mut store, 1)?;
                    }
                    None => {
                        file_commit.call(&mut store, 0)?;
                    }
                }
            }
            CMD_PRINT_OUT => {
                // Raw stdout (no added newline) — formatted source carries its own
                // trailing newline, so `vl fmt` output stays byte-exact.
                let data = cmd_data.read(&mut store)?;
                sink.out(data)?;
            }
            CMD_PRINT_ERR => {
                let line = cmd_data.read(&mut store)?;
                sink.err(line)?;
            }
            CMD_TEST_STASH => {
                // The brain just emitted a test module; keep its bytes. They come
                // back off the driver's own readback channel — the same `rbyte`
                // `Len`/`At`/`Store` triple `vl build` reads — so nothing new
                // crosses.
                let path = cmd_path.read(&mut store)?;
                let bytes = BytesOut::probe(&mut store, &inst, "rbyte")?.read(&mut store)?;
                test_files.push(TestFile { path, bytes });
            }
            CMD_TEST_ENQUEUE => {
                test_queue.push(cmd_path.read(&mut store)?);
            }
            CMD_TEST_COMPILE => {
                // Compile every queued file, each in a fresh compiler instance of its
                // own, and commit the outcomes back IN QUEUE ORDER — stashing the
                // modules in that order too, which is the stash order the collect and
                // run phases attribute by. The first compiler failure, in queue order,
                // fails the run as the serial compile would have.
                let jobs = inst.get_typed_func::<(), i32>(&mut store, "cliTestJobsWanted")?;
                let workers = test_compile_workers(jobs.call(&mut store, ())?, test_queue.len());
                if test_trace_on() {
                    eprintln!("vl-test-trace workers phase=compile n={workers}");
                }
                let commit =
                    inst.get_typed_func::<i32, i32>(&mut store, "cliTestCompiledCommit")?;
                let trace = test_trace_on();
                let epoch = std::time::Instant::now();
                let queue = std::mem::take(&mut test_queue);
                // The seed names the worker's flags, the colour it resolved last; an older seed
                // leaves the colour to the host's.
                let resolved = cmd_data.read(&mut store)?;
                let last = resolved.rsplit('\n').next().unwrap_or_default();
                let color_arg = if last.starts_with("--color=") { &resolved } else { color_arg };
                let outcomes =
                    parallel_map_stack(queue.len(), workers, Some(MAIN_THREAD_STACK), |i| {
                        let start_us = epoch.elapsed().as_micros();
                        let r = compile_test_file_pooled(
                            &engine,
                            &compiler_module,
                            &compiler,
                            &queue[i],
                            color_arg,
                        );
                        if trace {
                            test_trace_stamp("compile", i, start_us, epoch.elapsed().as_micros());
                        }
                        r
                    });
                for (path, outcome) in queue.into_iter().zip(outcomes) {
                    match outcome {
                        Err(e) => {
                            note_compiling(&path);
                            return Err(e);
                        }
                        Ok(Ok(bytes)) => {
                            test_files.push(TestFile { path, bytes });
                            commit.call(&mut store, 0)?;
                        }
                        Ok(Err(text)) => {
                            result_in.send(&mut store, &text)?;
                            commit.call(&mut store, 1)?;
                        }
                    }
                }
            }
            CMD_CHECK_ENQUEUE => {
                let path = cmd_path.read(&mut store)?;
                let from_dir = cmd_data.read(&mut store)?.parse::<i32>().unwrap_or(0);
                check_queue.push((path, from_dir));
            }
            CMD_CHECK_POOL => {
                // Check every queued root, each in a fresh compiler instance given this
                // run's argv, and commit the outcomes back IN QUEUE ORDER: the brain folds
                // each payload in where checking the root itself would have reported it,
                // and checks any root whose worker handed none back itself.
                let workers = check_root_workers(check_queue.len());
                if test_trace_on() {
                    eprintln!("vl-test-trace workers phase=check n={workers}");
                }
                let commit =
                    inst.get_typed_func::<i32, i32>(&mut store, "cliCheckPooledCommit")?;
                let mut argv: Vec<String> = args.to_vec();
                argv.push(color_arg.to_string());
                let queue = std::mem::take(&mut check_queue);
                // One worker would only move the work into a second instance, so
                // `VL_JOBS=1` (or no memory for two) keeps every root in this one.
                let outcomes: Vec<Option<String>> = if workers <= 1 {
                    queue.iter().map(|_| None).collect()
                } else {
                    let parents = check_pool_parents(&mut store, &inst, queue.len());
                    check_roots_pooled(
                        &engine,
                        &compiler_module,
                        &compiler,
                        &argv,
                        &queue,
                        &parents,
                        workers,
                    )
                };
                for outcome in outcomes {
                    match outcome {
                        Some(payload) => {
                            result_in.send(&mut store, &payload)?;
                            commit.call(&mut store, 0)?;
                        }
                        None => {
                            commit.call(&mut store, 1)?;
                        }
                    }
                }
            }
            CMD_TEST_COLLECT => {
                // Instantiate every stashed module in parallel (this is where the
                // Cranelift compile lands) and commit each registry back IN STASH
                // ORDER — the brain attributes names to files by commit order.
                let jobs = inst.get_typed_func::<(), i32>(&mut store, "cliTestJobsWanted")?;
                let workers = test_worker_count(jobs.call(&mut store, ())?);
                if test_trace_on() {
                    eprintln!("vl-test-trace workers phase=collect n={workers}");
                }
                let name_push = inst.get_typed_func::<i32, i32>(&mut store, "cliTestNamePush")?;
                let name_commit =
                    inst.get_typed_func::<i32, i32>(&mut store, "cliTestNameCommit")?;
                let file_commit =
                    inst.get_typed_func::<i32, i32>(&mut store, "cliTestFileCommit")?;
                // Probed, so a seed that predates them still runs: without `cliTestTopOutPush`
                // a top level's output has nowhere to go, and without the other nothing streams.
                let top_push = inst
                    .get_typed_func::<i32, i32>(&mut store, "cliTestTopOutPush")
                    .ok();
                let stream = match inst.get_typed_func::<(), i32>(&mut store, "cliTestStreamWanted")
                {
                    Ok(f) => f.call(&mut store, ())? != 0,
                    Err(_) => false,
                };
                let engine_t = test_engine(&mut test_engine_slot)?;
                let trace = test_trace_on();
                let epoch = std::time::Instant::now();
                test_regs = parallel_map(test_files.len(), workers, |i| {
                    let start_us = epoch.elapsed().as_micros();
                    let reg = collect_test_file(&engine_t, &test_files[i], stream);
                    if trace {
                        test_trace_stamp("collect", i, start_us, epoch.elapsed().as_micros());
                    }
                    reg
                });
                for reg in &test_regs {
                    for (name, skip) in reg.names.iter().zip(reg.skips.iter()) {
                        for ch in name.chars() {
                            name_push.call(&mut store, ch as i32)?;
                        }
                        name_commit.call(&mut store, *skip)?;
                    }
                    let status = if reg.error.is_empty() { 0 } else { 1 };
                    if status != 0 {
                        result_in.send(&mut store, &reg.error)?;
                    }
                    if let Some(push) = &top_push {
                        for ch in reg.top_output.chars() {
                            push.call(&mut store, ch as i32)?;
                        }
                    }
                    file_commit.call(&mut store, status)?;
                }
            }
            CMD_TEST_RUN => {
                // Read the plan the brain built, group it by file (one instance per
                // file), run the files across the pool, and commit the outcomes back
                // in PLAN order so the report is deterministic.
                let jobs = inst.get_typed_func::<(), i32>(&mut store, "cliTestJobsWanted")?;
                let workers = test_worker_count(jobs.call(&mut store, ())?);
                if test_trace_on() {
                    eprintln!("vl-test-trace workers phase=run n={workers}");
                }
                let plan_count = inst.get_typed_func::<(), i32>(&mut store, "cliTestPlanCount")?;
                let plan_file = inst.get_typed_func::<i32, i32>(&mut store, "cliTestPlanFile")?;
                let plan_test = inst.get_typed_func::<i32, i32>(&mut store, "cliTestPlanTest")?;
                let out_push = inst.get_typed_func::<i32, i32>(&mut store, "cliTestOutPush")?;
                let res_commit =
                    inst.get_typed_func::<(i32, i32), i32>(&mut store, "cliTestResultCommit")?;
                let n = plan_count.call(&mut store, ())?;
                let mut per_file: Vec<Vec<(usize, i32)>> =
                    (0..test_regs.len()).map(|_| Vec::new()).collect();
                for k in 0..n {
                    let f = plan_file.call(&mut store, k)? as usize;
                    let t = plan_test.call(&mut store, k)?;
                    if f < per_file.len() {
                        per_file[f].push((k as usize, t));
                    }
                }
                let engine_t = test_engine(&mut test_engine_slot)?;
                let trace = test_trace_on();
                let epoch = std::time::Instant::now();
                let batches = parallel_map(per_file.len(), workers, |i| {
                    let start_us = epoch.elapsed().as_micros();
                    let batch = run_test_file(&engine_t, &test_regs[i], &per_file[i]);
                    if trace {
                        test_trace_stamp("run", i, start_us, epoch.elapsed().as_micros());
                    }
                    batch
                });
                let mut outcomes: Vec<Option<TestOutcome>> =
                    (0..n as usize).map(|_| None).collect();
                for batch in batches {
                    for (k, outcome) in batch {
                        if k < outcomes.len() {
                            outcomes[k] = Some(outcome);
                        }
                    }
                }
                for (k, slot) in outcomes.into_iter().enumerate() {
                    let outcome = slot.unwrap_or(TestOutcome {
                        status: 1,
                        message: "the runner produced no result for this test".to_string(),
                        output: String::new(),
                    });
                    if !outcome.message.is_empty() {
                        result_in.send(&mut store, &outcome.message)?;
                    }
                    for ch in outcome.output.chars() {
                        out_push.call(&mut store, ch as i32)?;
                    }
                    res_commit.call(&mut store, (k as i32, outcome.status))?;
                }
            }
            CMD_VALIDATE => {
                // `vl check --codegen` just emitted a module for the current file.
                // Run the engine's validator over it and hand the verdict back.
                //
                // This is the SAME check `vl build` runs over the file it wrote
                // (`validate_written_module`) and the one `vl run` fails on, and it
                // closes the gap that header comment used to describe: `--codegen`
                // ran the emitter and reported nothing about the module's validity,
                // so a program that could not load passed the gate that promises it
                // will lower. Nothing new crosses the boundary — the bytes come off
                // the driver's own `rbyte` readback channel, exactly as
                // CMD_TEST_STASH reads them.
                //
                // In memory, not off disk — same as `vl build`'s own unoptimized
                // path since D1678. There is no artifact here and no `-O` rung to
                // cover, so the emitter's own bytes ARE what a caller would run.
                //
                // The commit is probed HERE, not up front with the rest of the pump
                // exports, so a seed that predates this command — and therefore
                // never issues it — still runs under this host.
                let validate_commit =
                    inst.get_typed_func::<i32, i32>(&mut store, "cliValidateCommit")?;
                if reports_on() {
                    let p = cmd_path.read(&mut store)?;
                    report_compile(&inst, &mut store, &p);
                }
                let mut bytes = BytesOut::probe(&mut store, &inst, "rbyte")?.read(&mut store)?;
                // THE SEAM. Between the emitter's bytes and the engine's verdict,
                // and nowhere else — everything below this line is the real path.
                // `fault` is `None` unless $VL_FAULT_INJECT named this fault.
                if let Some(f) = fault {
                    inject_fault(f, &mut bytes)?;
                }
                // As `vl build` refuses it: a claim that recorded a refusal beside a written module.
                let verdict = match invalid_claims(&mut store, &inst, 2) {
                    Some(bug) => Err(bug),
                    None => by_module_size(bytes.len(), || Module::validate(&engine, &bytes))
                        .map_err(|e| format!("{e}")),
                };
                match verdict {
                    Ok(()) => {
                        if let Some(dir) = &keep_dir {
                            keep_module(dir, &cmd_path.read(&mut store)?, &bytes)?;
                        }
                        // Only a compile that returned 0: a late emit refusal can leave a
                        // module that validates. A seed without `cliCompileRc` stores nothing.
                        let compiled_clean = inst
                            .get_typed_func::<(), i32>(&mut store, "cliCompileRc")
                            .is_ok_and(|f| f.call(&mut store, ()).is_ok_and(|rc| rc == 0));
                        if let (Some(f), None, true) = (reuse_file, fault, compiled_clean) {
                            if cmd_path.read(&mut store)? == f {
                                codegen_check_stores(compiler, f, &bytes);
                            }
                        }
                        validate_commit.call(&mut store, 1)?;
                    }
                    Err(text) => {
                        let text =
                            name_heap_types(&bytes, &text, &mut store, &inst).unwrap_or(text);
                        result_in.send(&mut store, &text)?;
                        validate_commit.call(&mut store, 0)?;
                    }
                }
            }
            other => bail!("vl: unknown CLI command {other} from the wasm pump"),
        }
    }
    // A guest that stopped between its lookup and its result (an unreadable file) stores nothing.
    if let Some((p, _)) = guest_pending.take() {
        p.abandon();
    }
    std::io::stdout().flush().ok();
    std::io::stderr().flush().ok();
    // AFTER the last guest call, and before the `exit` that keeps `main`'s own
    // `finish_guest_profile` from ever running on this path.
    let code = exit_code.call(&mut store, ())?;
    if args.first().map(String::as_str) == Some("check") {
        report_check_run(&mut store, &inst);
    }
    Ok(code)
}
