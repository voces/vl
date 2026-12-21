//! `vl test`'s mechanism half (docs/internals/vl-test-design.md): test files, the parallel compile
//! and run pools, and `vl check`'s root pool.

use std::sync::{Arc, Mutex};
use wasmtime::*;
use crate::{compile_cache, from_compiler, MAIN_THREAD_STACK, Palette};
use crate::compile::{
    BytesOut, malformed_cached_result, read_guest_str, read_module_key, RootIn,
    stage_vl_root_and_cwd, staged_root_and_cwd, StrIn, StrOut,
};
use crate::compile_cache::user_module;
use crate::engine::{
    gc_engine, gc_heap_initial, guest_fuel_on, guest_profile_path, run_collector,
    TEST_GC_HEAP_INITIAL, weigh_guest_fuel_tail,
};
use crate::floor::{io_drain, io_win_of_instance};
use crate::program::{extern_bool_names, instantiate_program, trap_render};
use crate::pump::{
    CMD_CHECK_ROOT_DONE, CMD_DONE, CMD_LIST_DIR, CMD_PRINT_ERR, CMD_PRINT_OUT, CMD_READ_FILE,
    CMD_TEST_STASH, read_cli_str,
};
use crate::seed::{compiler_hash, CompilerSource, instantiate_compiler};

// ── `vl test` — the runner's MECHANISM half (docs/internals/vl-test-design.md) ──
// All runner POLICY (discovery, compilation, the plan, the report, the exit code)
// is VL, in `compiler/cli.vl`. What lands here is exactly what a wasm program
// cannot do for itself: instantiate modules, schedule them across OS threads, and
// catch a trap without dying. Three commands cross the boundary — stash a compiled
// module, collect the registries, run the plan.

/// One test file the brain compiled and handed over: its path (for messages) and
/// the module bytes the emitter produced.
pub(crate) struct TestFile {
    pub(crate) path: String,
    pub(crate) bytes: Vec<u8>,
}

/// What COLLECTION learned about one file. The `Module` is kept so the run phase
/// does not pay Cranelift a second time — collection is where that cost lands, and
/// it is paid in parallel.
pub(crate) struct TestRegistry {
    /// The file's path as the report names it, for `--no-capture`'s `=== RUN` lines.
    path: String,
    module: Option<Module>,
    /// The module's `boolean` extern globals (`extern_bool_names`), for each re-instantiation.
    ext_bools: Vec<String>,
    pub(crate) names: Vec<String>,
    pub(crate) skips: Vec<i32>,
    /// "" unless the module failed to load or its top level trapped during
    /// registration — then this file contributes no tests and one failure.
    pub(crate) error: String,
    /// The instance collection ran the top level in. The run phase takes it, so a file's
    /// top level runs once per `vl test` rather than once per phase; reading the registry
    /// changes no state, so it is still registered-but-untouched when the first test runs.
    /// `None` when the file is re-instantiated for its run instead (`test_keep_instance`).
    live: Mutex<Option<(Store<()>, Instance)>>,
    /// Where `live` and every re-instantiation print (`TestSink`).
    sink: TestSink,
    /// What the top level printed while collection ran it, reported as the file's own block.
    pub(crate) top_output: String,
}

/// A test file's output capture. Collection opens it to keep what the top level prints; the
/// run phase clears it before each test, so a re-instantiation's top level reaches no test.
/// A `stream` sink (`--no-capture`) writes each line to stdout as it is printed instead.
#[derive(Clone, Default)]
struct TestSink {
    buf: Arc<Mutex<Vec<u8>>>,
    on: Arc<std::sync::atomic::AtomicBool>,
    stream: bool,
}

impl TestSink {
    fn streaming(stream: bool) -> TestSink {
        TestSink {
            stream,
            ..TestSink::default()
        }
    }

    fn open(&self) {
        self.on.store(true, std::sync::atomic::Ordering::Relaxed);
    }

    /// Take what the sink holds, leaving it empty.
    fn take(&self) -> String {
        String::from_utf8_lossy(&std::mem::take(&mut *self.buf.lock().unwrap())).into_owned()
    }

    /// Under `--no-capture`, a `=== RUN` line on stdout before the output it heads, so a
    /// hang shows which test or file was running.
    fn announce(&self, what: &str) {
        if self.stream {
            use std::io::Write as _;
            let mut out = std::io::stdout().lock();
            let _ = writeln!(out, "=== RUN  {what}");
            let _ = out.flush();
        }
    }

    fn writer(&self) -> impl Fn(&[u8]) + Send + Sync + Clone + 'static {
        let sink = self.clone();
        move |bytes: &[u8]| {
            if sink.stream {
                use std::io::Write as _;
                let mut out = std::io::stdout().lock();
                let _ = out.write_all(bytes);
                let _ = out.flush();
            } else if sink.on.load(std::sync::atomic::Ordering::Relaxed) {
                sink.buf.lock().unwrap().extend_from_slice(bytes);
            }
        }
    }
}

/// The outcome of one planned test. `status`: 0 passed, 1 failed, 2 skipped.
pub(crate) struct TestOutcome {
    pub(crate) status: i32,
    pub(crate) message: String,
    pub(crate) output: String,
}

/// Run `job` over `0..n` across `jobs` OS threads and return the results IN INDEX
/// ORDER, so the report is deterministic however the work was scheduled.
///
/// Hand-rolled over `std::thread::scope` + an atomic cursor rather than pulling in
/// rayon: the host's whole dependency list is wasmtime + anyhow, and at this
/// granularity (one unit of work = one wasm module) a work-stealing scheduler buys
/// nothing a shared cursor does not.
pub(crate) fn parallel_map<T: Send>(n: usize, jobs: usize, job: impl Fn(usize) -> T + Sync) -> Vec<T> {
    parallel_map_stack(n, jobs, None, job)
}

/// `parallel_map` on threads with a `stack`-byte native stack. A worker that runs the
/// compiler seed needs `MAIN_THREAD_STACK`, because the seed engine's wasm stack is
/// sized for the thread `main` runs on.
pub(crate) fn parallel_map_stack<T: Send>(
    n: usize,
    jobs: usize,
    stack: Option<usize>,
    job: impl Fn(usize) -> T + Sync,
) -> Vec<T> {
    if n == 0 {
        return Vec::new();
    }
    use std::sync::atomic::{AtomicUsize, Ordering};
    let workers = jobs.max(1).min(n);
    let cursor = AtomicUsize::new(0);
    let slots: Vec<Mutex<Option<T>>> = (0..n).map(|_| Mutex::new(None)).collect();
    let slots_ref = &slots;
    let job_ref = &job;
    let cursor_ref = &cursor;
    let work = move || loop {
        let i = cursor_ref.fetch_add(1, Ordering::Relaxed);
        if i >= n {
            break;
        }
        let value = job_ref(i);
        *slots_ref[i].lock().unwrap() = Some(value);
    };
    std::thread::scope(|scope| {
        let mut started = 0;
        for _ in 0..workers {
            let mut builder = std::thread::Builder::new();
            if let Some(bytes) = stack {
                builder = builder.stack_size(bytes);
            }
            // A refused reservation starts no thread at all. A smaller native stack
            // under an engine whose wasm stack was sized for `stack` would abort the
            // process where the wasm should trap, so the workers that did start drain
            // the cursor, and with none started the calling thread runs the work.
            if builder.spawn_scoped(scope, work).is_ok() {
                started += 1;
            }
        }
        if started == 0 {
            work();
        }
    });
    slots
        .into_iter()
        .map(|slot| {
            slot.into_inner()
                .unwrap()
                .expect("every index is assigned exactly once")
        })
        .collect()
}

thread_local! {
    /// Set while the test runner runs a file's top level or tests on this thread: `__trap_flush__` keeps the reason in
    /// `TRAP_REASON` for the failing test's message rather than writing it to stderr.
    pub(crate) static TRAP_KEEP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static TRAP_REASON: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}

/// Keeps trap reasons on this thread until dropped, however the test runner returns.
struct TrapKeepGuard;
impl TrapKeepGuard {
    fn keep() -> Self {
        TRAP_KEEP.with(|k| k.set(true));
        TRAP_REASON.with(|r| r.borrow_mut().clear());
        TrapKeepGuard
    }
}
impl Drop for TrapKeepGuard {
    fn drop(&mut self) {
        TRAP_KEEP.with(|k| k.set(false));
    }
}

/// `trap_text`, after the reason the guest handed `__trap_flush__` (diagnostics.md D6.1), taken.
fn trap_text_with_reason(e: &Error) -> String {
    let reason = TRAP_REASON.with(|r| std::mem::take(&mut *r.borrow_mut()));
    if reason.is_empty() {
        trap_text(e)
    } else {
        format!("{reason}\n{}", trap_text(e))
    }
}

/// The one-line cause of an execution failure, for a test report, rendered by the seed
/// (`trapCauseBuild`) from the error's facts: its text, its root cause's and a trap's kind.
fn trap_text(e: &Error) -> String {
    let trap = e.downcast_ref::<Trap>();
    let head = trap.map_or_else(|| format!("{e}"), Trap::to_string);
    let root = e.chain().last().map_or_else(String::new, |c| c.to_string());
    trap_render("trapCauseBuild", None, &head, &root, "", "", &[]).unwrap_or(head)
}

/// Read a `<len>(i)` / `<at>(i, j)` indexed string off a test instance — the same
/// per-code-point crossing the module fetch loop uses.
fn read_test_str(
    store: &mut Store<()>,
    len: &TypedFunc<i32, i32>,
    at: &TypedFunc<(i32, i32), i32>,
    i: i32,
) -> Result<String> {
    let n = len.call(&mut *store, i)?;
    read_guest_str(n, |j| Ok(at.call(&mut *store, (i, j))?))
}

/// The memory a kept collection instance must leave free. Every file's kept instance
/// stays live until its run, so a suite whose top levels hold large data would hold all
/// of it at once; below this headroom a file is re-instantiated for its run instead.
const TEST_KEEP_HEADROOM: u64 = 4 << 30;

/// Whether collection may keep this file's instance for the run (`TEST_KEEP_HEADROOM`).
/// Kept when the headroom cannot be read, as on a host with no `/proc/meminfo`.
fn test_keep_instance() -> bool {
    memory_headroom().is_none_or(|bytes| bytes >= TEST_KEEP_HEADROOM)
}

/// Collect one file's registry: load the module, instantiate it (which RUNS the
/// registrations), and read the `vlt*` exports back. The instance is kept for the run.
///
/// What the top level prints belongs to no test: it is kept as `top_output`, the file's own
/// block in the report, including what printed before a top-level trap.
pub(crate) fn collect_test_file(engine: &Engine, file: &TestFile, stream: bool) -> TestRegistry {
    let _keep = TrapKeepGuard::keep();
    let sink = TestSink::streaming(stream);
    let failed = |error: String| TestRegistry {
        path: file.path.clone(),
        module: None,
        ext_bools: Vec::new(),
        names: Vec::new(),
        skips: Vec::new(),
        error,
        live: Mutex::new(None),
        sink: TestSink::streaming(stream),
        top_output: sink.take(),
    };
    let module = match user_module(engine, &file.bytes) {
        Ok(m) => m,
        // The emitter produced bytes the engine will not load — a compiler bug, not
        // a test failure, so name the file the host was given.
        Err(e) => {
            return failed(format!(
                "`{}` emitted a module the engine rejected: {}",
                file.path,
                trap_text(&e)
            ))
        }
    };
    // `Palette::OFF` because this is the instance tests run in (`run_test_file`).
    let ext_bools = extern_bool_names(&file.bytes);
    sink.open();
    sink.announce(&format!("{} (top level)", file.path));
    let (mut store, inst) =
        match instantiate_program(engine, &module, &ext_bools, sink.writer(), Palette::OFF) {
            Ok(pair) => pair,
            Err(e) => return failed(trap_text_with_reason(&e)),
        };
    // A module without the protocol exports registered nothing runnable. That is
    // not an error (an empty `*.test.vl` is legal) — it reports as "no tests".
    let (count, name_len, name_at, skipped) = match (
        inst.get_typed_func::<(), i32>(&mut store, "vltCount"),
        inst.get_typed_func::<i32, i32>(&mut store, "vltNameLen"),
        inst.get_typed_func::<(i32, i32), i32>(&mut store, "vltNameAt"),
        inst.get_typed_func::<i32, i32>(&mut store, "vltSkipped"),
    ) {
        (Ok(c), Ok(l), Ok(a), Ok(s)) => (c, l, a, s),
        _ => {
            return TestRegistry {
                path: file.path.clone(),
                module: Some(module),
                ext_bools,
                names: Vec::new(),
                skips: Vec::new(),
                error: String::new(),
                live: Mutex::new(None),
                top_output: sink.take(),
                sink,
            }
        }
    };
    let read = (|| -> Result<(Vec<String>, Vec<i32>)> {
        let n = count.call(&mut store, ())?;
        let mut names = Vec::with_capacity(n.max(0) as usize);
        let mut skips = Vec::with_capacity(n.max(0) as usize);
        for i in 0..n {
            names.push(read_test_str(&mut store, &name_len, &name_at, i)?);
            skips.push(skipped.call(&mut store, i)?);
        }
        Ok((names, skips))
    })();
    match read {
        Ok((names, skips)) => TestRegistry {
            path: file.path.clone(),
            module: Some(module),
            ext_bools,
            names,
            skips,
            error: String::new(),
            live: Mutex::new(test_keep_instance().then_some((store, inst))),
            top_output: sink.take(),
            sink,
        },
        Err(e) => failed(format!("reading the test registry: {}", trap_text(&e))),
    }
}

/// Run one file's selected tests, in one instance, one at a time — the design's
/// "files parallel, tests within a file serial", which is what lets a file's tests
/// share `beforeAll`-style setup and closure-captured state. The first test runs in
/// the instance collection left (`TestRegistry::live`), so the top level runs once.
///
/// A TRAP fails that test and nothing else: the call unwinds, `vltFail*` still
/// reads the message the matcher recorded, and the module is RE-INSTANTIATED so the
/// next test starts from the registered-but-untouched state (registration replays
/// deterministically). That re-instantiation is the isolation guarantee.
///
/// `selected` is (plan index, the test's index within this file); the returned
/// outcomes carry the plan index back so the caller can scatter them.
pub(crate) fn run_test_file(
    engine: &Engine,
    reg: &TestRegistry,
    selected: &[(usize, i32)],
) -> Vec<(usize, TestOutcome)> {
    let _keep = TrapKeepGuard::keep();
    let bail_all = |msg: &str| -> Vec<(usize, TestOutcome)> {
        selected
            .iter()
            .map(|&(k, _)| {
                (
                    k,
                    TestOutcome {
                        status: 1,
                        message: msg.to_string(),
                        output: String::new(),
                    },
                )
            })
            .collect()
    };
    let Some(module) = &reg.module else {
        return bail_all(&reg.error);
    };
    // Collection's instance, whose top level has already run; a file none of whose
    // tests was selected just drops it.
    let kept = reg.live.lock().unwrap().take();
    if selected.is_empty() {
        return Vec::new();
    }
    let captured = reg.sink.buf.clone();
    let sink = reg.sink.writer();
    reg.sink.open();
    // `Palette::OFF` IS LOAD-BEARING, not a default. A failing test's captured
    // output is pushed CHARACTER BY CHARACTER into a VL string (`out_push`, at
    // CMD_TEST_RUN) for the VL reporter to lay out — so an escape here would be an
    // escape living inside a VL string value, which the ruling forbids, and it
    // would land inside the reporter's own styling rather than beside it. The
    // runner's summary colours itself from the host-resolved `--color` the pump
    // injects; program output stays plain text.
    let mut live = match kept {
        Some(pair) => pair,
        None => {
            reg.sink
                .announce(&format!("{} (top level, again)", reg.path));
            match instantiate_program(engine, module, &reg.ext_bools, sink.clone(), Palette::OFF) {
                Ok(pair) => pair,
                Err(e) => return bail_all(&trap_text_with_reason(&e)),
            }
        }
    };
    let mut out = Vec::with_capacity(selected.len());
    for (done, &(plan_idx, local)) in selected.iter().enumerate() {
        captured.lock().unwrap().clear();
        if let Some(name) = reg.names.get(local as usize) {
            reg.sink.announce(&format!("{}: {name}", reg.path));
        }
        let (store, inst) = &mut live;
        let run = match inst.get_typed_func::<i32, i32>(&mut *store, "vltRun") {
            Ok(f) => f,
            Err(e) => {
                out.push((
                    plan_idx,
                    TestOutcome {
                        status: 1,
                        message: format!("no `vltRun` export: {}", trap_text(&e)),
                        output: String::new(),
                    },
                ));
                continue;
            }
        };
        let result = run.call(&mut *store, local);
        if let Some(w) = io_win_of_instance(&mut *store, inst) {
            io_drain(&mut *store, &w, &sink);
        }
        let text = String::from_utf8_lossy(&captured.lock().unwrap()).into_owned();
        match result {
            Ok(1) => out.push((
                plan_idx,
                TestOutcome {
                    status: 2,
                    message: String::new(),
                    output: String::new(),
                },
            )),
            Ok(0) => out.push((
                plan_idx,
                TestOutcome {
                    status: 0,
                    message: String::new(),
                    output: text,
                },
            )),
            Ok(other) => out.push((
                plan_idx,
                TestOutcome {
                    status: 1,
                    message: format!("`vltRun` returned {other} (expected 0 or 1)"),
                    output: text,
                },
            )),
            Err(e) => {
                // The matcher recorded its message before trapping; read it back off
                // the (unwound but intact) instance. An empty one means the trap came
                // from somewhere else — a raw `__trap__()`, a bad index — so the
                // engine's own trap text is the message.
                let mut message = String::new();
                if let (Ok(len), Ok(at)) = (
                    inst.get_typed_func::<(), i32>(&mut *store, "vltFailLen"),
                    inst.get_typed_func::<i32, i32>(&mut *store, "vltFailAt"),
                ) {
                    if let Ok(s) = read_cli_str(&mut *store, &len, &at) {
                        message = s;
                    }
                }
                if message.is_empty() {
                    message = trap_text_with_reason(&e);
                }
                TRAP_REASON.with(|r| r.borrow_mut().clear());
                out.push((
                    plan_idx,
                    TestOutcome {
                        status: 1,
                        message,
                        output: text,
                    },
                ));
                // Re-instantiate for the next test, when there is one. A failure here is
                // terminal for the rest of THIS file only.
                if done + 1 == selected.len() {
                    break;
                }
                reg.sink
                    .announce(&format!("{} (top level, again after a trap)", reg.path));
                match instantiate_program(
                    engine,
                    module,
                    &reg.ext_bools,
                    sink.clone(),
                    Palette::OFF,
                ) {
                    Ok(pair) => live = pair,
                    Err(e) => {
                        let msg = format!("re-instantiating after a trap: {}", trap_text_with_reason(&e));
                        let done: Vec<usize> = out.iter().map(|(k, _)| *k).collect();
                        for &(k, _) in selected {
                            if !done.contains(&k) {
                                out.push((
                                    k,
                                    TestOutcome {
                                        status: 1,
                                        message: msg.clone(),
                                        output: String::new(),
                                    },
                                ));
                            }
                        }
                        return out;
                    }
                }
            }
        }
    }
    out
}

/// The engine test programs load and run on, built once per `vl test` and shared
/// by BOTH phases. It must be one engine: a `Module` belongs to the engine that
/// compiled it, and instantiating a collect-phase module in a run-phase store built
/// on a second engine fails as `incompatible import type for imports::__print_i32__`
/// — the import types are structurally identical but engine-local, so the mismatch
/// reads as a print-ABI bug and is nothing of the sort. Built lazily so `vl check`
/// and `vl fmt`, which share this pump, never pay for an engine they do not use.
pub(crate) fn test_engine(slot: &mut Option<Engine>) -> Result<Engine> {
    if let Some(engine) = slot {
        return Ok(engine.clone());
    }
    let engine = gc_engine(run_collector()?, gc_heap_initial(TEST_GC_HEAP_INITIAL)?)?;
    *slot = Some(engine.clone());
    Ok(engine)
}

/// How many workers to use: the brain's `--jobs` when it asked for one, else `$VL_JOBS`,
/// else one per available core. (`--jobs` is POLICY the VL side parses; the environment
/// and the ncpu default are mechanism only the host can see.)
pub(crate) fn test_worker_count(requested: i32) -> usize {
    if requested > 0 {
        return requested as usize;
    }
    if let Some(n) = vl_jobs() {
        return n;
    }
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
}

/// `$VL_JOBS` as a positive worker count, or `None` when it is unset. A value that is not a
/// positive integer is `None` too, after a one-line warning (printed once per process), so a
/// typo falls back to the default rather than failing the run.
pub(crate) fn vl_jobs() -> Option<usize> {
    static JOBS: std::sync::OnceLock<Option<usize>> = std::sync::OnceLock::new();
    *JOBS.get_or_init(|| {
        let raw = std::env::var("VL_JOBS").ok()?;
        let parsed = parse_vl_jobs(&raw);
        if parsed.is_none() {
            eprintln!("vl: ignoring VL_JOBS={raw:?}: want a positive integer");
        }
        parsed
    })
}

/// A `$VL_JOBS` value as a worker count: a positive integer, surrounding blanks allowed.
fn parse_vl_jobs(raw: &str) -> Option<usize> {
    raw.trim().parse::<usize>().ok().filter(|n| *n > 0)
}

/// What one pooled compile is assumed to hold at its peak, for the memory cap below.
/// Each worker is a whole compiler instance with its own heap. The allowance is about
/// twice what the largest consumer graph measured (docs/internals/vl-test-design.md,
/// "The compile pool"), so a smaller graph only leaves the cap conservative.
const TEST_COMPILE_BUDGET: u64 = 1 << 30;

/// The pool's worker cap when no memory reading is available (off Linux, or neither
/// file readable): a guess has to be one a small machine survives.
const TEST_COMPILE_UNMEASURED_CAP: usize = 4;

/// How many compiler instances `vl test`'s compile pool runs at once: the run's worker
/// count, no more than there are files, and no more than half of `memory_headroom()`
/// holds at `TEST_COMPILE_BUDGET` each — or `TEST_COMPILE_UNMEASURED_CAP` when there is
/// no reading. Never below 1.
pub(crate) fn test_compile_workers(requested: i32, files: usize) -> usize {
    let workers = test_worker_count(requested).min(files);
    let cap = match memory_headroom() {
        Some(bytes) => (bytes / 2 / TEST_COMPILE_BUDGET) as usize,
        None => TEST_COMPILE_UNMEASURED_CAP,
    };
    workers.min(cap).max(1)
}

/// What one `vl check` root worker is assumed to hold. A worker's instance is reused
/// across roots and a wasm heap never shrinks, so it keeps the largest root's peak:
/// checking `compiler/entry.vl` alone peaks at 1.1 GB.
const CHECK_ROOT_BUDGET: u64 = 2 << 30;

/// The check pool's worker ceiling unless `$VL_JOBS` names a count. Headroom is read
/// once at start, and the gate runs several multi-root checks at once that each read the
/// same figure, so a wider default let earlyoom kill a pooled check under a loaded box.
const CHECK_POOL_MAX: usize = 2;

/// How many instances a multi-root `vl check` runs at once: `test_compile_workers`'s
/// rule at `CHECK_ROOT_BUDGET` a worker, and at most `CHECK_POOL_MAX` unless
/// `$VL_JOBS` is set. Never below 1.
pub(crate) fn check_root_workers(roots: usize) -> usize {
    let workers = test_worker_count(0).min(roots);
    let cap = match memory_headroom() {
        Some(bytes) => (bytes / 2 / CHECK_ROOT_BUDGET) as usize,
        None => TEST_COMPILE_UNMEASURED_CAP,
    };
    let ceiling = if vl_jobs().is_some() { usize::MAX } else { CHECK_POOL_MAX };
    workers.min(cap).min(ceiling).max(1)
}

/// The memory this process may still take, in bytes: the smaller of the system's
/// `MemAvailable` and its cgroup v2 headroom (`memory.max` minus `memory.current`, when
/// `memory.max` is not `max`), so a container's limit counts as much as the machine's.
/// `None` when neither can be read. `$VL_TEST_HEADROOM_GIB` replaces the reading, so a
/// test that asserts on a pool's size grades the scheduler rather than the box's load.
fn memory_headroom() -> Option<u64> {
    let pinned = std::env::var("VL_TEST_HEADROOM_GIB").ok();
    if let Some(gib) = pinned.and_then(|v| v.parse::<u64>().ok()) {
        return Some(gib << 30);
    }
    let available = (|| {
        let info = std::fs::read_to_string("/proc/meminfo").ok()?;
        let line = info.lines().find(|l| l.starts_with("MemAvailable:"))?;
        let kib: u64 = line.split_whitespace().nth(1)?.parse().ok()?;
        Some(kib * 1024)
    })();
    let cgroup = (|| {
        let max = std::fs::read_to_string("/sys/fs/cgroup/memory.max").ok()?;
        let max: u64 = max.trim().parse().ok()?; // "max" means no limit
        let current = std::fs::read_to_string("/sys/fs/cgroup/memory.current").ok()?;
        let current: u64 = current.trim().parse().ok()?;
        Some(max.saturating_sub(current))
    })();
    match (available, cgroup) {
        (Some(a), Some(c)) => Some(a.min(c)),
        (a, c) => a.or(c),
    }
}

/// Whether this pump may stage `vl test`'s compile pool or `vl check`'s root pool. Not under
/// `$VL_FUEL` or a guest profile: both instruments read ONE store, and a pool's cost depends
/// on which roots its schedule gives each worker, so it would read differently on each run.
pub(crate) fn compile_pool_allowed() -> bool {
    !guest_fuel_on() && guest_profile_path().is_none()
}

/// `wiStat`'s reasons in its order, then the import-free checks `wiModStat` adds.
const CHECK_STAT_NAMES: [&str; 11] = [
    "served", "unseen", "dirty", "entry", "demand", "fresh", "writer", "ambient", "asks",
    "graph", "single",
];

/// Per `CHECK_STAT_NAMES` row, the roots and module checks every instance of this run
/// counted: each retired pool worker's, then the parent's (`$VL_CHECK_STATS=1`).
static CHECK_STATS: Mutex<[(i64, i64); 11]> = Mutex::new([(0, 0); 11]);

/// Whether `$VL_CHECK_STATS` (`1`, or `trace`) asked `vl check` for its per-reason serving counts.
fn check_stats_on() -> bool {
    matches!(std::env::var("VL_CHECK_STATS").ok().as_deref(), Some("1" | "trace"))
}

/// Whether `$VL_CHECK_STATS=trace` also asked for one `[check] decline` row per declined root.
fn check_trace_on() -> bool {
    std::env::var("VL_CHECK_STATS").ok().as_deref() == Some("trace")
}

/// Print one instance's declined-root rows (`wiTraceCount`): reason, key, module count, and
/// the module and imported name its guard named. A seed without the trace prints none.
fn print_check_trace(store: &mut Store<()>, inst: &Instance) {
    let (Ok(count), Ok(len), Ok(at)) = (
        inst.get_typed_func::<(), i32>(&mut *store, "wiTraceCount"),
        inst.get_typed_func::<i32, i32>(&mut *store, "wiTraceLen"),
        inst.get_typed_func::<(i32, i32), i32>(&mut *store, "wiTraceAt"),
    ) else {
        return;
    };
    let n = count.call(&mut *store, ()).unwrap_or(0);
    let mut rows = String::new();
    for i in 0..n {
        let l = len.call(&mut *store, i).unwrap_or(0);
        let bytes: Vec<u8> = (0..l).map(|j| at.call(&mut *store, (i, j)).unwrap_or(0) as u8).collect();
        let row = String::from_utf8_lossy(&bytes);
        let mut f = row.splitn(2, ' ');
        let why: usize = f.next().and_then(|w| w.parse().ok()).unwrap_or(usize::MAX);
        let name = CHECK_STAT_NAMES.get(why).copied().unwrap_or("?");
        rows.push_str(&format!("[check] decline {name} {}\n", f.next().unwrap_or("")));
    }
    eprint!("{rows}");
}

/// Add one instance's serving counts to the run's totals. A seed without `wiModStat` adds
/// no counts.
fn harvest_check_instance(store: &mut Store<()>, inst: &Instance) {
    if !check_stats_on() {
        return;
    }
    if check_trace_on() {
        print_check_trace(store, inst);
    }
    let (Ok(stat), Ok(mods)) = (
        inst.get_typed_func::<i32, i32>(&mut *store, "wiStat"),
        inst.get_typed_func::<i32, i32>(&mut *store, "wiModStat"),
    ) else {
        return;
    };
    let mut totals = CHECK_STATS.lock().unwrap();
    for (r, row) in totals.iter_mut().enumerate() {
        let m = mods.call(&mut *store, r as i32).unwrap_or(0).max(0);
        // An import-free check is one root and one module.
        let roots = if r < 10 { stat.call(&mut *store, r as i32).unwrap_or(0) } else { m };
        row.0 += i64::from(roots.max(0));
        row.1 += i64::from(m);
    }
}

/// `vl check`'s run totals on stderr: under `$VL_FUEL=1`, `[fuel] guest: <n>` of the one
/// instance that checked every root, read before the serving counts are asked for; under
/// `$VL_CHECK_STATS=1`, one `[check]` line per reason with its roots and module checks,
/// then the module-check total.
pub(crate) fn report_check_run(store: &mut Store<()>, inst: &Instance) {
    weigh_guest_fuel_tail(store);
    if guest_fuel_on() {
        if let Ok(left) = store.get_fuel() {
            eprintln!("[fuel] guest: {}", u64::MAX - left);
        }
    }
    harvest_check_instance(store, inst);
    if check_stats_on() {
        let totals = CHECK_STATS.lock().unwrap();
        let mut checked = 0;
        for (name, (roots, mods)) in CHECK_STAT_NAMES.iter().zip(totals.iter()) {
            if *name != "served" {
                checked += mods;
            }
            eprintln!("[check] {name}: roots={roots} modules={mods}");
        }
        eprintln!("[check] module checks: {checked}");
    }
}

/// One pool worker: a fresh compiler instance on `module`, driven through the same
/// command loop in compile-one mode (`cliTestPoolStage(2)`) over the single file
/// `path`. `Ok(Ok(bytes))` is the emitted test module; `Ok(Err(text))` is the file's
/// report entry when it did not compile; `Err` is the compiler itself failing.
///
/// Each worker is a fresh instance, so it is one compile-cache action: keyed on the seed and
/// what `compile_test_file_cold` stages, and only a module that compiled is stored. The
/// worker's `CMD_LIST_DIR` reply is a constant, so its transcript is its module reads.
pub(crate) fn compile_test_file_pooled(
    engine: &Engine,
    module: &Module,
    source: &CompilerSource,
    path: &str,
    color_arg: &str,
) -> Result<std::result::Result<Vec<u8>, String>> {
    let action = compile_cache::Action::new("test-pool", || {
        let (root, cwd) = staged_root_and_cwd();
        Some(vec![
            compiler_hash(source)?.to_vec(),
            ["test", path, color_arg].join("\0").into_bytes(),
            root.into_bytes(),
            cwd.into_bytes(),
            b"cliTestPoolStage=2".to_vec(),
        ])
    });
    compile_cache::serve(
        action.as_ref(),
        &read_module_key,
        || compile_test_file_cold(engine, module, source, path, color_arg),
        |r| match r.as_ref().ok()? {
            Ok(bytes) => Some([&[0u8][..], bytes].concat()),
            Err(text) => Some([&[1u8][..], text.as_bytes()].concat()),
        },
        |b| match (b.first(), String::from_utf8(b.get(1..).unwrap_or_default().to_vec())) {
            (Some(0), _) => Ok(Ok(b[1..].to_vec())),
            (Some(1), Ok(text)) => Ok(Err(text)),
            _ => malformed_cached_result(),
        },
    )
}

fn compile_test_file_cold(
    engine: &Engine,
    module: &Module,
    source: &CompilerSource,
    path: &str,
    color_arg: &str,
) -> Result<std::result::Result<Vec<u8>, String>> {
    let (mut store, inst) = instantiate_compiler(engine, module, source)?;
    let arg_reset = inst.get_typed_func::<(), i32>(&mut store, "cliArgReset")?;
    let arg_push = inst.get_typed_func::<i32, i32>(&mut store, "cliArgPush")?;
    let arg_commit = inst.get_typed_func::<(), i32>(&mut store, "cliArgCommit")?;
    arg_reset.call(&mut store, ())?;
    // `color_arg` is the brain's worker flags, one per line, the colour last.
    for a in ["test", path].into_iter().chain(color_arg.split('\n')) {
        for ch in a.chars() {
            arg_push.call(&mut store, ch as i32)?;
        }
        arg_commit.call(&mut store, ())?;
    }
    stage_vl_root_and_cwd(&mut store, &inst)?;
    inst.get_typed_func::<i32, i32>(&mut store, "cliTestPoolStage")?
        .call(&mut store, 2)?;
    let next = inst.get_typed_func::<(), i32>(&mut store, "cliNext")?;
    let cmd_path = StrOut::probe(&mut store, &inst, "cliCmdPath")?;
    let cmd_data = StrOut::probe(&mut store, &inst, "cliCmdData")?;
    let result_in = StrIn::probe(&mut store, &inst, "cliResult")?;
    let file_commit = inst.get_typed_func::<i32, i32>(&mut store, "cliFileCommit")?;
    let root_in = RootIn::probe(&mut store, &inst);
    let dir_commit = inst.get_typed_func::<i32, i32>(&mut store, "cliDirCommit")?;
    let exit_code = inst.get_typed_func::<(), i32>(&mut store, "cliExitCode")?;
    let mut bytes: Option<Vec<u8>> = None;
    let mut printed = String::new();
    loop {
        match from_compiler(next.call(&mut store, ()))? {
            CMD_DONE => break,
            CMD_LIST_DIR => {
                // The target is one file the brain already found, so it never lists.
                dir_commit.call(&mut store, 0)?;
            }
            CMD_READ_FILE => {
                let path = cmd_path.read(&mut store)?;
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
            CMD_PRINT_OUT | CMD_PRINT_ERR => {
                printed.push_str(&cmd_data.read(&mut store)?);
                printed.push('\n');
            }
            CMD_TEST_STASH => {
                bytes = Some(BytesOut::probe(&mut store, &inst, "rbyte")?.read(&mut store)?);
            }
            other => bail!("vl: unknown CLI command {other} from a test compile worker"),
        }
    }
    let code = exit_code.call(&mut store, ())?;
    Ok(match (code, bytes) {
        (0, Some(b)) => Ok(b),
        (1, _) => Err(cmd_data.read(&mut store)?),
        (code, _) => Err(if printed.trim().is_empty() {
            format!("the compile worker for `{path}` stopped with exit {code}")
        } else {
            printed.trim_end().to_string()
        }),
    })
}

/// `$VL_CHECK_KEEP_MODULES=<dir>`: under `vl check --codegen`, keep every module the engine
/// accepts as `<dir>/<file name>.wasm`, compiled with the names `vl run` compiles with, so a
/// caller that has just checked a file runs those bytes instead of compiling it again (the
/// distilled corpus grader). Files are keyed by name alone, so a run's file names must differ;
/// under `$VL_CHECK_KEEP_MODULES_KEY=path` a file is keyed by its path as given, `/` as `__`
/// (the corpus oracle, whose cases share names). A seed whose CMD_VALIDATE does not name its
/// file keeps nothing, and says so.
pub(crate) fn keep_modules_dir(
    store: &mut Store<()>,
    inst: &Instance,
) -> Result<Option<std::path::PathBuf>> {
    let Some(dir) = std::env::var_os("VL_CHECK_KEEP_MODULES") else {
        return Ok(None);
    };
    if inst.get_typed_func::<(), i32>(&mut *store, "cliValidateNamesFile").is_err() {
        eprintln!(
            "note: $VL_CHECK_KEEP_MODULES ignored: this seed does not name the file it validates"
        );
        return Ok(None);
    }
    if let Ok(set_names) = inst.get_typed_func::<i32, i32>(&mut *store, "setEmitNames") {
        set_names.call(&mut *store, 1)?;
    }
    let dir = std::path::PathBuf::from(dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| Error::from(e).context(format!("creating {}", dir.display())))?;
    Ok(Some(dir))
}

/// Write the validated module of source `path` under `dir` (see `keep_modules_dir`).
pub(crate) fn keep_module(dir: &std::path::Path, path: &str, bytes: &[u8]) -> Result<()> {
    let name = match std::env::var("VL_CHECK_KEEP_MODULES_KEY").ok().as_deref() {
        Some("path") => path.replace(['/', '\\'], "__"),
        Some("name") | None => std::path::Path::new(path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string()),
        Some(other) => bail!("$VL_CHECK_KEEP_MODULES_KEY={other}: want `name` or `path`"),
    };
    let out = dir.join(format!("{name}.wasm"));
    std::fs::write(&out, bytes)
        .map_err(|e| Error::from(e).context(format!("writing {}", out.display())))
}

/// One `vl check` root-pool worker: a compiler instance on `module`, given the run's own
/// argv and the parent's walk (`cliCheckPresetRoot`), driven in check-one mode
/// (`cliCheckPoolStage(2, pick)`) to check the roots it is handed one at a time. Anything
/// but a file read (a directory listing, a print) defers the root to the parent.
/// Starting an instance costs far more than a small root, so one instance checks root
/// after root (`cliCheckNextRoot`), exactly as the in-process loop would, a deferred root
/// included; only a fault or an unexpected command retires it.
struct CheckWorker {
    store: Store<()>,
    next: TypedFunc<(), i32>,
    next_root: TypedFunc<i32, i32>,
    cmd_path: StrOut,
    cmd_data: StrOut,
    result_in: StrIn,
    file_commit: TypedFunc<i32, i32>,
    root_in: Option<RootIn>,
    exit_code: TypedFunc<(), i32>,
    inst: Instance,
}

impl CheckWorker {
    fn start(
        engine: &Engine,
        module: &Module,
        source: &CompilerSource,
        argv: &[String],
        roots: &[(String, i32)],
        pick: usize,
    ) -> Result<Self> {
        let (mut store, inst) = instantiate_compiler(engine, module, source)?;
        let arg_reset = inst.get_typed_func::<(), i32>(&mut store, "cliArgReset")?;
        let arg_push = inst.get_typed_func::<i32, i32>(&mut store, "cliArgPush")?;
        let arg_commit = inst.get_typed_func::<(), i32>(&mut store, "cliArgCommit")?;
        arg_reset.call(&mut store, ())?;
        for a in argv {
            for ch in a.chars() {
                arg_push.call(&mut store, ch as i32)?;
            }
            arg_commit.call(&mut store, ())?;
        }
        stage_vl_root_and_cwd(&mut store, &inst)?;
        inst.get_typed_func::<(i32, i32), i32>(&mut store, "cliCheckPoolStage")?
            .call(&mut store, (2, pick as i32))?;
        // The parent's walk, root by root, so this instance never lists a directory.
        let result_in = StrIn::probe(&mut store, &inst, "cliResult")?;
        let preset = inst.get_typed_func::<i32, i32>(&mut store, "cliCheckPresetRoot")?;
        for (path, from_dir) in roots {
            result_in.send(&mut store, path)?;
            preset.call(&mut store, *from_dir)?;
        }
        Ok(CheckWorker {
            next: inst.get_typed_func::<(), i32>(&mut store, "cliNext")?,
            next_root: inst.get_typed_func::<i32, i32>(&mut store, "cliCheckNextRoot")?,
            cmd_path: StrOut::probe(&mut store, &inst, "cliCmdPath")?,
            cmd_data: StrOut::probe(&mut store, &inst, "cliCmdData")?,
            result_in,
            file_commit: inst.get_typed_func::<i32, i32>(&mut store, "cliFileCommit")?,
            root_in: RootIn::probe(&mut store, &inst),
            exit_code: inst.get_typed_func::<(), i32>(&mut store, "cliExitCode")?,
            inst,
            store,
        })
    }

    /// Run to the end of the current root. `Some(payload)` is that root's whole
    /// contribution to the report; `None` asks the parent to check it itself. The flag is
    /// whether this instance may take another root: true after a clean deferral (any
    /// non-zero code), false after any command the pool does not service.
    fn run_root(&mut self) -> Result<(Option<String>, bool)> {
        let store = &mut self.store;
        loop {
            match self.next.call(&mut *store, ())? {
                CMD_CHECK_ROOT_DONE => break,
                CMD_READ_FILE => {
                    let path = self.cmd_path.read(&mut *store)?;
                    RootIn::note(&self.root_in, &mut *store, &path)?;
                    match read_module_key(&path) {
                        Some(s) => {
                            self.result_in.send(&mut *store, &s)?;
                            self.file_commit.call(&mut *store, 1)?;
                        }
                        None => {
                            self.file_commit.call(&mut *store, 0)?;
                        }
                    }
                }
                _ => return Ok((None, false)),
            }
        }
        match self.exit_code.call(&mut *store, ())? {
            0 => Ok((Some(self.cmd_data.read(&mut *store)?), true)),
            _ => Ok((None, true)),
        }
    }
}

/// The queued slots as a forest in preorder, where slot `i`'s parent is `parents[i]` (the
/// earlier slot whose check can serve it, `cliCheckParentOf`): the slots in that order, the
/// end of each position's subtree, and the `(start, end)` range of each tree. A parent that
/// is not an earlier slot makes `i` a tree of its own. Trees keep the order of their roots.
fn check_pool_forest(parents: &[Option<usize>]) -> (Vec<usize>, Vec<usize>, Vec<(usize, usize)>) {
    let n = parents.len();
    let mut kids: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut tops: Vec<usize> = Vec::new();
    for (i, p) in parents.iter().enumerate() {
        match p {
            Some(p) if *p < i => kids[*p].push(i),
            _ => tops.push(i),
        }
    }
    let mut order: Vec<usize> = Vec::with_capacity(n);
    let mut end: Vec<usize> = vec![0; n];
    let mut trees: Vec<(usize, usize)> = Vec::with_capacity(tops.len());
    for &top in &tops {
        let start = order.len();
        // (slot, its position, whether its subtree is done)
        let mut stack: Vec<(usize, usize, bool)> = vec![(top, 0, false)];
        while let Some((s, at, done)) = stack.pop() {
            if done {
                end[at] = order.len();
                continue;
            }
            let at = order.len();
            order.push(s);
            stack.push((s, at, true));
            for &k in kids[s].iter().rev() {
                stack.push((k, 0, false));
            }
        }
        trees.push((start, order.len()));
    }
    (order, end, trees)
}

/// The parent of each of the `n` queued slots, from the brain's `cliCheckParentOf`; none when
/// the compiler has no such export.
pub(crate) fn check_pool_parents(store: &mut Store<()>, inst: &Instance, n: usize) -> Vec<Option<usize>> {
    let Ok(parent_of) = inst.get_typed_func::<i32, i32>(&mut *store, "cliCheckParentOf") else {
        return vec![None; n];
    };
    (0..n)
        .map(|i| match parent_of.call(&mut *store, i as i32) {
            Ok(p) if p >= 0 => Some(p as usize),
            _ => None,
        })
        .collect()
}

/// The pool's queue: the forest of `check_pool_forest` as ranges of `order`, each owned by
/// at most one thread, and the next tree no thread has taken.
struct CheckSched {
    order: Vec<usize>,
    end: Vec<usize>,
    units: Vec<(usize, usize)>,
    trees: usize,
    cursor: usize,
}

impl CheckSched {
    /// The next slot for the thread owning unit `own`, and whether it tops a stolen range:
    /// that unit's front, else the next untaken tree's, else the outermost subtree at the end
    /// of the longest unit left. Only that stolen top is checked without the parent that could
    /// serve it, since the rest of its subtree moves with it.
    fn next(&mut self, own: &mut usize) -> Option<(usize, bool)> {
        if let Some((a, b)) = self.units.get_mut(*own) {
            if *a < *b {
                *a += 1;
                return Some((self.order[*a - 1], false));
            }
        }
        while self.cursor < self.trees {
            let u = self.cursor;
            self.cursor += 1;
            let (a, b) = &mut self.units[u];
            if *a < *b {
                *own = u;
                *a += 1;
                return Some((self.order[*a - 1], false));
            }
        }
        let (u, _) = self
            .units
            .iter()
            .enumerate()
            .filter(|(_, (a, b))| a < b)
            .max_by_key(|(u, (a, b))| (b - a, std::cmp::Reverse(*u)))?;
        let (a, b) = self.units[u];
        // A position whose subtree reaches `b` has every ancestor already taken.
        let p = (a..b).find(|&p| self.end[p] >= b).unwrap_or(b - 1);
        self.units[u].1 = p;
        self.units.push((p + 1, b));
        *own = self.units.len() - 1;
        Some((self.order[p], true))
    }
}

/// Check the `n` queued roots on `workers` threads, keeping one `CheckWorker` per thread for
/// as many roots as it can. A thread takes a tree of `check_pool_forest` and checks it in
/// preorder, so a root follows the importer check that can serve it on the same instance; a
/// thread with no tree left steals from `CheckSched::next`. A root whose worker deferred or
/// failed comes back `None`, so the parent checks it and a compiler fault surfaces exactly as
/// it would have; only after a failure does the thread start a fresh instance for its next root.
pub(crate) fn check_roots_pooled(
    engine: &Engine,
    module: &Module,
    source: &CompilerSource,
    argv: &[String],
    roots: &[(String, i32)],
    parents: &[Option<usize>],
    workers: usize,
) -> Vec<Option<String>> {
    let n = roots.len();
    let (order, end, trees) = check_pool_forest(parents);
    if test_trace_on() {
        let sizes: Vec<String> = trees.iter().map(|(a, b)| (b - a).to_string()).collect();
        let k = trees.len();
        eprintln!("vl-test-trace check trees={k} sizes={}", sizes.join(","));
    }
    let k = trees.len();
    let sched = Mutex::new(CheckSched { order, end, units: trees, trees: k, cursor: 0 });
    let slots: Vec<Mutex<Option<String>>> = (0..n).map(|_| Mutex::new(None)).collect();
    let work = || {
        let mut worker: Option<CheckWorker> = None;
        let mut own = usize::MAX;
        loop {
            let Some((i, stolen)) = sched.lock().unwrap().next(&mut own) else {
                break;
            };
            let t0 = std::time::Instant::now();
            let outcome = (|| -> Result<(Option<String>, bool)> {
                match worker.as_mut() {
                    Some(w) => {
                        w.next_root.call(&mut w.store, i as i32)?;
                    }
                    None => {
                        worker = Some(CheckWorker::start(engine, module, source, argv, roots, i)?)
                    }
                }
                match worker.as_mut() {
                    Some(w) => w.run_root(),
                    None => Ok((None, false)),
                }
            })();
            let (payload, keep) = outcome.unwrap_or((None, false));
            if !keep {
                if let Some(mut w) = worker.take() {
                    harvest_check_instance(&mut w.store, &w.inst);
                }
            }
            if test_trace_on() {
                let how = if payload.is_some() { "pooled" } else { "deferred" };
                let took = if stolen { " stolen" } else { "" };
                let ms = t0.elapsed().as_millis();
                eprintln!("vl-test-trace check root={i} ms={ms} {how}{took}");
            }
            *slots[i].lock().unwrap() = payload;
        }
        if let Some(mut w) = worker.take() {
            harvest_check_instance(&mut w.store, &w.inst);
        }
    };
    std::thread::scope(|scope| {
        for _ in 0..workers.max(1).min(n) {
            let builder = std::thread::Builder::new().stack_size(MAIN_THREAD_STACK);
            if builder.spawn_scoped(scope, &work).is_err() {
                break;
            }
        }
    });
    slots.into_iter().map(|s| s.into_inner().unwrap()).collect()
}

/// Whether `$VL_TEST_TRACE=1` asked for the per-file scheduling trace below.
pub(crate) fn test_trace_on() -> bool {
    std::env::var("VL_TEST_TRACE")
        .map(|v| v == "1")
        .unwrap_or(false)
}

/// Emit one per-file scheduling stamp (`$VL_TEST_TRACE=1` only), microseconds
/// from a phase-local epoch. `eprintln!` takes the stderr lock, so lines from
/// concurrent workers never interleave.
///
/// WHY STAMPS AND NOT A STOPWATCH. The claim `vl test` makes is about
/// SCHEDULING — files run concurrently — and wall clock cannot witness it. A
/// ratio like "`--jobs N` finishes faster than `--jobs 1`" measures scheduling
/// TIMES the free CPU the box happens to have, so a serial-fallback REGRESSION
/// and a merely BUSY runner are indistinguishable: both read ~1.0. Two further
/// shapes defeat it outright — the leg measured first absorbs the one-time
/// wasmtime compile of the seed (a cold-start bias no idle box escapes), and on
/// a single core N threads timeslicing are strictly SLOWER than one, so no
/// correct scheduler can pass.
///
/// These stamps witness the schedule itself: the intervals OVERLAP under
/// `--jobs N>1` and are DISJOINT under `--jobs 1`, on any core count, under any
/// load. Contention makes each file take LONGER, which makes the overlap wider
/// — the measurement gets more robust as the box gets busier, not less.
pub(crate) fn test_trace_stamp(phase: &str, file: usize, start_us: u128, end_us: u128) {
    eprintln!("vl-test-trace {phase} file={file} start_us={start_us} end_us={end_us}");
}
