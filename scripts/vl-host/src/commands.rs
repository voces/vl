//! The `vl run`, `vl run --batch`, `vl build` and inlay-probe commands, which drive the seed,
//! the optimizer and the program runner.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use wasmtime::*;
use crate::engine::CASE_DEADLINE;
use crate::compile::phase;
use crate::{color_ok, CommandLine, compile_cache, EXIT_USAGE, from_compiler, js_engine, Palette};
use crate::compile::{
    arm_cls_census, arm_opaque_snames, arm_test_fault, bare_refusal, compile_vl_instance,
    compile_vl_located, DiagStyle, HEAP_BASE_DEFAULT, INLINE_ENTRY, ir_shadow_on, KEEP_INVALID,
    LinkOpts, locate_invalid_module, Names, pack_compile, read_guest_str, read_module_key,
    read_utf8, stage_program, stage_vl_root_and_cwd, staged_root_and_cwd, stale_seed_for, StrOut,
    unpack_compile, usage_exit,
};
use crate::compile_cache::{by_module_size, hex, sha256, user_module};
use crate::engine::{
    arm_guest_fuel, arm_seed_store, BATCH_GC_HEAP_INITIAL, begin_program_profile, compile_collector,
    compile_end_live, compile_engine, copying_seed_engine, finish_gc_stats, gc_engine_config,
    gc_heap_initial, maybe_install_gc_stats, print_compile_gc_stats, ProgramProfile, run_collector,
    RUN_GC_HEAP_INITIAL, seed_engine, start_guest_profile,
};
use crate::floor::{PROGRAM_STDIN, set_program_args};
use crate::optimize::{
    binaryen_tool, disassemble_to_wat, heap_base_above, opt_pipe_options, opt_pipeline,
    optimize_in_place, section_op, SectionOp, src_rows_load, src_rows_move, strip_src,
    with_compiler, write_source_map,
};
use crate::program::{
    GLOBAL_DEFINES, run_compiled, run_program, run_program_with, stdout_or_stop, STRICT_DEFINES,
    unused_defines_error,
};
use crate::pump::{check_seed_abi, fault_injection, inject_fault};
use crate::seed::{compiler_hash, CompilerSource, load_compiler, resolve_compiler, seed_module};

/// Each input's output name in `--batch`'s DIR: its file name, or under `--key-by-path` its path
/// with each `/` spelled `__`. Two inputs with one name would overwrite each other's `.out` and
/// `.err`, so the batch refuses them rather than lose a case's result.
fn batch_out_names(files: &[String], key_by_path: bool) -> Result<Vec<String>> {
    let names: Vec<String> = files
        .iter()
        .map(|f| {
            if key_by_path {
                f.trim_start_matches("./").replace('/', "__")
            } else {
                std::path::Path::new(f)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| f.clone())
            }
        })
        .collect();
    let mut first: std::collections::HashMap<&str, &str> = std::collections::HashMap::new();
    for (f, n) in files.iter().zip(&names) {
        if let Some(prev) = first.insert(n.as_str(), f.as_str()) {
            let hint = if key_by_path { "" } else { "; pass --key-by-path to name outputs by path" };
            bail!(
                "vl run --batch: `{prev}` and `{f}` both write `{n}.out`, so one would overwrite the other{hint}"
            );
        }
    }
    Ok(names)
}

/// `vl run --batch --out-dir DIR <file.vl>... [--compiler seed]` — run MANY
/// programs in ONE process. The per-invocation fixed costs a `vl run` pays —
/// process spawn, two engine builds, deserializing + relocating the multi-MB
/// compiler `.cwasm` — are paid ONCE here, and each case only pays its own
/// (cheap) instantiate + compile + run. This is the fuzz loop's shape: the CI
/// rep-fuzz job runs hundreds of generated cases per seed, and the fixed costs
/// dominated each of them.
///
/// Cases stay ISOLATED: a fresh Store (its own GC heap) per case for both the
/// compiler instance and the program, so no state leaks between cases — only
/// the immutable engine-level Modules are shared.
///
/// Per input `<name>` (`batch_out_names`), writes into DIR:
///   <name>.out — the program's print output (always written, even on failure)
///   <name>.err — the same rendered error a failing `vl run` prints to stderr
///                (compiler diagnostics / invalid-wasm / trap), only on failure
/// The process exit code is 0 unless the batch itself cannot run (bad flags,
/// unwritable DIR) — per-case failure is signalled by `<name>.err` existing, so
/// one bad case never aborts the rest of the batch.
fn run_batch(cl: &CommandLine) -> Result<()> {
    let files: Vec<String> = cl.all("file").map(String::from).collect();
    let key_by_path = cl.has("key-by-path");
    let case_timeout: Option<u64> = cl.num("case-timeout");
    let engine = js_engine::engine_named(cl.get("engine").unwrap_or_default());
    let out_dir = cl.get("out-dir").unwrap_or_default();
    let defines = defines_of(cl);
    let compiler = cl.owned("compiler");
    let names = batch_out_names(&files, key_by_path)?;
    STRICT_DEFINES.store(false, Ordering::Relaxed);
    *GLOBAL_DEFINES.lock().unwrap() = defines;
    std::fs::create_dir_all(&out_dir)
        .map_err(|e| Error::from(e).context(format!("creating --out-dir `{out_dir}`")))?;
    let compiler = resolve_compiler(compiler);
    let js = js_engine::resolve(engine);

    // The one-shot compile's collector, so a case compiles in the batch exactly as it would
    // alone: under null a large compile fills the heap and traps where `vl run` succeeds.
    let compile_engine = match compile_collector()? {
        Collector::Copying => copying_seed_engine()?,
        other => seed_engine(other)?,
    };
    // A timed case is stopped by an epoch deadline: the copying compile engine already ticks
    // one, and the run engine gets its own clock here.
    if case_timeout.is_some() {
        if js.is_some() {
            bail!("vl run --batch: `--case-timeout` runs on the wasmtime engine only");
        }
        if !matches!(compile_collector()?, Collector::Copying) {
            bail!("vl run --batch: `--case-timeout` needs the copying compile collector ($VL_COMPILE_GC)");
        }
    }
    let mut run_cfg = gc_engine_config(run_collector()?, gc_heap_initial(BATCH_GC_HEAP_INITIAL)?)?;
    if case_timeout.is_some() {
        run_cfg.epoch_interruption(true);
    }
    let run_engine = Engine::new(&run_cfg)?;
    if case_timeout.is_some() {
        let weak = run_engine.weak();
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(50));
            match weak.upgrade() {
                Some(engine) => engine.increment_epoch(),
                None => break,
            }
        });
    }
    let module = seed_module(&compile_engine, &compiler)?;
    // Pre-link once; `instantiate_pre` re-checks nothing per case.
    let pre = from_compiler(Linker::new(&compile_engine).instantiate_pre(&module))?;
    // `run_batch` is the ONE loader that bypasses `load_compiler` (it holds the
    // Module engine-level and instantiates per case for isolation), so the ABI
    // check — and, under `$VL_PROFILE_GUEST`, the sampler's start and every store's
    // arming — has to be repeated here or a stale seed reaches every case unchecked
    // and the profile comes back empty. Once, against a throwaway store — not per case.
    start_guest_profile(&compile_engine, &module)?;
    {
        let mut probe = Store::new(&compile_engine, ());
        arm_seed_store(&mut probe);
        arm_guest_fuel(&mut probe)?;
        let inst = from_compiler(pre.instantiate(&mut probe))?;
        check_seed_abi(&mut probe, &inst, &compiler)?;
    }

    for (f, name) in files.iter().zip(&names) {
        let deadline = case_timeout
            .map(|t| std::time::Instant::now() + std::time::Duration::from_secs(t));
        CASE_DEADLINE.with(|c| c.set(deadline));
        let captured: Arc<Mutex<Vec<u8>>> = Arc::default();
        let sink = {
            let buf = captured.clone();
            move |bytes: &[u8]| buf.lock().unwrap().extend_from_slice(bytes)
        };
        // Same pipeline as a single `vl run <file>`: prebuilt wasm runs directly,
        // source compiles through the seed (names on, like `compile_and_run`).
        let result = (|| -> Result<()> {
            let raw =
                std::fs::read(f).map_err(|e| Error::from(e).context(format!("reading `{f}`")))?;
            let bytes = if raw.starts_with(b"\0asm") {
                raw
            } else {
                let source = String::from_utf8(raw).map_err(|e| {
                    Error::from(e).context(format!(
                        "`{f}` is neither UTF-8 VL source nor a wasm module"
                    ))
                })?;
                let mut store = Store::new(&compile_engine, ());
                arm_seed_store(&mut store);
                arm_guest_fuel(&mut store)?;
                let inst = from_compiler(pre.instantiate(&mut store))?;
                compile_vl_instance(
                    &mut store,
                    &inst,
                    &source,
                    f,
                    "compileSrc",
                    Names::Full,
                    LinkOpts::default(),
                )?
            };
            // `Palette::OFF`, and NOT the resolved one: a `.out` file is a machine
            // artifact the corpus compares byte-for-byte, so `--batch` output stays
            // escape-free even under `--color=always`.
            if let Some(js) = &js {
                let l = js_engine::launch(js, &bytes, true)?;
                captured.lock().unwrap().extend_from_slice(&l.stdout);
                if let Some(t) = l.trap {
                    bail!("{t}");
                }
                if l.code != 0 {
                    bail!(
                        "the program exited with code {}\n{}",
                        l.code,
                        String::from_utf8_lossy(&l.stderr)
                    );
                }
                return Ok(());
            }
            run_program_with(&run_engine, &bytes, sink.clone(), Palette::OFF)
        })();
        CASE_DEADLINE.with(|c| c.set(None));
        std::fs::write(
            format!("{out_dir}/{name}.out"),
            &*captured.lock().unwrap(),
        )?;
        let err_path = format!("{out_dir}/{name}.err");
        match result {
            // Clear a stale `.err` so a reused DIR can't misclassify a pass.
            Ok(()) => {
                let _ = std::fs::remove_file(&err_path);
            }
            // What a failing `vl run` prints on stderr (`report`): a refusal's report, else
            // the whole context chain, so a classifier reads one text either way.
            Err(e) => match bare_refusal(&e) {
                Some(r) => std::fs::write(&err_path, format!("{}\n", r.text))?,
                None => std::fs::write(&err_path, format!("{e:?}\n"))?,
            },
        }
    }
    if let Some(msg) = unused_defines_error() {
        bail!("vl run --batch: {msg}");
    }
    Ok(())
}

/// `vl build`: prove the module we just wrote is one the engine will ACCEPT.
///
/// The compiler's `compileSrc` returning 0 means "the emitter ran to completion",
/// NOT "the bytes are a valid module" — nothing in the guest can decide the latter,
/// because the wasm validator lives in the engine and the guest is a VL program with
/// no engine. So before this existed, an emitter bug that lowered the wrong type
/// produced a module `vl build` wrote and reported `wrote x.wasm (92 bytes)` for,
/// exiting 0, which `vl run` then rejected outright. Measured on master `08469b0`
/// with `function mk<T>(_x: T): ((i32) => i32) | null { return null }` +
/// `const a = mk(1)`: `vl run` exited 1 ("expected i32, found (ref null $type)")
/// while `vl build -o x.wasm` exited 0, and `vl run x.wasm` on the artifact it
/// blessed exited 1 with the same error.
///
/// `Module::validate` is EXACTLY the check `vl run` fails on — `Module::new`
/// (`run_program_with`) validates before it translates — minus the Cranelift
/// codegen `Module::new` also does. Measured (interleaved A/B, n=21, medians):
/// the 1,031,680-byte compiler self-build pays +18.2 ms on 1,431 ms (+1.3%), a
/// small corpus program +2.25 ms on 5.7 ms. So the cost is a scan, not a compile,
/// and it is invisible on the build that dominates every gate.
///
/// It does NOT over-reject: swept over all 1,411 tests/cases files, the 1,188 that
/// build produced 0 validation failures, and the 12 that build-then-fail-to-run are
/// all deliberate TRAP fixtures — a trap is a runtime failure of a VALID module.
///
/// Takes `bytes` — the module the caller already holds — rather than reading
/// `path` back off disk (D1678). The write and the validation used to be coupled
/// through the filesystem, so an output path that cannot be read back (`/dev/null`,
/// a pipe, a write-only mount) made a check-clean program fail with "the emitted
/// module failed to validate: unexpected end-of-file", rc 70 — the actual write had
/// already succeeded. The one caller that still needs the disk copy (`-O`/`-O3`
/// rewrites the file through the `wasm-opt` CLI, so the in-memory bytes go stale)
/// reads it back itself and passes the fresh bytes in here; this function never
/// touches `path` except to name it in the error.
///
/// The file is left in place on failure, and this runs after `--wat`, because a
/// module that fails to validate is precisely the one a compiler dev needs to
/// disassemble. The exit code — not the artifact's absence — is what tells a
/// caller not to use it. `--no-validate` restores the old write-and-bless path
/// for anyone who wants the artifact without the gate.
fn validate_written_module(engine: &Engine, bytes: &[u8], path: &str) -> Result<()> {
    by_module_size(bytes.len(), || Module::validate(engine, bytes)).map_err(|e| {
        Error::from(e).context(format!(
            "`{path}` is not a valid WebAssembly module — it was written, but it cannot \
             instantiate (this is a compiler emit bug; `--no-validate` skips this check)"
        ))
    })
}

/// Compile `source` through the seed (names enabled, for legible trap traces) and
/// run the emitted module on the user-program engine.
fn compile_and_run(
    compiler: &CompilerSource,
    source: &str,
    source_path: &str,
    run_engine: &Engine,
    palette: Palette,
    link: LinkOpts,
    js: Option<&js_engine::JsEngine>,
) -> Result<()> {
    let compile_engine = compile_engine(source.len())?;
    // The module a miss compiles to decide whether its bytes may be stored, kept so the
    // run does not compile it a second time.
    let compiled: std::cell::RefCell<Option<Module>> = std::cell::RefCell::new(None);
    // `_located`, so a module the engine refuses can still be traced back to the
    // function that emitted it (D1578). The instance is read only on that failure path,
    // and a module the engine refuses is never stored, so a hit never needs one.
    let (mut bytes, session) = compile_cache::serve(
        run_cache_action(compiler, source, source_path, link).as_ref(),
        &read_module_key,
        || {
            compile_vl_located(
                &compile_engine,
                compiler,
                source,
                source_path,
                "compileSrc",
                Names::Full,
                link,
            )
        },
        |r: &Result<(Vec<u8>, Option<(Store<()>, Instance)>)>| {
            pack_compile(r, |b| match user_module(run_engine, b) {
                Ok(m) => {
                    *compiled.borrow_mut() = Some(m);
                    true
                }
                Err(_) => false,
            })
        },
        unpack_compile,
    )?;
    // The third seam, like the other two: `None` on every real run. A bypass variable, so
    // the cache is off and `compiled` is empty whenever it fires.
    if let Some(f) = fault_injection()? {
        inject_fault(&f, &mut bytes)?;
    }
    if let Some(js) = js {
        return js_engine::run(js, &bytes);
    }
    let module = compiled.into_inner();
    let sink = |bytes: &[u8]| {
        use std::io::Write;
        stdout_or_stop(std::io::stdout().write_all(bytes));
    };
    match run_compiled(run_engine, &bytes, module, sink, palette) {
        Err(e) => Err(locate_invalid_module(e, session, source_path, Some(&bytes), true)),
        ok => ok,
    }
}

/// The switches every pump but a `--codegen` check's arms on its instance (`vl check`, `vl test`,
/// `vl fmt`, `vl type`): the instruments its reports read.
pub(crate) fn arm_check(store: &mut Store<()>, inst: &Instance) -> Result<()> {
    let mut store = store;
    arm_cls_census(inst, &mut store);
    arm_test_fault(inst, &mut store)?;
    // `$VL_IR_SHADOW`: as `compile_vl_instance` sets it, for the rows this pump reports.
    if ir_shadow_on() {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setIrShadow") {
            set.call(&mut store, 1)?;
        }
    }
    arm_opaque_snames(inst, &mut store);
    // $VL_REP_SHADOW under the pump arms the shadow's check-time half; the disagreement report
    // stays a build's.
    if std::env::var_os("VL_REP_SHADOW").is_some() {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setRepShadow") {
            set.call(&mut store, 1)?;
        }
    }
    Ok(())
}

/// The module a `vl check --codegen <file>` validated (emitted with names, as `vl run` emits it)
/// is stored under `vl run`'s key, and without its name sections under a plain `vl build`'s,
/// each with the check's reads so far as the transcript: a superset of the compile's, so a hit
/// is still a replay. Nothing is stored unless the recorded read of the entry is the file now.
pub(crate) fn codegen_check_stores(compiler: &CompilerSource, path: &str, bytes: &[u8]) {
    let Some(reads) = compile_cache::shared_reads() else {
        return;
    };
    let Some(source) = read_utf8(std::path::Path::new(path)) else {
        return;
    };
    let entry = Some(sha256(source.as_bytes()));
    if !reads.iter().any(|(k, h)| k == path && *h == entry) {
        return;
    }
    let link = LinkOpts::default();
    if let Some(a) = run_cache_action(compiler, &source, path, link) {
        a.store_for(reads.clone(), &[&[0u8][..], bytes].concat());
    }
    let staged = format!("{path}\0{:?}\0{link:?}\0false\0", Names::Off);
    if let Some(a) = build_cache_action(&staged, &source, compiler, false, false) {
        a.store_for(reads, &[&[0u8][..], &strip_name_sections(bytes)].concat());
    }
}

/// The file of a `vl check` whose emitted module `vl run` can reuse: one file argument, a
/// `--codegen`, no other flag but `--concise` and `--severity=`, and the compile cache on.
pub(crate) fn codegen_check_file(args: &[String]) -> Option<&str> {
    if args.first().map(String::as_str) != Some("check") || compile_cache::mode().is_err() {
        return None;
    }
    let mut codegen = false;
    let mut file = None;
    for a in args.iter().skip(1) {
        match a.as_str() {
            "--codegen" => codegen = true,
            "--concise" => {}
            s if s.starts_with("--severity=") => {}
            s if s.starts_with('-') || file.is_some() => return None,
            s => file = Some(s),
        }
    }
    let file = file.filter(|f| codegen && std::path::Path::new(f).is_file())?;
    Some(file)
}

/// `bytes` without the custom sections `--names` adds (`name`, `vl-src`): the module a build
/// with names off emits, since the emitter keeps them a strippable tail of a plain build's bytes
/// (`emitProgram`, compiler/emit_sections.vl). A malformed module comes back whole.
fn strip_name_sections(bytes: &[u8]) -> Vec<u8> {
    fn leb(b: &[u8], at: &mut usize) -> Option<usize> {
        let (mut v, mut shift) = (0usize, 0);
        loop {
            let byte = *b.get(*at)?;
            *at += 1;
            v |= usize::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                return Some(v);
            }
            shift += 7;
            if shift > 28 {
                return None;
            }
        }
    }
    let strip = || -> Option<Vec<u8>> {
        let mut out = bytes.get(..8)?.to_vec();
        let mut at = 8;
        while at < bytes.len() {
            let start = at;
            let id = bytes[at];
            at += 1;
            let size = leb(bytes, &mut at)?;
            let end = at.checked_add(size).filter(|e| *e <= bytes.len())?;
            if id == 0 {
                let mut n = at;
                let len = leb(bytes, &mut n)?;
                let name = bytes.get(n..n.checked_add(len)?)?;
                if name == b"name" || name == b"vl-src" {
                    at = end;
                    continue;
                }
            }
            out.extend_from_slice(&bytes[start..end]);
            at = end;
        }
        Some(out)
    };
    strip().unwrap_or_else(|| bytes.to_vec())
}

/// `vl run`'s compile-cache action: keyed on what `compile_vl_instance` stages (the entry
/// path, the name sections, the link options), what `stage_program` stages (the VL root,
/// the cwd, the entry's bytes), the seed bytes that compile and, as `vl build` does, the
/// resolved colour of stderr, where a refusal prints. The run engine is not a part: the
/// stored result is the emitted wasm or a refusal, and the module cache keys its compile apart.
fn run_cache_action(
    compiler: &CompilerSource,
    source: &str,
    source_path: &str,
    link: LinkOpts,
) -> Option<compile_cache::Action> {
    use std::io::IsTerminal;
    compile_cache::Action::new("run", || {
        let (root, cwd) = staged_root_and_cwd();
        let staged = format!("{source_path}\0{:?}\0{link:?}", Names::Full);
        let color = if color_ok(std::io::stderr().is_terminal()) { "color" } else { "plain" };
        Some(vec![
            compiler_hash(compiler)?.to_vec(),
            staged.into_bytes(),
            color.as_bytes().to_vec(),
            DiagStyle::get().key().into_bytes(),
            root.into_bytes(),
            cwd.into_bytes(),
            sha256(source.as_bytes()).to_vec(),
        ])
    })
}

/// The `--extern NAME=VALUE` fields of a parsed command line, each checked there.
fn defines_of(cl: &CommandLine) -> Vec<(String, String)> {
    cl.all("extern")
        .filter_map(|spec| spec.split_once('='))
        .map(|(n, v)| (n.to_string(), v.to_string()))
        .collect()
}

/// Set while `run_built`'s build runs, so the build's `wrote …` line stays off the run's stderr.
static RUN_BUILD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The module `vl build` writes for source file `file` under `vl run`'s build flags (`-O`,
/// `-O3`, `--names`, `--no-validate`) and its link flags, read back for the run. A build the
/// compiler refuses fails here exactly as `vl build` does.
fn run_built(file: &str, cl: &CommandLine, engine_wasmtime: bool) -> Result<Vec<u8>> {
    let out = std::env::temp_dir().join(format!(
        "vl-run-{}-{}.wasm",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos())
    ));
    let builds: Vec<&str> = cl.all("build").collect();
    let opt = if builds.contains(&"-O3") {
        Some("-O3")
    } else if builds.contains(&"-O") {
        Some("-O")
    } else {
        None
    };
    let mut link = LinkOpts::of(cl);
    link.optimizing = opt.is_some();
    let opts = BuildOpts {
        input: file.to_string(),
        out: out.to_string_lossy().into_owned(),
        compiler: cl.owned("compiler"),
        dts: None,
        names: builds.contains(&"--names"),
        wat: false,
        no_validate: builds.contains(&"--no-validate"),
        keep_invalid: cl.owned("keep-invalid"),
        source_map: false,
        stable_layout: false,
        opt,
        low_memory: None,
        link,
        engine_wasmtime,
    };
    RUN_BUILD.store(true, std::sync::atomic::Ordering::Relaxed);
    let built = build_cmd(&opts).and_then(|()| {
        std::fs::read(&out).map_err(|e| Error::from(e).context("reading the built module"))
    });
    RUN_BUILD.store(false, std::sync::atomic::Ordering::Relaxed);
    let _ = std::fs::remove_file(&out);
    built
}

/// `vl run` — compile + run a VL program, matching the TS CLI's `run`. Source comes
/// from (in priority) `-e "<snippet>"`, a file argument, or stdin (when piped). A
/// file whose bytes start with the wasm magic runs straight through wasmtime (a
/// prebuilt module — lets `vl build`/`-O` output be run end to end); otherwise the
/// source is compiled through the seed and the emitted module is run. The seed parsed
/// the command line and refused what it could (`compiler/cli_args.vl`).
pub(crate) fn run_cmd(cl: &CommandLine) -> Result<()> {
    use std::io::{IsTerminal, Read};
    if cl.has("batch") {
        return run_batch(cl);
    }
    PROGRAM_STDIN.store(true, std::sync::atomic::Ordering::Relaxed);
    let engine = js_engine::engine_named(cl.get("engine").unwrap_or_default());
    let link = LinkOpts::of(cl);
    let inline = cl.owned("inline");
    let file = cl.owned("file");
    // The PROGRAM's own arguments — what `__args_count__` / `__args_get__` answer for: the
    // positionals after the source file, then everything after `--` verbatim.
    set_program_args(&cl.all("arg").map(String::from).collect::<Vec<_>>());
    *GLOBAL_DEFINES.lock().unwrap() = defines_of(cl);
    let compiler = resolve_compiler(cl.owned("compiler"));
    let js = js_engine::resolve(engine);

    const USAGE: &str = concat!(
        "usage: vl run <file.vl> [args...] [-- args...] | -e <source> | < stdin\n",
        "       a program argument that looks like a flag goes after `--`: ",
        "vl run <file.vl> -- -v\n",
        "       `vl help run` shows the full flag list",
    );
    let profile = ProgramProfile::of(cl);
    let collector = run_collector()?;
    let mut run_cfg = gc_engine_config(collector, gc_heap_initial(RUN_GC_HEAP_INITIAL)?)?;
    match &profile {
        Some(ProgramProfile::Json(_)) => {
            run_cfg.epoch_interruption(true);
        }
        Some(ProgramProfile::Perf(strategy)) => {
            run_cfg.profiler(*strategy);
        }
        None => {}
    }
    let run_engine = Engine::new(&run_cfg)?;
    if let Some(p) = profile {
        let copying = matches!(collector, Collector::Auto | Collector::Copying);
        begin_program_profile(p, &run_engine, copying);
    }
    let gc_stats = maybe_install_gc_stats();
    // The program's print output goes to THIS process's stdout, so stdout is the
    // stream the auto rule asks about — a `vl run p.vl > log` is escape-free even
    // when stderr is still a terminal.
    let palette = Palette::of(match cl.get("color") {
        Some("always") => true,
        Some("never") => false,
        _ => color_ok(std::io::stdout().is_terminal()),
    });

    // A build flag runs the module `vl build` writes; the seed refused one without a source
    // file to build.
    if let (true, Some(f)) = (cl.has("build"), &file) {
        let built = run_built(f, cl, js.is_none())?;
        if let Some(js) = &js {
            return js_engine::run(js, &built);
        }
        return finish_gc_stats(gc_stats, run_program(&run_engine, &built, palette));
    }

    // A file argument (no `-e`): a prebuilt wasm runs directly; else it's source.
    if let (None, Some(f)) = (&inline, &file) {
        let raw = std::fs::read(f).map_err(|e| Error::from(e).context(format!("reading `{f}`")))?;
        if raw.starts_with(b"\0asm") {
            if let Some(js) = &js {
                return js_engine::run(js, &raw);
            }
            return finish_gc_stats(gc_stats, run_program(&run_engine, &raw, palette));
        }
        let source = String::from_utf8(raw).map_err(|e| {
            Error::from(e).context(format!("`{f}` is neither UTF-8 VL source nor a wasm module"))
        })?;
        return finish_gc_stats(
            gc_stats,
            compile_and_run(&compiler, &source, f, &run_engine, palette, link, js.as_ref()),
        );
    }

    // `-e` snippet, else stdin — but only when piped: an interactive TTY has
    // nothing to read, so blocking on stdin would hang forever; show usage.
    let source = if let Some(src) = inline {
        src
    } else {
        if std::io::stdin().is_terminal() {
            eprintln!("{USAGE}");
            std::process::exit(EXIT_USAGE);
        }
        let mut s = String::new();
        std::io::stdin().read_to_string(&mut s)?;
        s
    };
    if source.trim().is_empty() {
        eprintln!("{USAGE}");
        std::process::exit(EXIT_USAGE);
    }
    INLINE_ENTRY.store(true, Ordering::Relaxed);
    finish_gc_stats(
        gc_stats,
        compile_and_run(&compiler, &source, "source.vl", &run_engine, palette, link, js.as_ref()),
    )
}

/// `$VL_INLAY_PROBE=1 vl check --batch <file>...`: instead of diagnostics, one JSON line per file
/// with the editor's view of it, read as `lsp/src/wasmChecker.ts` reads it on one instance: the
/// symbol check's rc, how many `assignable` questions it asked about a negative type (-1 on a seed
/// without `asgNegCount`), and the type of each inlay hint in the file's own module. A test
/// instrument (the corpus oracle's hint check); it takes only file paths and `--compiler`.
pub(crate) fn inlay_probe(args: &[String], compiler: &CompilerSource) -> Result<()> {
    use std::io::Write;
    let mut files: Vec<&str> = Vec::new();
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--batch" => {}
            "--compiler" => i += 1,
            a if a.starts_with('-') => bail!("$VL_INLAY_PROBE: `vl check {a}` is not supported"),
            a => files.push(a),
        }
        i += 1;
    }
    let engine = copying_seed_engine()?;
    let (mut store, inst) = load_compiler(&engine, compiler)?;
    stage_vl_root_and_cwd(&mut store, &inst)?;
    let mod_reset = inst.get_typed_func::<(), i32>(&mut store, "modReset")?;
    let check = inst.get_typed_func::<(), i32>(&mut store, "checkSrcSym")?;
    let neg = inst.get_typed_func::<(), i32>(&mut store, "asgNegCount").ok();
    let scan = inst.get_typed_func::<(), i32>(&mut store, "inlayScan")?;
    let module_at = inst.get_typed_func::<i32, i32>(&mut store, "inlayModuleAt")?;
    let type_len = inst.get_typed_func::<i32, i32>(&mut store, "inlayTypeLen")?;
    let type_at = inst.get_typed_func::<(i32, i32), i32>(&mut store, "inlayTypeCharAt")?;
    let mut out = std::io::stdout().lock();
    for path in files {
        let source = std::fs::read_to_string(path)
            .map_err(|e| Error::from(e).context(format!("reading {path}")))?;
        // The module table outlives a check, and a single-source staging does not reset it.
        mod_reset.call(&mut store, ())?;
        stage_program(&mut store, &inst, &source, path)?;
        let rc = check.call(&mut store, ())?;
        let negs = match &neg {
            Some(f) => f.call(&mut store, ())?,
            None => -1,
        };
        let mut line = String::from("{\"file\":");
        push_json_str(&mut line, path);
        line.push_str(&format!(",\"rc\":{rc},\"neg\":{negs},\"types\":["));
        let mut first = true;
        for h in 0..scan.call(&mut store, ())? {
            let len = type_len.call(&mut store, h)?;
            if module_at.call(&mut store, h)? != 0 || len <= 0 {
                continue;
            }
            let ty = read_guest_str(len, |j| Ok(type_at.call(&mut store, (h, j))?))?;
            if !first {
                line.push(',');
            }
            first = false;
            push_json_str(&mut line, &ty);
        }
        line.push_str("]}");
        writeln!(out, "{line}")?;
    }
    Ok(())
}

/// Append `s` to `out` as a JSON string.
fn push_json_str(out: &mut String, s: &str) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// `vl build`'s compile-cache action: keyed on `staged` (what `compile_vl_instance` stages:
/// the entry path, the name sections, the link options; and the `-o` a source map names),
/// the resolved colour, what `stage_program` stages (the VL root, the cwd, the entry's bytes),
/// the seed bytes that compile and, under `-O`/`-O3`,
/// the `wasm-opt` that would run. `None` when the cache is off, or when the build reads the
/// compiler instance after the compile (`reads_session`, the heap-window checks), which a
/// hit does not have.
fn build_cache_action(
    staged: &str,
    source: &str,
    compiler: &CompilerSource,
    optimizing: bool,
    reads_session: bool,
) -> Option<compile_cache::Action> {
    use std::io::IsTerminal;
    if reads_session {
        if compile_cache::mode().is_ok() {
            compile_cache::trace("off (the build reads the compiler instance)");
        }
        return None;
    }
    compile_cache::Action::new("build", || {
        let (root, cwd) = staged_root_and_cwd();
        let color = if color_ok(std::io::stderr().is_terminal()) {
            "color"
        } else {
            "plain"
        };
        let wasm_opt = if optimizing { wasm_opt_id() } else { "absent" };
        Some(vec![
            compiler_hash(compiler)?.to_vec(),
            staged.as_bytes().to_vec(),
            color.as_bytes().to_vec(),
            DiagStyle::get().key().into_bytes(),
            root.into_bytes(),
            cwd.into_bytes(),
            sha256(source.as_bytes()).to_vec(),
            wasm_opt.as_bytes().to_vec(),
        ])
    })
}

/// The `wasm-opt` an `-O` build would run, as a compile-cache key part: the path as resolved,
/// its canonical file, that file's SHA-256 and its `--version` output (a script launcher's
/// bytes do not name the binaryen it loads), or `absent`. Computed once per process.
fn wasm_opt_id() -> &'static str {
    static ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    ID.get_or_init(|| {
        let Some(p) = binaryen_tool("wasm-opt", "VL_WASM_OPT") else {
            return "absent".to_string();
        };
        let real = std::fs::canonicalize(&p).unwrap_or_else(|_| p.clone().into());
        let hash = std::fs::read(&real)
            .map(|b| hex(&sha256(&b)))
            .unwrap_or_default();
        let version = std::process::Command::new(&p)
            .arg("--version")
            .output()
            .map(|o| {
                format!(
                    "{:?} {}",
                    o.status.code(),
                    String::from_utf8_lossy(&o.stdout)
                )
            })
            .unwrap_or_default();
        format!("{p}\0{}\0{hash}\0{version}", real.display())
    })
}

/// The `-O` chain's compile-cache action (stage S2): keyed on the bytes the chain is given
/// (`vl-src` already stripped), the rung, every option the chain reads, the `wasm-opt` that
/// would run and, under `--source-map`, what the map is made from (the emitter's bytes with
/// their rows, the input and output paths and the directories they resolve to).
fn opt_cache_action(
    input_bytes: &[u8],
    options: String,
    map_inputs: Option<(&[u8], &str, &str)>,
) -> Option<compile_cache::Action> {
    compile_cache::Action::new("opt", || {
        let mut parts = vec![
            wasm_opt_id().as_bytes().to_vec(),
            options.into_bytes(),
            sha256(input_bytes).to_vec(),
        ];
        if let Some((emitted, input, out)) = map_inputs {
            let dir = |p: &str| {
                let parent = std::path::Path::new(p)
                    .parent()
                    .filter(|d| !d.as_os_str().is_empty());
                let d = parent.unwrap_or(std::path::Path::new("."));
                std::fs::canonicalize(d)
                    .map(|c| c.display().to_string())
                    .unwrap_or_default()
            };
            let (_, cwd) = staged_root_and_cwd();
            parts.push(sha256(emitted).to_vec());
            parts.push(format!("{input}\0{out}\0{}\0{}\0{cwd}", dir(input), dir(out)).into_bytes());
        }
        Some(parts)
    })
}

/// The `-O` chain's result as one stored blob: the module's length, the module, then the
/// source map's text when there is one.
fn pack_opt_result(module: &[u8], map: Option<&[u8]>) -> Vec<u8> {
    let mut v = Vec::with_capacity(9 + module.len() + map.map_or(0, <[u8]>::len));
    v.push(map.is_some() as u8);
    v.extend_from_slice(&(module.len() as u64).to_le_bytes());
    v.extend_from_slice(module);
    v.extend_from_slice(map.unwrap_or_default());
    v
}

/// `pack_opt_result`'s inverse: `None` for a blob it did not write.
fn unpack_opt_result(blob: &[u8]) -> Option<(Vec<u8>, Option<Vec<u8>>)> {
    let len = usize::try_from(u64::from_le_bytes(blob.get(1..9)?.try_into().ok()?)).ok()?;
    let module = blob.get(9..9usize.checked_add(len)?)?.to_vec();
    let rest = blob[9 + len..].to_vec();
    match blob[0] {
        0 if rest.is_empty() => Some((module, None)),
        1 => Some((module, Some(rest))),
        _ => None,
    }
}

/// The `--dts` declaration the compiler instance renders from its last compile
/// (`compiler/emit_dts.vl`); the host only carries the text.
fn read_dts(store: &mut Store<()>, inst: &Instance) -> Result<String> {
    let build = inst
        .get_typed_func::<(), i32>(&mut *store, "dtsBuild")
        .map_err(|_| stale_seed_for("--dts", "dtsBuild"))?;
    build.call(&mut *store, ())?;
    StrOut::probe(store, inst, "dts")?.read(store)
}

/// What `vl build` was asked for, from the command line the seed parsed (`compiler/cli_args.vl`),
/// or from `vl run`'s build flags (`run_built`).
pub(crate) struct BuildOpts {
    input: String,
    /// The output path; `-` is stdout.
    out: String,
    compiler: Option<String>,
    dts: Option<String>,
    names: bool,
    wat: bool,
    no_validate: bool,
    /// `--keep-invalid <path>`: where an engine-refused module's bytes are written.
    keep_invalid: Option<String>,
    source_map: bool,
    stable_layout: bool,
    /// `-O` or `-O3`.
    opt: Option<&'static str>,
    low_memory: Option<i64>,
    link: LinkOpts,
    /// The module is for this process's own wasmtime run, not a file another host reads.
    engine_wasmtime: bool,
}

impl BuildOpts {
    pub(crate) fn of(cl: &CommandLine) -> BuildOpts {
        BuildOpts {
            input: cl.owned("input").unwrap_or_default(),
            out: cl.owned("out").unwrap_or_default(),
            compiler: cl.owned("compiler"),
            dts: cl.owned("dts"),
            names: cl.has("names"),
            wat: cl.has("wat"),
            no_validate: cl.has("no-validate"),
            keep_invalid: cl.owned("keep-invalid"),
            source_map: cl.has("source-map"),
            stable_layout: cl.has("stable-layout"),
            opt: match cl.get("opt") {
                Some("O3") => Some("-O3"),
                Some(_) => Some("-O"),
                None => None,
            },
            low_memory: cl.num("low-memory"),
            link: LinkOpts::of(cl),
            engine_wasmtime: false,
        }
    }
}

/// `vl build` — see the header comment and `vl help build`. The seed refused every flag
/// combination it could judge from the command line alone.
pub(crate) fn build_cmd(o: &BuildOpts) -> Result<()> {
    if let Ok(mut g) = KEEP_INVALID.lock() {
        *g = o.keep_invalid.clone();
    }
    let input = o.input.as_str();
    let compiler = resolve_compiler(o.compiler.clone());

    // `compile_engine` names the entry file's size under `$VL_COMPILE_GC_TRACE`, so the
    // source is read before the engine is built.
    let source = std::fs::read_to_string(input)
        .map_err(|e| Error::from(e).context(format!("reading `{input}`")))?;
    let gc_stats = maybe_install_gc_stats();
    let compile_engine = compile_engine(source.len())?;

    // `-o -` is the stdout spelling: the module BYTES go to stdout and no file is
    // created. The default stays the `cc` one (`p.vl` → `p.wasm` beside the source) —
    // docs/internals/cli-design.md §"The output channel is RULED" carries the decision
    // and the alternative it declined.
    // The seed refused `-o -` on a terminal, and with `--wat` or `--source-map`, which write
    // beside a path.
    let out = o.out.clone();
    let to_stdout = out == "-";
    // Everything below writes and optimizes a PATH, so stdout mode borrows a temporary
    // and streams it at the end. `-O`/`-O3` therefore reach stdout optimized, which is
    // what makes the stream worth having.
    let sink = if to_stdout {
        std::env::temp_dir().join(format!("vl-build-{}.wasm", std::process::id()))
    } else {
        std::path::PathBuf::from(&out)
    };
    let sink_str = sink.to_string_lossy().into_owned();
    let out_label = if to_stdout { "<stdout>" } else { out.as_str() };
    // `--names` embeds a wasm "name" custom section (legible trap backtraces).
    let names = o.names;
    let optimizing = o.opt.is_some();
    let low_memory = o.low_memory;
    let stable_layout = o.stable_layout;
    // `--source-map` needs the `vl-src` rows the map is made from, so it asks the seed for the
    // `--names` sections and drops whichever the build did not ask for (D3561).
    let source_map = o.source_map;
    let names_mode = match (names || source_map, optimizing) {
        (false, _) => Names::Off,
        (true, true) if !source_map => Names::NoSrcMap,
        (true, _) => Names::Full,
    };
    // `--import-memory`: the module imports `env.memory` instead of defining and exporting
    // it (docs/internals/cli-design.md).
    let link = o.link;
    // `_located`, so a written module the engine refuses names the function it came
    // from (D1578). The instance is read only on that failure path, and a module the engine
    // refuses is never stored in the compile cache, so a hit never needs one.
    // `--dts` reads the declaration off the compiler instance, which a cache hit never has.
    let dts_path = o.dts.clone();
    let reads_session = (low_memory.is_some_and(|n| n > HEAP_BASE_DEFAULT) && link.heap.is_none())
        || (link.import_memory && link.heap.is_none() && link.shared_pages.is_none())
        || dts_path.is_some();
    // Keyed on the values staged, never on a filtered argv: flags are scanned anywhere, so
    // `-o --names` both names the output and turns names on.
    let staged = format!(
        "{input}\0{names_mode:?}\0{link:?}\0{optimizing}\0{}",
        if source_map { out.as_str() } else { "" }
    );
    let action = build_cache_action(&staged, &source, &compiler, optimizing, reads_session);
    let (mut bytes, mut session) = compile_cache::serve(
        action.as_ref(),
        &read_module_key,
        || {
            compile_vl_located(
                &compile_engine,
                &compiler,
                &source,
                input,
                "compileSrc",
                names_mode,
                link,
            )
        },
        |r: &Result<(Vec<u8>, Option<(Store<()>, Instance)>)>| {
            pack_compile(r, |b| {
                by_module_size(b.len(), || Module::validate(&compile_engine, b)).is_ok()
            })
        },
        unpack_compile,
    )?;
    // A unit sharing a host's memory that allocates with no window of its own starts at
    // the default base, as every other such unit does. Legal, so a warning, not a refusal.
    // Over a SHARED memory there is nothing to warn about: std:buffer's allocator keeps its
    // pointer in the memory itself, so instances and units sharing a window share it safely.
    // The default window starts at 1 KiB, inside a larger promise: refused once the module is
    // known to allocate, since a module that never allocates is unaffected by where it starts.
    if let (Some(n), None) = (low_memory, link.heap) {
        if n > HEAP_BASE_DEFAULT {
            if let Some((store, inst)) = session.as_mut() {
                if let Ok(read) = inst.get_typed_func::<(), i32>(&mut *store, "heapWindowRead") {
                    if read.call(&mut *store, ())? != 0 {
                        usage_exit(&format!(
                            "`{input}` allocates from std:buffer, whose default heap starts at \
                             {HEAP_BASE_DEFAULT:#x}, inside `--low-memory-unused={n}`'s region — \
                             give `--heap-base=` at least {:#x}",
                            heap_base_above(n)
                        ));
                    }
                }
            }
        }
    }
    if link.import_memory && link.heap.is_none() && link.shared_pages.is_none() {
        if let Some((store, inst)) = session.as_mut() {
            if let Ok(read) = inst.get_typed_func::<(), i32>(&mut *store, "heapWindowRead") {
                if read.call(&mut *store, ())? != 0 {
                    eprintln!(
                        "vl build: warning: `{input}` allocates from std:buffer under \
                         --import-memory with no --heap-base; its heap starts at 1024, the \
                         same address as every other such unit"
                    );
                }
            }
        }
    }
    // THE SECOND SEAM (D1594). `None` on every real run — see the `$VL_FAULT_INJECT`
    // block. `vl check --codegen` renders the engine's refusal through cli.vl and this
    // path through `locate_invalid_module`, so a control that exercises only the other
    // one proves nothing about this sentence. Between the emitter's bytes and the
    // engine's verdict, and nowhere else.
    if let Some(f) = fault_injection()? {
        inject_fault(&f, &mut bytes)?;
    }
    if gc_stats {
        if let Some((store, _)) = session.as_mut() {
            compile_end_live(store);
        }
        print_compile_gc_stats();
    }
    // `--dts`: the compiler renders the declaration from the tables this compile left, so it is
    // read now, before any later step reuses the instance; it is written beside the module below.
    let dts_text = match (&dts_path, session.as_mut()) {
        (Some(_), Some((store, inst))) => Some(read_dts(store, inst)?),
        (Some(_), None) => {
            bail!("vl build: `--dts` needs the compiler instance, and none was kept")
        }
        (None, _) => None,
    };
    // `--source-map`: the map is made from the rows here, while they still describe these
    // bytes. Both sections it borrowed are appended after the code, so dropping them moves no
    // byte the map names; `vl-src` stays only in an unoptimized `--names` build, as before.
    let map_path = source_map.then(|| format!("{out}.map"));
    // The emitter's bytes with their rows: what an `-O` build's map is made from, so its key.
    let emitted_bytes = if source_map && optimizing {
        bytes.clone()
    } else {
        Vec::new()
    };
    if let Some(mp) = &map_path {
        with_compiler(session.as_mut(), &compile_engine, &compiler, |store, inst| {
            src_rows_load(store, inst, &bytes)?;
            write_source_map(store, inst, mp, input, &out)
        })?;
        // Under `-O` this is the build's only `vl-src` (the seed omits it otherwise, `--names`
        // or not), and its rows describe the emitter's bytes, which binaryen rewrites: kept
        // through `-g` they would name the wrong source line for a trap.
        if optimizing || !names {
            if let Some(b) = strip_src(&bytes, session.as_mut(), &compile_engine, &compiler)? {
                bytes = b;
            }
        }
        if !names {
            let op = SectionOp::StripCustom;
            let s = session.as_mut();
            if let Some(b) = section_op(&bytes, s, &compile_engine, &compiler, op, Some("name"))? {
                bytes = b;
            }
        }
    }
    // An optimized build never reads the compiler instance again (a refused module is
    // binaryen's bytes, which the emitter's spans do not describe), so its GC heap is freed
    // here rather than held for the whole of `wasm-opt` (D2311).
    if optimizing {
        drop(session.take());
    }
    std::fs::write(&sink, &bytes)?;
    // Optimize the written module in place (wasm-opt, when present). Two
    // rungs, and `-O3` WINS when both are given — it is a superset of `-O`'s
    // effect on every measured shape, so running `-O` first would only cost a
    // process spawn. `-O3` is the release profile (`RELEASE_PASSES` in
    // `compiler/opt_scan.vl`), not a bare binaryen level. `wasm-opt` rewrites the
    // sink itself (a subprocess, not this host), so `bytes` goes stale the moment
    // either rung runs — `final_bytes` is Some(..) exactly when that happened, and
    // is the one place left that still reads the sink back off disk, because it is
    // the only source of the post-optimize bytes (D1678).
    let opt_rung = o.opt;
    let mut final_bytes: Option<Vec<u8>> = None;
    if let Some(flag) = opt_rung {
        let map = map_path.as_deref();
        // The chain is a function of these and of `bytes` (stage S2's key); a hit skips it.
        // The seed is one of them: its `optRungArgv` reads the rung's input (`opt_pipeline`).
        let seed = compiler_hash(&compiler)
            .map(|h| hex(&h))
            .unwrap_or_default();
        let engine_wasmtime = o.engine_wasmtime;
        let options = format!(
            "{flag}\0{names}\0{low_memory:?}\0{stable_layout}\0{engine_wasmtime}\0{seed}"
        );
        let action = opt_cache_action(
            &bytes,
            options,
            map.map(|_| (emitted_bytes.as_slice(), input, out.as_str())),
        );
        let chain = || -> Result<Vec<u8>> {
            // The rows the map is made from, on an instance of their own, moved with each step
            // that moves code; a twin is a copy of its function, so it gets a copy of its rows.
            let mut rows = match map {
                Some(mp) => {
                    let (mut store, inst) = load_compiler(&compile_engine, &compiler)?;
                    src_rows_load(&mut store, &inst, &emitted_bytes)?;
                    write_source_map(&mut store, &inst, mp, input, &out)?;
                    Some((store, inst))
                }
                None => None,
            };
            std::fs::write(&sink, &bytes)?;
            let mut remap = |moved: &[u8]| -> Result<()> {
                let (Some(mp), Some((store, inst))) = (map, rows.as_mut()) else {
                    return Ok(());
                };
                src_rows_move(store, inst, moved)?;
                write_source_map(store, inst, mp, input, &out)
            };
            // The compiler runs the steps before the rung, in order: the inline-record step, the
            // multi-value step and the escape step (docs/internals/optimizer-in-vl.md).
            let options =
                opt_pipe_options(names, stable_layout, map.is_some(), engine_wasmtime)?;
            let argv = phase!(
                "opt.pipeline",
                opt_pipeline(
                    &bytes,
                    &sink_str,
                    flag,
                    options,
                    low_memory,
                    map,
                    &mut remap,
                    &compile_engine,
                    &compiler
                )
            )?;
            phase!("opt.rung", optimize_in_place(&sink_str, flag, &argv, map))?;
            let module = std::fs::read(&sink).map_err(|e| {
                Error::from(e).context(format!("reading back the {flag}'d `{out_label}`"))
            })?;
            let map_text = map
                .map(|mp| {
                    std::fs::read(mp)
                        .map_err(|e| Error::from(e).context(format!("reading back `{mp}`")))
                })
                .transpose()?;
            Ok(pack_opt_result(&module, map_text.as_deref()))
        };
        // Only a module the engine accepts is stored, as for the emitter's bytes.
        let blob = compile_cache::serve(
            action.as_ref(),
            &|_| None,
            chain,
            |r: &Result<Vec<u8>>| {
                let b = r.as_ref().ok()?;
                let (m, _) = unpack_opt_result(b)?;
                by_module_size(m.len(), || Module::validate(&compile_engine, &m))
                    .is_ok()
                    .then(|| b.clone())
            },
            Ok,
        )?;
        let (module, map_text) = unpack_opt_result(&blob)
            .ok_or_else(|| Error::msg(format!("{flag}: a malformed cached result")))?;
        // A hit ran nothing, so the module and its map are written here; after a run this
        // rewrites the same bytes.
        std::fs::write(&sink, &module)?;
        if let (Some(mp), Some(text)) = (map, &map_text) {
            std::fs::write(mp, text)
                .map_err(|e| Error::from(e).context(format!("writing `{mp}`")))?;
        }
        final_bytes = Some(module);
    }
    let final_bytes: &[u8] = final_bytes.as_deref().unwrap_or(&bytes);
    // The `sourceMappingURL` section goes on last, naming the map by its file name: the two
    // are written side by side, and a module moved with its map still finds it.
    let mapped = match map_path.as_deref() {
        Some(mp) => {
            let url = std::path::Path::new(mp)
                .file_name()
                .map_or_else(|| mp.to_string(), |n| n.to_string_lossy().into_owned());
            let s = session.as_mut();
            let op = SectionOp::SetMapUrl;
            section_op(final_bytes, s, &compile_engine, &compiler, op, Some(&url))?
        }
        None => None,
    };
    if let Some(m) = &mapped {
        std::fs::write(&sink, m)?;
    }
    let final_bytes: &[u8] = mapped.as_deref().unwrap_or(final_bytes);
    // STDERR, not stdout: this sentence is chatter about the run, and stdout carries the
    // artifact and nothing else (cli-design.md). On stdout it made `vl build p.vl >
    // out.bin` leave `out.bin` holding the sentence instead of the module (ROADMAP row 9).
    // The buffer's own length, not a filesystem stat of the sink — `-o /dev/null`
    // (or any path that discards what it's given) reported "wrote ... (0 bytes)"
    // for a build that had in fact produced a full module (D1678).
    // A build `vl run` makes for its build flags writes a scratch module it then runs.
    if !RUN_BUILD.load(std::sync::atomic::Ordering::Relaxed) {
        eprintln!("wrote {out_label} ({} bytes)", final_bytes.len());
    }
    if let Some(mp) = &map_path {
        eprintln!("wrote {mp}");
    }
    if let (Some(dp), Some(text)) = (&dts_path, &dts_text) {
        std::fs::write(dp, text).map_err(|e| Error::from(e).context(format!("writing `{dp}`")))?;
        eprintln!("wrote {dp}");
    }
    // `--wat`: also write a `.wat` text dump beside the module (wasm-dis,
    // when present). Reflects the `-O`-optimized module if both are given.
    // Refused above under `-o -`, which has no path to write beside.
    if o.wat {
        let wat = format!("{}.wat", out.strip_suffix(".wasm").unwrap_or(&out));
        disassemble_to_wat(&out, &wat)?;
    }
    // `-o -`: the module reaches stdout here and the borrowed temporary goes away.
    // BEFORE validation, so the stream mirrors the file case exactly — a module the
    // engine refuses is still delivered, and the refusal is still the exit code.
    if to_stdout {
        use std::io::Write;
        let mut o = std::io::stdout().lock();
        o.write_all(final_bytes)?;
        o.flush()?;
        let _ = std::fs::remove_file(&sink);
    }
    // The written module must be a module the engine will ACCEPT — see
    // `validate_written_module`. Runs LAST so `--wat` still dumps a broken
    // module (that dump is how an emit bug gets diagnosed). Validates
    // `final_bytes` — the buffer already in hand — rather than re-reading the sink,
    // so a write-only or unreadable `-o` target no longer fails a check-clean
    // build (D1678).
    if !o.no_validate {
        if let Err(e) = phase!(
            "validate",
            validate_written_module(&compile_engine, final_bytes, out_label)
        ) {
            // An OPTIMIZED artifact is binaryen's bytes, not the emitter's, so the
            // emitter's byte ranges do not describe it: the seed is told so.
            return Err(locate_invalid_module(e, session, input, Some(final_bytes), !optimizing));
        }
    }
    Ok(())
}
