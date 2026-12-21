//! The `-O` pipeline through binaryen, disassembly to WAT, and `--source-map`.

use std::sync::Mutex;
use wasmtime::*;
use crate::compile::{BytesOut, io_mem, StrIn};
use crate::seed::{CompilerSource, load_compiler};
use crate::test_runner::vl_jobs;

/// Resolve a binaryen CLI tool (`wasm-opt` for `-O`, `wasm-dis` for `--wat`): an
/// explicit env override first (`$VL_WASM_OPT` / `$VL_WASM_DIS`), else a PATH scan.
/// `None` when none is found, so the optional passes degrade gracefully.
pub(crate) fn binaryen_tool(tool: &str, env_override: &str) -> Option<String> {
    if let Ok(p) = std::env::var(env_override) {
        return Some(p);
    }
    // Windows: `;`-separated PATH, and the spawnable file carries an extension
    // (a native `.exe`, or npm's `.cmd` shim around the node script).
    let exts: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd"]
    } else {
        &[""]
    };
    let path = std::env::var_os("PATH").unwrap_or_default();
    for dir in std::env::split_paths(&path) {
        for ext in exts {
            let cand = dir.join(format!("{tool}{ext}"));
            if cand.is_file() {
                return Some(cand.to_string_lossy().into_owned());
            }
        }
    }
    None
}

/// Platform-tailored note when a binaryen CLI tool isn't found, so `-O` / `--wat`
/// degrade to a clear soft no-op rather than a silent one. macOS suggests Homebrew;
/// other platforms point at the package manager / the prebuilt releases. The hint
/// is compile-time `cfg!` (the binary is native per-platform), so it never suggests
/// `brew` on Linux.
fn binaryen_missing_note(flag: &str, tool: &str, env_override: &str, consequence: &str) {
    let install = if cfg!(target_os = "macos") {
        "`brew install binaryen`"
    } else {
        "your package manager, or https://github.com/WebAssembly/binaryen/releases"
    };
    eprintln!(
        "note: {flag} requested but no `{tool}` on PATH ({consequence}) — install binaryen ({install}), or set ${env_override}"
    );
}

/// The binaryen FEATURE enables, shared by both optimization rungs and by `--wat`.
/// VL output is WasmGC, so the GC + reference-type features are REQUIRED for
/// binaryen to even validate it; we enable EXACTLY those (plus bulk memory, below)
/// — `-all` would turn on post-3.0 features that wasmtime then refuses to load.
///
/// `--enable-bulk-memory` is the linear-memory tier's flag. Binaryen 130 (the pinned
/// version) HARD-FAILS validation on `memory.copy`/`memory.fill` without it — measured,
/// `rc=1` and NO OUTPUT FILE WRITTEN, so a `vl build -O` would leave the unoptimized
/// module on disk and `bail!` — and the flag is set here AHEAD of the emitter writing
/// those opcodes so the day it does, `-O` does not break. Both engines VL targets
/// (wasmtime 47, V8) have bulk memory on by default: it is wasm 2.0 core, so enabling
/// it for binaryen costs nothing and closes a loud future failure.
/// See `docs/internals/buffer-design.md` §B4.
///
/// `--enable-tail-call` is the same shape of flag for the same reason. Binaryen 130
/// HARD-FAILS validation on `return_call`/`return_call_indirect` without it —
/// measured: `rc=1`, "return_call* requires tail calls", and NO OUTPUT FILE
/// WRITTEN, so `vl build -O` would `bail!` on every tail-recursive program, and the
/// emitter writes `return_call` for a direct tail call (ROADMAP B18). Measured with
/// it: `return_call` survives both `-O` and the full release profile intact, and
/// wasmtime runs the result with no host change (the proposal is on by default).
/// Because the enables are orthogonal to the optimization level, this belongs in the
/// SHARED list — a rung that missed it would fail on exactly the programs the other rung optimizes fine.
///
/// `--enable-simd` is the same shape once more — the fixed-width 128-bit SIMD flag.
/// Binaryen 130 rejects any `0xFD` opcode (`v128.*`, `f32x4.*`, …) without it, the
/// same `rc=1`, no-output-file failure the two above have; it is enabled here AHEAD
/// of the emitter writing a SIMD opcode so `-O` and `wasm-dis` accept it the day it
/// does. Fixed SIMD is wasm baseline and wasmtime 47 runs it with no host change.
/// Relaxed SIMD is a SEPARATE `--enable-relaxed-simd` flag, deliberately NOT enabled
/// — its ops are non-deterministic (`simd-design.md` §A4/O6). See §G (S0).
///
/// `--enable-threads` is the atomics flag (`simd-design.md` §G1 "Atomics"). Binaryen 130
/// rejects every `0xFE` opcode without it ("Atomic operations require threads"), the same
/// no-output-file failure. It is on for every module, not only one that uses an atomic,
/// because it is byte-neutral where no atomic appears (measured on the corpus at both rungs
/// and on the compiler seed; see the PR that added it). It is independent of `shared`
/// memory, and a `--shared-memory` build needs it for the same reason: binaryen refuses a
/// shared memory without it, and it is already here.
/// wasmtime needs no change: its `threads` feature is on by default and validates atomics
/// on an ordinary (non-shared) memory.
///
/// `--enable-nontrapping-float-to-int` is the saturating-truncation flag (the eight
/// `__trunc_sat_…__` intrinsics, `0xFC 0..7`). Binaryen 130 rejects `i32.trunc_sat_f32_s`
/// and its siblings without it ("all used features should be allowed"), the same
/// no-output-file failure. It is wasm 2.0 core, on by default in wasmtime and V8, and
/// byte-neutral for a module that uses none (see the PR that added it).
///
/// `--enable-multivalue` is for the twins the multi-value step writes (D3625): a function
/// with more than one result. Binaryen 130 refuses one without it. It is wasm 2.0 core, on
/// by default in wasmtime and in V8 since 8.5, and byte-neutral where no twin was written:
/// measured on the compiler seed at both rungs, the same bytes with the flag as without.
const BINARYEN_FEATURES: &[&str] = &[
    "--enable-reference-types",
    "--enable-gc",
    "--enable-bulk-memory",
    "--enable-tail-call",
    "--enable-simd",
    "--enable-threads",
    "--enable-nontrapping-float-to-int",
    "--enable-multivalue",
];

/// The low region binaryen's own `--low-memory-unused` assumes, fixed in binaryen 130.
pub(crate) const LOW_MEMORY_BINARYEN: i64 = 1024;

/// The lowest heap base outside a `--low-memory-unused=<bytes>` promise: `bytes` rounded up to
/// the multiple of 8 every base has to be.
pub(crate) fn heap_base_above(bytes: i64) -> i64 {
    (bytes + 7) & !7
}

/// Stages `bytes` as the compiler's `optIn`, through linear memory in chunks; the optimizer's
/// exports (`compiler/opt_scan.vl`) read it. A seed without them cannot build `-O`.
fn opt_stage(store: &mut Store<()>, inst: &Instance, bytes: &[u8]) -> Result<()> {
    let predates = |e: Error| {
        e.context(
            "`-O` stages the module through the compiler's `optInReset` and \
             `optStripSrc`, which this seed predates",
        )
    };
    inst.get_typed_func::<(), i32>(&mut *store, "optStripSrc")
        .map_err(predates)?;
    let reset = inst
        .get_typed_func::<(), i32>(&mut *store, "optInReset")
        .map_err(predates)?;
    let load = inst.get_typed_func::<i32, i32>(&mut *store, "optInLoad")?;
    let mem = io_mem(&mut *store, inst)
        .ok_or_else(|| Error::msg("the compiler exports no staging memory for optInLoad"))?;
    reset.call(&mut *store, ())?;
    let cap = mem.data_size(&*store).max(1);
    for chunk in bytes.chunks(cap) {
        mem.write(&mut *store, 0, chunk)?;
        load.call(&mut *store, chunk.len() as i32)?;
    }
    Ok(())
}

/// `bytes` without its `vl-src` section (`None` when it has none), by the compiler's
/// `optStripSrc`, on `session` when the build still holds one, else on a fresh instance.
pub(crate) fn strip_src(
    bytes: &[u8],
    session: Option<&mut (Store<()>, Instance)>,
    engine: &Engine,
    compiler: &CompilerSource,
) -> Result<Option<Vec<u8>>> {
    section_op(bytes, session, engine, compiler, SectionOp::StripSrc, None)
}

/// The compiler's module-rewriting exports over the staged `optIn` (`compiler/opt_scan.vl`).
#[derive(Clone, Copy)]
pub(crate) enum SectionOp {
    StripSrc,
    StripCustom,
    SetMapUrl,
}

/// `bytes` rewritten by the compiler's section export `op` with `arg` staged as its argument
/// (`optArgLoad`); `None` when `op` answers 0.
pub(crate) fn section_op(
    bytes: &[u8],
    session: Option<&mut (Store<()>, Instance)>,
    engine: &Engine,
    compiler: &CompilerSource,
    op: SectionOp,
    arg: Option<&str>,
) -> Result<Option<Vec<u8>>> {
    with_compiler(session, engine, compiler, |store, inst| {
        opt_stage(store, inst, bytes)?;
        if let Some(a) = arg {
            opt_stage_arg(store, inst, a.as_bytes())?;
        }
        let f = match op {
            SectionOp::StripSrc => inst.get_typed_func::<(), i32>(&mut *store, "optStripSrc")?,
            SectionOp::StripCustom => {
                inst.get_typed_func::<(), i32>(&mut *store, "optStripCustom")?
            }
            SectionOp::SetMapUrl => inst.get_typed_func::<(), i32>(&mut *store, "optSetMapUrl")?,
        };
        let done = f.call(&mut *store, ())? == 1;
        let out = BytesOut::probe(store, inst, "optOut")?.read(store)?;
        Ok(done.then_some(out))
    })
}

/// `f` on `session` when the build still holds a compiler instance, else on a fresh one.
pub(crate) fn with_compiler<T>(
    session: Option<&mut (Store<()>, Instance)>,
    engine: &Engine,
    compiler: &CompilerSource,
    f: impl FnOnce(&mut Store<()>, &Instance) -> Result<T>,
) -> Result<T> {
    let mut fresh = None;
    let (store, inst) = match session {
        Some(s) => s,
        None => fresh.insert(load_compiler(engine, compiler)?),
    };
    f(store, inst)
}

/// Stage `arg` as the argument of the compiler's `optStripCustom` and `optSetMapUrl`.
fn opt_stage_arg(store: &mut Store<()>, inst: &Instance, arg: &[u8]) -> Result<()> {
    let reset = inst.get_typed_func::<(), i32>(&mut *store, "optArgReset")?;
    let load = inst.get_typed_func::<i32, i32>(&mut *store, "optArgLoad")?;
    reset.call(&mut *store, ())?;
    load_staged(store, inst, &load, arg)
}

/// Stage `bytes` as the input of the compiler's `src_rows.vl` (`srcInLoad`).
fn src_stage(store: &mut Store<()>, inst: &Instance, bytes: &[u8]) -> Result<()> {
    let reset = inst.get_typed_func::<(), i32>(&mut *store, "srcInReset")?;
    let load = inst.get_typed_func::<i32, i32>(&mut *store, "srcInLoad")?;
    reset.call(&mut *store, ())?;
    load_staged(store, inst, &load, bytes)
}

/// `bytes` through the staging memory, one `load(count)` per window-sized chunk.
pub(crate) fn load_staged(
    store: &mut Store<()>,
    inst: &Instance,
    load: &TypedFunc<i32, i32>,
    bytes: &[u8],
) -> Result<()> {
    let mem = io_mem(&mut *store, inst)
        .ok_or_else(|| Error::msg("the compiler exports no staging memory"))?;
    let cap = mem.data_size(&*store).max(1);
    for chunk in bytes.chunks(cap) {
        mem.write(&mut *store, 0, chunk)?;
        load.call(&mut *store, chunk.len() as i32)?;
    }
    Ok(())
}

/// Stage `arg` as the compiler's `hostArg` (`compiler/host_arg.vl`).
pub(crate) fn stage_host_arg(store: &mut Store<()>, inst: &Instance, arg: &str) -> Result<()> {
    let reset = inst.get_typed_func::<(), i32>(&mut *store, "hostArgReset")?;
    let input = StrIn::probe(store, inst, "hostArg")?;
    reset.call(&mut *store, ())?;
    input.send(store, arg)
}

/// `$VL_INLINE_FAULT`: 1 faults the census (`optInline`), 2 the decision, 3 the rewrite
/// (`optInlineRewrite`) and 4 the list-flattening step (`optInlineFlatStep`).
fn inline_fault() -> u32 {
    std::env::var("VL_INLINE_FAULT")
        .ok()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(0)
}

/// `optPipeStart`'s option bits (`O_*` in `compiler/opt_pipe.vl`), from the build's flags and
/// the variables the `-O` chain reads.
pub(crate) fn opt_pipe_options(
    names: bool,
    stable_layout: bool,
    map: bool,
    engine_wasmtime: bool,
) -> Result<i32> {
    let set = |n: &str| std::env::var_os(n).is_some_and(|v| !v.is_empty());
    let on = |n: &str| std::env::var_os(n).is_some_and(|v| !v.is_empty() && v != "0");
    let roundtrip = match std::env::var("VL_OPT_ROUNDTRIP")
        .unwrap_or_default()
        .as_str()
    {
        "" => 0,
        "1" => 256,
        "fault" => 256 | 512,
        other => bail!("$VL_OPT_ROUNDTRIP={other} — expected `1` or `fault`"),
    };
    let bits = [
        (set("VL_OPT_NO_INLINE"), 1),
        (on("VL_INLINE_EXPLAIN"), 2),
        (on("VL_INLINE_REBOX"), 4),
        (on("VL_INLINE_SPILL"), 8),
        (on("VL_OPT_NO_FLAT"), 16),
        (set("VL_OPT_NO_MULTIVALUE"), 32),
        (on("VL_MV_EXPLAIN"), 64),
        (on("VL_MV_FAULT"), 128),
        (map, 1024),
        (names, 2048),
        (stable_layout, 4096),
        (set("VL_OPT_INLINE_DUMP"), 8192),
        (set("VL_OPT_FLAT_DUMP"), 16384),
        (set("VL_OPT_MV_DUMP"), 32768),
        (set("VL_OPT_ESCAPE_DUMP"), 65536),
        (engine_wasmtime, 131072),
        (set("VL_OPT_NO_CHUNK"), 262144),
    ];
    Ok(bits
        .iter()
        .filter(|(b, _)| *b)
        .fold(roundtrip, |acc, (_, bit)| acc | bit))
}

/// The compiler's whole `-O` chain (`optPipeStart`, `compiler/opt_pipe.vl`) on `bytes`, on one
/// instance: the host answers its requests — validating a module, printing, a source map's
/// moves, a dump, the escape step's `wasm-opt` run — and writes the module it ends with to
/// `sink`. Answers the rung's `wasm-opt` argv over it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn opt_pipeline(
    bytes: &[u8],
    sink: &str,
    flag: &str,
    options: i32,
    low_memory: Option<i64>,
    map: Option<&str>,
    moved: &mut dyn FnMut(&[u8]) -> Result<()>,
    engine: &Engine,
    compiler: &CompilerSource,
) -> Result<Vec<String>> {
    let validate = |b: &[u8]| {
        wasmparser::Validator::new_with_features(wasmparser::WasmFeatures::all())
            .validate_all(b)
            .map(|_| ())
    };
    // The input validates on another thread while the steps before its answer run.
    std::thread::scope(|s| {
        let mut check = Some(s.spawn(|| validate(bytes).is_ok()));
        let mut input_valid = None;
        let (mut store, inst) = load_compiler(engine, compiler)?;
        opt_stage(&mut store, &inst, bytes)?;
        let start = inst
            .get_typed_func::<(i32, i32, i32, i32), i32>(&mut store, "optPipeStart")
            .map_err(|e| {
                e.context(
                    "`-O` runs through the compiler's `optPipeStart`, which this seed predates",
                )
            })?;
        let resume = inst.get_typed_func::<i32, i32>(&mut store, "optPipeResume")?;
        let argv_of = inst.get_typed_func::<(), i32>(&mut store, "optPipeArgv")?;
        let rung = if flag == "-O3" { 3 } else { 1 };
        let low = low_memory.map_or(0, |n| n as i32);
        let fault = inline_fault() as i32;
        let mut rq = start.call(&mut store, (rung, low, options, fault))?;
        loop {
            let data = BytesOut::probe(&mut store, &inst, "optOut")?.read(&mut store)?;
            let argv = |store: &mut Store<()>| -> Result<Vec<String>> {
                argv_of.call(&mut *store, ())?;
                let text = BytesOut::probe(&mut *store, &inst, "optOut")?.read(&mut *store)?;
                Ok(String::from_utf8_lossy(&text)
                    .split_terminator('\n')
                    .map(String::from)
                    .collect())
            };
            let answer = match rq {
                0 => {
                    std::fs::write(sink, &data)?;
                    return argv(&mut store);
                }
                1 => {
                    eprint!("{}", String::from_utf8_lossy(&data));
                    0
                }
                2 => match validate(&data) {
                    Ok(()) => 1,
                    Err(e) => {
                        opt_stage(&mut store, &inst, e.to_string().as_bytes())?;
                        0
                    }
                },
                3 => *input_valid
                    .get_or_insert_with(|| check.take().is_some_and(|h| h.join().unwrap_or(false)))
                    as i32,
                4 => {
                    moved(&data)?;
                    0
                }
                5..=8 => {
                    let var = [
                        "VL_OPT_INLINE_DUMP",
                        "VL_OPT_FLAT_DUMP",
                        "VL_OPT_MV_DUMP",
                        "VL_OPT_ESCAPE_DUMP",
                    ][(rq - 5) as usize];
                    if let Some(dump) = std::env::var_os(var).filter(|v| !v.is_empty()) {
                        std::fs::write(dump, &data)?;
                    }
                    0
                }
                9 => {
                    let passes = argv(&mut store)?;
                    std::fs::write(sink, &data)?;
                    optimize_in_place(sink, flag, &passes, map)?;
                    let stepped = std::fs::read(sink).map_err(|e| {
                        Error::from(e).context(format!("reading back the {flag}'d `{sink}`"))
                    })?;
                    opt_stage(&mut store, &inst, &stepped)?;
                    1
                }
                10 => bail!("{}", String::from_utf8_lossy(&data)),
                rc => {
                    bail!("the compiler's -O pipeline made a request this host does not know: {rc}")
                }
            };
            rq = resume.call(&mut store, answer)?;
        }
    })
}

/// The `wasm-opt` worker count when `$BINARYEN_CORES` is unset. Measured on plumb units
/// (docs/internals/optimizer-in-vl.md): four threads cost the CPU of
/// one, while binaryen's default of one per core cost 1.2-1.7x that and 2.5x the memory.
const BINARYEN_CORES_DEFAULT: usize = 4;

/// Shell out to `wasm-opt` to rewrite the emitted module IN PLACE with one of the
/// two rungs above (`passes` from `rung_argv`, its `--no-inline` marks first, since
/// `--no-inline=` is itself a pass and must run before the inliner), or with the escape step
/// (`ESCAPE_INLINE_PASSES`) that runs before them.
///
/// A missing `wasm-opt` is a HARD ERROR, not a soft no-op. `-O` / `-O3` are never
/// implied — a build only reaches here because the caller typed the flag — and
/// silently handing back an unoptimized module at exit 0 makes every downstream
/// check believe it got an optimized one. That is not hypothetical: it has produced
/// published `-O3` timings that were re-runs of the `-O0` module (byte-identical,
/// md5 verified) more than once, and both `bench/run.sh` and the `selfhost_native_opt`
/// tests carry hand-written guards that exist only to detect this. A plain
/// `vl build` never calls this function, so a toolchain without binaryen keeps
/// working for every build that did not ask to be optimized.
///
/// `map`, when given, is the module's source map: binaryen reads it and writes it back
/// rewritten for the module it writes (`--source-map`, D3561).
///
/// Runs `wasm-opt` over `path` in place, once per `--then`-separated stage of `passes`, each
/// stage on the one before's output; with no `--then` it is one run.
pub(crate) fn optimize_in_place<S: AsRef<str>>(
    path: &str,
    flag: &str,
    passes: &[S],
    map: Option<&str>,
) -> Result<()> {
    let all: Vec<&str> = passes.iter().map(AsRef::as_ref).collect();
    for stage in all.split(|p| *p == "--then") {
        optimize_stage(path, flag, stage, map)?;
    }
    Ok(())
}

fn optimize_stage(path: &str, flag: &str, passes: &[&str], map: Option<&str>) -> Result<()> {
    let Some(opt) = binaryen_tool("wasm-opt", "VL_WASM_OPT") else {
        // The unoptimized module is already on disk at this point. Leaving it there
        // would re-open the hole from the other side: a caller that ignores the exit
        // status still finds a plausible artifact, and a previously-good output has
        // just been overwritten by an unoptimized one. A failed build leaves nothing.
        let _ = std::fs::remove_file(path);
        let install = if cfg!(target_os = "macos") {
            "`brew install binaryen`"
        } else {
            "your package manager, or https://github.com/WebAssembly/binaryen/releases"
        };
        bail!(
            "{flag} requires `wasm-opt` and none was found on PATH — install binaryen ({install}), \
             or set $VL_WASM_OPT. (Build without {flag} to emit the unoptimized module.)"
        );
    };
    let mut argv: Vec<&str> = vec![path];
    argv.extend_from_slice(passes);
    argv.extend_from_slice(BINARYEN_FEATURES);
    if let Some(m) = map {
        argv.extend_from_slice(&["--input-source-map", m, "--output-source-map", m]);
    }
    argv.extend_from_slice(&["-o", path]);
    let mut cmd = std::process::Command::new(&opt);
    cmd.args(&argv);
    // Binaryen spins a worker per core by default; past a handful the extra threads buy
    // little wall time and cost CPU and memory, which is what a build farm pays for. An
    // explicit `$BINARYEN_CORES` wins, then `$VL_JOBS`; only with neither set does the cap
    // apply. The output does not depend on the thread count.
    if std::env::var_os("BINARYEN_CORES").is_none() {
        let cores = match vl_jobs() {
            Some(n) => n,
            None => std::thread::available_parallelism()
                .map_or(1, |n| n.get())
                .min(BINARYEN_CORES_DEFAULT),
        };
        cmd.env("BINARYEN_CORES", cores.to_string());
    }
    let status = cmd
        .status()
        .map_err(|e| Error::from(e).context(format!("running wasm-opt `{opt}`")))?;
    if !status.success() {
        bail!("wasm-opt `{opt}` failed (exit {:?})", status.code());
    }
    Ok(())
}

/// `vl build --wat`: shell out to `wasm-dis` to write a `.wat` text dump beside the
/// emitted module. Like `-O`, WasmGC output needs the GC + reference-type features
/// enabled for `wasm-dis` to parse it (NOT `-all` — see `optimize_in_place`), and
/// carries `--enable-bulk-memory` for symmetry with `-O`. Measured: `wasm-dis`
/// tolerates bulk-memory opcodes either way (rc=0 both), so this flag changes nothing
/// today — the shared `BINARYEN_FEATURES` is what keeps the binaryen call sites from
/// drifting apart. A missing `wasm-dis` is a soft no-op (the `.wasm` is already written).
pub(crate) fn disassemble_to_wat(wasm_path: &str, wat_path: &str) -> Result<()> {
    let Some(dis) = binaryen_tool("wasm-dis", "VL_WASM_DIS") else {
        binaryen_missing_note("--wat", "wasm-dis", "VL_WASM_DIS", "skipped the .wat");
        return Ok(());
    };
    let mut argv: Vec<&str> = vec![wasm_path];
    argv.extend_from_slice(BINARYEN_FEATURES);
    argv.extend_from_slice(&["-o", wat_path]);
    let status = std::process::Command::new(&dis)
        .args(&argv)
        .status()
        .map_err(|e| Error::from(e).context(format!("running wasm-dis `{dis}`")))?;
    if !status.success() {
        bail!("wasm-dis `{dis}` failed (exit {:?})", status.code());
    }
    // A native Windows `wasm-dis` writes `\r\n`; the dump is `\n` on every platform.
    if cfg!(windows) {
        if let Ok(text) = std::fs::read_to_string(wat_path) {
            if text.contains('\r') {
                std::fs::write(wat_path, text.replace("\r\n", "\n"))?;
            }
        }
    }
    println!("wrote {wat_path}");
    Ok(())
}

/// One ULEB128 from `b` at `*i`, or `None` on a truncated or over-long encoding. Every
/// read is bounds-checked: this parses a section the host did not necessarily emit.
pub(crate) fn uleb(b: &[u8], i: &mut usize) -> Option<u32> {
    let (mut v, mut shift) = (0u32, 0u32);
    loop {
        let byte = *b.get(*i)?;
        *i += 1;
        v |= ((byte & 0x7f) as u32).checked_shl(shift)?;
        if byte < 0x80 {
            return Some(v);
        }
        shift += 7;
        if shift > 28 {
            return None;
        }
    }
}

/// A length-prefixed name from `b` at `*i`.
pub(crate) fn wasm_name(b: &[u8], i: &mut usize) -> Option<String> {
    let n = uleb(b, i)? as usize;
    let end = i.checked_add(n)?;
    let s = std::str::from_utf8(b.get(*i..end)?).ok()?.to_string();
    *i = end;
    Some(s)
}

/// The module currently running, for `report` to resolve a trap frame's offset against its
/// `vl-src` rows. Set where the module's bytes are in hand and cleared nowhere: a process runs
/// one user program, and `vl test`'s many modules each overwrite it before their own call.
pub(crate) static SRC_MODULE: Mutex<Option<Vec<u8>>> = Mutex::new(None);

pub(crate) fn note_src_map(bytes: &[u8]) {
    if let Ok(mut slot) = SRC_MODULE.lock() {
        *slot = Some(bytes.to_vec());
    }
}

/// The module offsets of a trap's wasm frames, innermost first, for `trap_report`.
pub(crate) fn wasm_frames(err: &Error) -> Vec<u32> {
    // anyhow's own downcast, not the `chain()` one: wasmtime attaches the backtrace as a
    // CONTEXT value and `WasmBacktrace` does not implement `std::error::Error`.
    let Some(bt) = err.downcast_ref::<WasmBacktrace>() else {
        return Vec::new();
    };
    bt.frames()
        .iter()
        .filter_map(|f| Some(f.module_offset()? as u32))
        .collect()
}

/// Reads `bytes`' `vl-src` rows into the compiler's `src_rows.vl`; false when it has none.
pub(crate) fn src_rows_load(store: &mut Store<()>, inst: &Instance, bytes: &[u8]) -> Result<bool> {
    src_stage(store, inst, bytes)?;
    let load = inst.get_typed_func::<(), i32>(&mut *store, "srcRowsLoad")?;
    Ok(load.call(&mut *store, ())? == 1)
}

/// Moves the loaded rows through a `-O` step's moves stream (`srcRowsMove`).
pub(crate) fn src_rows_move(store: &mut Store<()>, inst: &Instance, moves: &[u8]) -> Result<()> {
    src_stage(store, inst, moves)?;
    let mv = inst.get_typed_func::<(), i32>(&mut *store, "srcRowsMove")?;
    if mv.call(&mut *store, ())? != 1 {
        bail!("the compiler's -O pipeline wrote a moves stream it cannot read");
    }
    Ok(())
}

// ── `--source-map`: the `vl-src` rows as a wasm source map, through binaryen ─────────
//
// The `vl-src` rows describe the EMITTER's bytes, which `-O`/`-O3` rewrite. A standard source map
// (v3, the wasm convention: one generated line, each segment's column a MODULE byte offset) is
// what binaryen can carry through its own rewrite with
// `--input-source-map`/`--output-source-map`, what DevTools reads off a `sourceMappingURL`
// section, and what `vl addr2line` reads offline — so the build writes one, and every `wasm-opt`
// run threads it (D3561).

/// `p`'s real path, for `CMD_REALPATH` and the source map's directories: symlinks resolved,
/// `/`-separated, without Windows' `\\?\` prefix. `None` when it does not resolve.
pub(crate) fn real_path(p: &str) -> Option<String> {
    let real = std::fs::canonicalize(p).ok()?;
    let s = real.to_string_lossy();
    let s = s.strip_prefix(r"\\?\").unwrap_or(&s);
    Some(if cfg!(windows) {
        s.replace('\\', "/")
    } else {
        s.to_string()
    })
}

/// Writes the source map of the rows loaded in `inst` to `mp`. The seed names the sources
/// relative to the map's directory from the real paths of it and the input's (`srcMapJsonDirs`).
pub(crate) fn write_source_map(
    store: &mut Store<()>,
    inst: &Instance,
    mp: &str,
    input: &str,
    out: &str,
) -> Result<()> {
    let real_dir = |p: &str| {
        let d = std::path::Path::new(p)
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .map_or_else(|| ".".to_string(), |d| d.to_string_lossy().into_owned());
        real_path(&d).unwrap_or_default()
    };
    let input_arg = if cfg!(windows) {
        input.replace('\\', "/")
    } else {
        input.to_string()
    };
    stage_host_arg(
        store,
        inst,
        &format!("{}\0{}\0{input_arg}", real_dir(out), real_dir(input)),
    )?;
    let json = inst.get_typed_func::<(), i32>(&mut *store, "srcMapJsonDirs")?;
    json.call(&mut *store, ())?;
    let text = BytesOut::probe(store, inst, "srcOut")?.read(store)?;
    std::fs::write(mp, text).map_err(|e| Error::from(e).context(format!("writing `{mp}`")))
}
