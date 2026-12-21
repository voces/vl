//! The wasmtime engines and collectors the host runs the seed and programs on, their GC
//! statistics, and the guest profilers (`$VL_PROFILE_GUEST`, `$VL_FUEL`).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use wasmtime::*;
use crate::{CommandLine, COMPILE_UNDER_NULL, ON_SEED_STACK_THREAD, SEED_WASM_STACK};
use crate::seed::PRECOMPILE_TARGET;

/// The engine for a USER PROGRAM's store, its GC heap starting at `initial` bytes.
///
/// wasmtime's copying collector grows its heap once a collection leaves it half full, so
/// `initial` only spares the small early heaps their collections. The price: committed
/// memory tracks TOTAL allocation up to `initial`, per store.
/// docs/internals/perf/gc-heap-policy-2026-09.md.
pub(crate) fn gc_engine(collector: Collector, initial: u64) -> Result<Engine> {
    Engine::new(&gc_engine_config(collector, initial)?)
}

/// `gc_engine`'s configuration, for a caller that adds to it (`--case-timeout`'s epoch).
pub(crate) fn gc_engine_config(collector: Collector, initial: u64) -> Result<Config> {
    let mut cfg = gc_config(collector);
    cfg.gc_heap_initial_size(initial);
    // `$VL_FUEL=1` meters the program too (`[fuel] program`); the engine's cache tag keys a fuel
    // module apart from a plain one.
    if guest_fuel_on() {
        cfg.consume_fuel(true);
    }
    // A program module cached under a pinned level loads on any runner that has it, as the
    // seed's sidecar does; without it the cache key names this CPU and a CI cache misses.
    pin_seed_isa(&mut cfg)?;
    // A `--shared-memory` module's memory. wasmtime reads this flag only when it creates a
    // shared memory — no codegen, no engine hash — so a module without one pays nothing.
    cfg.wasm_threads(true);
    cfg.shared_memory(true);
    Ok(cfg)
}

/// `vl run`: one store per process. Past 16 MiB a larger first heap saves no CPU, since
/// wasmtime grows the heap with the live set, and costs its size in committed memory.
/// docs/internals/perf/gc-heap-policy-2026-09.md.
pub(crate) const RUN_GC_HEAP_INITIAL: u64 = 16 << 20;

/// `vl run --batch`: a fresh store per case, so every case that allocates past the heap
/// faults in a heap of its own; at 256 MiB that cost a batch 45% of its wall time.
pub(crate) const BATCH_GC_HEAP_INITIAL: u64 = 64 << 20;

/// `vl test`: one store per worker and one worker per core, so the per-store price is
/// multiplied; 8 MiB keeps most of the CPU win at a fraction of the memory.
pub(crate) const TEST_GC_HEAP_INITIAL: u64 = 8 << 20;

/// The user-program store's first GC heap size: `$VL_GC_HEAP` when set (bytes, or a
/// number with a `K`, `M` or `G` binary suffix, e.g. `64M`), else `default`. An
/// unparsable value is a hard error, as `$VL_GC`'s is, so a typo cannot quietly run
/// at the default.
pub(crate) fn gc_heap_initial(default: u64) -> Result<u64> {
    let Some(raw) = std::env::var_os("VL_GC_HEAP") else {
        return Ok(default);
    };
    match raw.to_str() {
        Some("") => Ok(default),
        Some(v) => parse_byte_size(v).ok_or_else(|| {
            Error::msg(format!(
                "unknown $VL_GC_HEAP `{v}` (bytes, or a number with a K, M or G suffix, at most 4G)"
            ))
        }),
        None => {
            bail!("$VL_GC_HEAP is not valid UTF-8 (bytes, or a number with a K, M or G suffix)")
        }
    }
}

/// `1234`, `64K`, `256M`, `1G` (binary multiples, either case); `None` for anything
/// else, and for a size past the GC heap's 4 GiB index space.
fn parse_byte_size(v: &str) -> Option<u64> {
    let (digits, shift) = match v.as_bytes().last()?.to_ascii_uppercase() {
        b'K' => (&v[..v.len() - 1], 10),
        b'M' => (&v[..v.len() - 1], 20),
        b'G' => (&v[..v.len() - 1], 30),
        _ => (v, 0),
    };
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let bytes = digits.parse::<u64>().ok()?.checked_mul(1u64 << shift)?;
    (bytes <= 1 << 32).then_some(bytes)
}

/// Copying-collector cycles in the current process, from wasmtime's trace log ("Begin copying
/// collection", once per cycle): this version exposes no public counter. Printed under
/// `$VL_GC_STATS=1` for the C1 regression guard (`tests/vl_gc_heap_shape_test.ts`).
static GC_COLLECTIONS: AtomicU64 = AtomicU64::new(0);

/// The largest heap occupancy any collection left behind ("After collection, GC heap's
/// allocated bytes = 0x…"): the peak live set as seen at a collection.
static GC_MAX_LIVE: AtomicU64 = AtomicU64::new(0);

/// What this thread's collections last reported: how many there were and the live bytes the
/// latest left. Per thread because a store collects on the thread that runs it.
#[derive(Clone, Copy, Default)]
struct GcSeen {
    collections: u64,
    live: u64,
}

thread_local! {
    static GC_SEEN: std::cell::Cell<GcSeen> = const {
        std::cell::Cell::new(GcSeen { collections: 0, live: 0 })
    };
}

struct GcStatsLog;

/// The log targets carrying the three messages `GcStatsLog` reads.
const GC_LOG_TARGETS: [&str; 3] = [
    "wasmtime::runtime::vm::gc",
    "wasmtime::runtime::vm::gc::enabled::copying",
    "wasmtime::runtime::store::gc",
];

/// A `fmt::Write` keeping the first 96 bytes of a message, so reading one allocates nothing.
struct LogPrefix {
    buf: [u8; 96],
    len: usize,
}

impl std::fmt::Write for LogPrefix {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        let n = s.len().min(self.buf.len() - self.len);
        self.buf[self.len..self.len + n].copy_from_slice(&s.as_bytes()[..n]);
        self.len += n;
        Ok(())
    }
}

/// The hex number at the start of `s`, up to its first non-hex byte.
fn leading_hex(s: &str) -> Option<u64> {
    let end = s.find(|c: char| !c.is_ascii_hexdigit()).unwrap_or(s.len());
    u64::from_str_radix(&s[..end], 16).ok()
}

impl log::Log for GcStatsLog {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() == log::Level::Trace && GC_LOG_TARGETS.contains(&metadata.target())
    }
    fn log(&self, record: &log::Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let mut p = LogPrefix {
            buf: [0; 96],
            len: 0,
        };
        let _ = std::fmt::write(&mut p, *record.args());
        // A cut inside a multi-byte character loses only the tail, which no prefix reads.
        let msg = match std::str::from_utf8(&p.buf[..p.len]) {
            Ok(s) => s,
            Err(e) => std::str::from_utf8(&p.buf[..e.valid_up_to()]).unwrap_or(""),
        };
        let mut seen = GC_SEEN.get();
        if msg.starts_with("Begin copying collection") {
            GC_COLLECTIONS.fetch_add(1, Ordering::Relaxed);
        } else if let Some(n) = msg
            .strip_prefix("After collection, GC heap's allocated bytes = 0x")
            .and_then(leading_hex)
        {
            GC_MAX_LIVE.fetch_max(n, Ordering::Relaxed);
            seen.collections += 1;
            seen.live = n;
        }
        GC_SEEN.set(seen);
    }
    fn flush(&self) {}
}

static GC_STATS_LOG: GcStatsLog = GcStatsLog;

/// Installs `GC_STATS_LOG`, once per process: the seed's heap-growth policy reads it, and
/// so does `$VL_GC_STATS`. `log::set_logger` is one-shot, hence the `Once`.
fn install_gc_log() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        log::set_max_level(log::LevelFilter::Trace);
        let _ = log::set_logger(&GC_STATS_LOG);
    });
}

/// Whether `$VL_GC_STATS=1` asks for the collection count when the run finishes; installs
/// the log that counts them. Undocumented on purpose: a measurement facility, like
/// `$VL_COMPILE_GC_TRACE`, not a tuning knob.
pub(crate) fn maybe_install_gc_stats() -> bool {
    if !gc_stats_on() {
        return false;
    }
    install_gc_log();
    true
}

/// Whether `$VL_GC_STATS=1` asked for the collector's readings.
pub(crate) fn gc_stats_on() -> bool {
    std::env::var("VL_GC_STATS").ok().as_deref() == Some("1")
}

/// The live bytes a collection forced once the compile returned left (`compile_end_live`), or
/// `u64::MAX` when none ran.
static GC_END_LIVE: AtomicU64 = AtomicU64::new(u64::MAX);

/// Forces one collection of the compiler's store after its compile, and keeps what it left:
/// what the compile retains, read at a fixed point whatever the earlier collections' timing.
/// Kept out of `GC_MAX_LIVE` and `GC_COLLECTIONS`, which stay the readings of the compile's own.
pub(crate) fn compile_end_live(store: &mut Store<()>) {
    let max = GC_MAX_LIVE.load(Ordering::Relaxed);
    let cycles = GC_COLLECTIONS.load(Ordering::Relaxed);
    let before = GC_SEEN.get().collections;
    if store.gc(None).is_ok() && GC_SEEN.get().collections > before {
        GC_END_LIVE.store(GC_SEEN.get().live, Ordering::Relaxed);
    }
    GC_MAX_LIVE.store(max, Ordering::Relaxed);
    GC_COLLECTIONS.store(cycles, Ordering::Relaxed);
}

/// The compiler's collections and peak live set on stderr, for `vl build` and the CLI pump;
/// `vl build` adds the live set at compile end (`compile_end_live`).
pub(crate) fn print_compile_gc_stats() {
    let end = GC_END_LIVE.load(Ordering::Relaxed);
    let tail = if end == u64::MAX {
        String::new()
    } else {
        format!(", live at compile end: {} KiB", end >> 10)
    };
    eprintln!(
        "vl: compile gc collections: {}, peak live after a collection: {} KiB{tail}",
        GC_COLLECTIONS.load(Ordering::Relaxed),
        GC_MAX_LIVE.load(Ordering::Relaxed) >> 10
    );
}

/// Prints the collection count on stderr when `gc_stats` asked for it — after the
/// run, so the count covers everything the program allocated — then passes
/// `result` through unchanged.
pub(crate) fn finish_gc_stats(gc_stats: bool, result: Result<()>) -> Result<()> {
    if gc_stats {
        eprintln!(
            "vl: gc collections: {}",
            GC_COLLECTIONS.load(Ordering::Relaxed)
        );
    }
    result
}

/// The engine for a store that drives the COMPILER SEED (`build`'s one-shot compile,
/// the CLI pump's command loop, `run`'s and `--batch`'s compile phase). Identical to
/// `gc_engine` except that a profiled run (`$VL_PROFILE_GUEST`) and the copying collector
/// add EPOCH INTERRUPTION, the clock of the sampler and of `--case-timeout`.
///
/// Split from `gc_engine` rather than folded into it because every store on such an
/// engine MUST arm a deadline callback before it runs anything (`arm_seed_store`):
/// the default deadline is 0 and the default action is a TRAP, so an unarmed store
/// dies in the module's start function. The user-program engine stays plain unless
/// `vl run --profile` asks for one (`arm_program_store`).
pub(crate) fn seed_engine(collector: Collector) -> Result<Engine> {
    seed_engine_sized(collector, None)
}

/// `seed_engine` with an optional first GC heap size (`gc_heap_initial_size`).
fn seed_engine_sized(collector: Collector, initial: Option<u64>) -> Result<Engine> {
    let mut cfg = gc_config(collector);
    // The compiler recurses once per nesting level of the program it reads, about half a
    // KiB a level, so wasmtime's default 512 KiB stack capped a function at ~950 nested
    // blocks (D2182). `main` backs the larger cap with a native stack of its own, and
    // pages are committed only as deep as a compile goes. Without that thread the default
    // stays: a wasm cap past the native stack aborts the process instead of trapping. wasmtime
    // refuses a wasm stack larger than its async stack, though this host never runs async.
    if ON_SEED_STACK_THREAD.load(Ordering::Relaxed) {
        cfg.async_stack_size(SEED_WASM_STACK + (1 << 20));
        cfg.max_wasm_stack(SEED_WASM_STACK);
    }
    if let Some(bytes) = initial {
        cfg.gc_heap_initial_size(bytes);
    }
    // The copying seed ticks one clock (`register_seed_clock`), which `--case-timeout` reads.
    if guest_profile_path().is_some() || matches!(collector, Collector::Copying) {
        cfg.epoch_interruption(true);
    }
    if guest_fuel_on() {
        cfg.consume_fuel(true);
    }
    pin_seed_isa(&mut cfg)?;
    Engine::new(&cfg)
}

/// `$VL_ISA=<cranelift x86 preset>` (e.g. `x86-64-v3`) compiles the seed, and every program
/// module, for that feature level instead of the features inferred from this CPU. The cache
/// tag then names the level rather than the CPU model, so a `.cwasm` cached on one CI runner
/// loads on another. A CPU lacking a pinned feature refuses the artifact at load and recompiles.
pub(crate) fn pin_seed_isa(cfg: &mut Config) -> Result<()> {
    if let Some((triple, preset)) = PRECOMPILE_TARGET.get() {
        cfg.target(triple)?;
        if let Some(preset) = preset {
            // SAFETY: as below; the artifact is loaded only where the CPU has the preset.
            unsafe {
                cfg.cranelift_flag_enable(preset);
            }
        }
        return Ok(());
    }
    let isa = match std::env::var("VL_ISA") {
        Ok(isa) if !isa.is_empty() => isa,
        _ => return Ok(()),
    };
    if !cfg!(all(target_arch = "x86_64", target_os = "linux")) {
        bail!("$VL_ISA is supported only on x86_64 Linux hosts");
    }
    cfg.target("x86_64-unknown-linux-gnu")?;
    // SAFETY: wasmtime checks every enabled ISA flag against the host CPU before it runs or
    // deserializes code compiled under it, so an unsupported level fails loudly.
    unsafe {
        cfg.cranelift_flag_enable(&isa);
    }
    Ok(())
}

/// The engine for a ONE-SHOT compile (`vl build`, `vl run`) whose ENTRY FILE is
/// `source_len` bytes (named on stderr under `$VL_COMPILE_GC_TRACE=1`). `$VL_COMPILE_GC`
/// picks the collector: `auto` (the default) and `copying` are the copying collector from a
/// `COPYING_COMPILE_HEAP_INITIAL` first heap, `null` the null collector. An unknown value is
/// a hard error, as `$VL_GC`'s is.
///
/// The null collector never frees, so a compile's peak memory is everything it ever
/// allocated (2.4 GB for sunpa's `game.vl`), capped at the GC heap's 4 GiB. Copying holds
/// that build to ~0.56 GB at no wall cost (docs/internals/profiling-the-compiler.md).
pub(crate) fn compile_engine(source_len: usize) -> Result<Engine> {
    let collector = compile_collector()?;
    // `$VL_COMPILE_GC_TRACE=1` names the choice on stderr, so a test can see it.
    if std::env::var("VL_COMPILE_GC_TRACE").is_ok_and(|v| v == "1") {
        let name = if matches!(collector, Collector::Copying) {
            "copying"
        } else {
            "null"
        };
        eprintln!("vl: compile collector: {name} (entry file {source_len} bytes)");
    }
    COMPILE_UNDER_NULL.store(!matches!(collector, Collector::Copying), Ordering::Relaxed);
    match collector {
        Collector::Copying => copying_seed_engine(),
        _ => seed_engine(collector),
    }
}

/// The seed engine under the copying collector, shared by the one-shot compile and the CLI
/// pump. A serialized module loads only into an engine with the same tunables, the first
/// GC heap size among them, so giving both the same heap makes them one configuration with
/// one `.cwasm` sidecar instead of two copies of the same code.
/// One per process, so the command-line parse and the command it starts share the seed
/// `seed_module` loaded.
pub(crate) fn copying_seed_engine() -> Result<Engine> {
    static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);
    let mut slot = ENGINE.lock().unwrap();
    if let Some(engine) = slot.as_ref() {
        return Ok(engine.clone());
    }
    let initial = compile_heap_initial(COPYING_COMPILE_HEAP_INITIAL)?;
    let engine = seed_engine_sized(Collector::Copying, Some(initial))?;
    register_seed_clock(&engine);
    *slot = Some(engine.clone());
    Ok(engine)
}

/// The copying seed engines whose epoch `SEED_CLOCK_TICK` advances.
static SEED_CLOCK_ENGINES: Mutex<Vec<EngineWeak>> = Mutex::new(Vec::new());

/// How often a running seed store's epoch callback runs.
const SEED_CLOCK_TICK: std::time::Duration = std::time::Duration::from_millis(10);

/// Ticks `engine`'s epoch every `SEED_CLOCK_TICK` from one clock thread, for as long as the
/// engine lives. A profiled run is clocked by the sampler's own thread instead.
fn register_seed_clock(engine: &Engine) {
    install_gc_log();
    SEED_CLOCK_ENGINES.lock().unwrap().push(engine.weak());
    static CLOCK: std::sync::Once = std::sync::Once::new();
    if guest_profile_path().is_none() {
        CLOCK.call_once(|| {
            std::thread::spawn(|| loop {
                std::thread::sleep(SEED_CLOCK_TICK);
                SEED_CLOCK_ENGINES
                    .lock()
                    .unwrap()
                    .retain(|weak| match weak.upgrade() {
                        Some(engine) => {
                            engine.increment_epoch();
                            true
                        }
                        None => false,
                    });
            });
        });
    }
}

/// Whether `engine` is a copying seed engine `register_seed_clock` ticks.
fn seed_clock_ticks(engine: &Engine) -> bool {
    SEED_CLOCK_ENGINES
        .lock()
        .unwrap()
        .iter()
        .any(|weak| weak.upgrade().is_some_and(|e| Engine::same(&e, engine)))
}

/// The copying seed store's first GC heap, 128 MiB per semispace; the heap doubles from
/// here. Starting from 0 costs CPU: the small early heaps collect over and over. The knee
/// of a 2 MB unit's CPU/RSS curve (D2319), and `$VL_COMPILE_GC_HEAP` overrides it.
const COPYING_COMPILE_HEAP_INITIAL: u64 = 256 << 20;

/// The copying compile's first heap: `$VL_COMPILE_GC_HEAP` when set (the `$VL_GC_HEAP`
/// syntax), else `default`. A measurement and memory-tight-box knob; a bad value is a
/// hard error.
fn compile_heap_initial(default: u64) -> Result<u64> {
    match std::env::var("VL_COMPILE_GC_HEAP").ok().as_deref() {
        None | Some("") => Ok(default),
        Some(v) => parse_byte_size(v).ok_or_else(|| {
            Error::msg(format!(
                "unknown $VL_COMPILE_GC_HEAP `{v}` (bytes, or a number with a K, M or G suffix, at most 4G)"
            ))
        }),
    }
}

pub(crate) fn compile_collector() -> Result<Collector> {
    match std::env::var("VL_COMPILE_GC").ok().as_deref() {
        None | Some("") | Some("auto") | Some("copying") => Ok(Collector::Copying),
        Some("null") => Ok(Collector::Null),
        Some(other) => bail!("unknown $VL_COMPILE_GC `{other}` (auto | null | copying)"),
    }
}

pub(crate) fn gc_config(collector: Collector) -> Config {
    let mut cfg = Config::new();
    cfg.wasm_gc(true);
    cfg.wasm_function_references(true);
    // `$VL_COMPILE_GC=null` (never frees) gets a large reservation to grow into;
    // `compile_engine` owns the choice for a one-shot compile.
    cfg.collector(collector);
    if matches!(collector, Collector::Null) {
        cfg.gc_heap_reservation(8 << 30); // 8 GiB virtual reservation (lazily committed)
    }
    cfg
}

/// The collector for the USER PROGRAM's store (`vl run`) — `Collector::Auto`
/// (the engine's best general-purpose collector: tracing, cycle-collecting,
/// with an in-Wasm bump-allocation fast path) unless `$VL_GC` overrides it.
///
/// The knob is a RUNTIME tuning dial with no effect on program semantics: every
/// collector runs the same emitted module to the same result, they differ only
/// in throughput, pause behavior and peak footprint. It is deliberately an
/// environment variable rather than a CLI flag — the engine is built before any
/// guest code runs, and all `vl` flag parsing lives in the guest (`compiler/cli.vl`).
///
///   auto (default) — engine's choice; tracing, collects cycles
///   tracing        — force the copying collector: fastest allocation, collects
///                    cycles, stop-the-world pauses, uses half the heap
///   refcount       — deferred reference counting: shorter pauses, much lower
///                    throughput, and it CANNOT reclaim cycles (they leak for
///                    the life of the process)
///   none           — never collect; bump-allocate until the heap is exhausted,
///                    then trap. For short batch runs only.
///
/// An unrecognized value is a hard error rather than a silent fallback: a typo
/// here would otherwise quietly measure the wrong thing.
pub(crate) fn run_collector() -> Result<Collector> {
    match std::env::var("VL_GC").ok().as_deref() {
        None | Some("") | Some("auto") => Ok(Collector::Auto),
        Some("tracing") => Ok(Collector::Copying),
        Some("refcount") => Ok(Collector::DeferredReferenceCounting),
        Some("none") => Ok(Collector::Null),
        Some(other) => bail!("unknown $VL_GC `{other}` (auto | tracing | refcount | none)"),
    }
}

// ── the sampling guest profiler (`$VL_PROFILE_GUEST`) ────────────────────────
//
// `$VL_PROFILE_GUEST=<out.json>` writes a Firefox-profiler JSON naming where the
// COMPILER SEED spends its time. Three pieces: `seed_engine` turns on EPOCH
// INTERRUPTION, a timer thread bumps the epoch every `GUEST_SAMPLE_INTERVAL`, and
// each seed-driving store's deadline callback takes one `GuestProfiler` stack
// sample per bump. Build the seed with `--names` for legible frames.
//
// SAMPLES ARE PER STORE, NOT PER CALL, which is why one profile covers the CLI
// pump's whole command loop (`check`, `fmt`, `test`, `--json`) as well as `build`'s
// single `compileSrc`: the callback fires whenever GUEST code is on the stack,
// however many times the host crossed into it. Tying this to the one-shot compile
// entry was a duplicated engine + module + store, not a property of the sampler.
//
// `$VL_PROFILE_GUEST` profiles the compiler, not the module it emitted: that runs on a
// second engine, and a `GuestProfiler` may only carry modules from one. `vl run --profile`
// samples the program on that engine with the same sampler (`start_sampler`).

/// One stack sample per millisecond of guest execution, and the `delta` each sample
/// is credited with. The two must agree or the profile's times are a scaled lie.
const GUEST_SAMPLE_INTERVAL: std::time::Duration = std::time::Duration::from_millis(1);

/// The output path `$VL_PROFILE_GUEST` names, or `None` when this run is not
/// profiled. An EMPTY value reads as "off" rather than as a file called "".
pub(crate) fn guest_profile_path() -> Option<String> {
    std::env::var("VL_PROFILE_GUEST")
        .ok()
        .filter(|s| !s.is_empty())
}

/// The live sampler: the profiler it appends to, the timer thread driving it, and
/// where the JSON goes. One per process, in `GUEST_PROFILE`.
struct GuestProfile {
    profiler: Arc<Mutex<Option<GuestProfiler>>>,
    stop: Arc<AtomicBool>,
    timer: Option<std::thread::JoinHandle<()>>,
    out_path: String,
}

/// The process's profiler, `None` on an unprofiled run. A static rather than a
/// value threaded through the entries because every subcommand has to FINISH it on
/// the way out, including the pump, which leaves by `process::exit`.
static GUEST_PROFILE: Mutex<Option<GuestProfile>> = Mutex::new(None);

/// Begin sampling `module` on `engine`, if this run is profiled. Call once, with the
/// seed's module, before the first store is armed; `engine` must have come from
/// `seed_engine` or the deadline never fires.
pub(crate) fn start_guest_profile(engine: &Engine, module: &Module) -> Result<()> {
    let Some(out_path) = guest_profile_path() else {
        return Ok(());
    };
    *GUEST_PROFILE.lock().unwrap() = Some(start_sampler(engine, "vl-compiler", module, out_path)?);
    Ok(())
}

/// A sampler over `module` on `engine`, whose epoch a timer thread bumps every
/// `GUEST_SAMPLE_INTERVAL`; stores on it sample from their deadline callbacks.
fn start_sampler(
    engine: &Engine,
    label: &str,
    module: &Module,
    out_path: String,
) -> Result<GuestProfile> {
    let profiler = Arc::new(Mutex::new(Some(GuestProfiler::new(
        engine,
        label,
        GUEST_SAMPLE_INTERVAL,
        vec![(label.to_string(), module.clone())],
    )?)));
    let stop = Arc::new(AtomicBool::new(false));
    let timer = {
        let stop = stop.clone();
        let weak = engine.weak();
        std::thread::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(GUEST_SAMPLE_INTERVAL);
                match weak.upgrade() {
                    Some(engine) => engine.increment_epoch(),
                    None => break,
                }
            }
        })
    };
    Ok(GuestProfile {
        profiler,
        stop,
        timer: Some(timer),
        out_path,
    })
}

/// Stops `g`'s timer and writes its profile, saying where on stderr.
fn write_sampler(mut g: GuestProfile) {
    g.stop.store(true, Ordering::Relaxed);
    if let Some(t) = g.timer.take() {
        let _ = t.join();
    }
    let Some(p) = g.profiler.lock().unwrap().take() else {
        return;
    };
    let out_path = &g.out_path;
    let written = std::fs::File::create(out_path)
        .map_err(|e| Error::from(e).context(format!("creating profile `{out_path}`")))
        .and_then(|f| p.finish(std::io::BufWriter::new(f)));
    match written {
        Ok(()) => eprintln!(
            "vl: profile: wrote {out_path} (open it at https://profiler.firefox.com)"
        ),
        Err(e) => eprintln!("vl: profile: not written: {e:?}"),
    }
}

/// Whether `$VL_FUEL=1` asks for the compiler's work as a COUNT: wasmtime fuel, about one
/// unit per guest instruction, the same on every run whatever else the box is doing. A
/// fuel engine compiles the seed to different code, so it caches under its own `.cwasm`
/// sidecar. `scripts/plumb-shape-cost.vl` grades it.
pub(crate) fn guest_fuel_on() -> bool {
    std::env::var("VL_FUEL").ok().as_deref() == Some("1")
}

/// Under `$VL_FUEL=1`, print `[alloc] guest: <bytes>` to stderr: how far the process's resident
/// set grew across the compile call. Under the null collector, which never frees, that is the
/// bytes the compiler allocated, to the page; `tests/vl_scaling_shape_test.ts` grades it.
pub(crate) fn report_guest_alloc(resident0: u64) {
    if guest_fuel_on() {
        eprintln!(
            "[alloc] guest: {}",
            resident_bytes().saturating_sub(resident0)
        );
    }
}

/// Give a store on a fuel engine all the fuel there is, so metering never traps. A NO-OP
/// without `$VL_FUEL`; like `arm_seed_store` it must run before the store runs anything.
pub(crate) fn arm_guest_fuel(store: &mut Store<()>) -> Result<()> {
    if guest_fuel_on() {
        store.set_fuel(u64::MAX)?;
    }
    Ok(())
}

thread_local! {
    // The fuel left at this thread's last fuel-weighed sample, which the next sample and a
    // store's tail are weighed from; `None` once the tail is weighed, so guest work after the
    // `[fuel] guest` report weighs nothing. Arming a store starts it at `u64::MAX`.
    static FUEL_WEIGHED_AT: std::cell::Cell<Option<u64>> = const { std::cell::Cell::new(None) };
}

/// Whether profile samples weigh fuel (`VL_PROFILE_GUEST_FUEL=1` under `$VL_FUEL=1`), written as
/// microseconds so a weight reads as fuel.
fn guest_profile_fuel_on() -> bool {
    std::env::var("VL_PROFILE_GUEST_FUEL").is_ok_and(|v| v == "1")
}

/// The fuel burned since this thread's last fuel-weighed sample, `now` being the fuel left, as a
/// sample's weight: zero when `now` is unreadable or the store's tail is already weighed.
fn fuel_weigh_since(now: Option<u64>) -> std::time::Duration {
    let used = FUEL_WEIGHED_AT.with(|c| match (c.get(), now) {
        (Some(at), Some(now)) => {
            c.set(Some(now));
            at.saturating_sub(now)
        }
        _ => 0,
    });
    std::time::Duration::from_micros(used)
}

/// On a fuel-weighed profile, weigh the fuel `store` burned since its last sample as one final
/// sample, so the weights sum to the `[fuel] guest` total this precedes. Call on the thread that
/// ran the store.
pub(crate) fn weigh_guest_fuel_tail(store: &Store<()>) {
    if !guest_fuel_on() || !guest_profile_fuel_on() {
        return;
    }
    let delta = fuel_weigh_since(store.get_fuel().ok());
    FUEL_WEIGHED_AT.with(|c| c.set(None));
    if let Some(g) = GUEST_PROFILE.lock().unwrap().as_ref() {
        if let Some(p) = g.profiler.lock().unwrap().as_mut() {
            p.sample(store, delta);
        }
    }
}

/// Under `$VL_FUEL=1`, print `[fuel] guest: <n>` to stderr: the fuel `store` has burned.
pub(crate) fn report_guest_fuel(store: &Store<()>) {
    weigh_guest_fuel_tail(store);
    if guest_fuel_on() {
        if let Ok(left) = store.get_fuel() {
            eprintln!("[fuel] guest: {}", u64::MAX - left);
        }
    }
}

/// The process's resident set in bytes, from `/proc/self/statm` (on Windows the working set,
/// on macOS the Mach task's resident size); 0 where that is unreadable.
#[cfg(windows)]
pub(crate) fn resident_bytes() -> u64 {
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn K32GetProcessMemoryInfo(process: isize, counters: *mut Counters, cb: u32) -> i32;
    }
    let mut c = Counters {
        cb: std::mem::size_of::<Counters>() as u32,
        ..Default::default()
    };
    // SAFETY: a pseudo-handle for this process and a buffer of the size `cb` declares.
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb) };
    if ok == 0 {
        0
    } else {
        c.working_set_size as u64
    }
}

/// macOS has no `/proc`: the resident size is Mach's `MACH_TASK_BASIC_INFO` for this task.
#[cfg(target_os = "macos")]
pub(crate) fn resident_bytes() -> u64 {
    #[repr(C, packed(4))]
    #[derive(Default)]
    struct BasicInfo {
        virtual_size: u64,
        resident_size: u64,
        resident_size_max: u64,
        user_time: [i32; 2],
        system_time: [i32; 2],
        policy: i32,
        suspend_count: i32,
    }
    const MACH_TASK_BASIC_INFO: i32 = 20;
    extern "C" {
        static mach_task_self_: u32;
        fn task_info(task: u32, flavor: i32, info: *mut BasicInfo, count: *mut u32) -> i32;
    }
    let mut info = BasicInfo::default();
    let mut count = (std::mem::size_of::<BasicInfo>() / 4) as u32;
    // SAFETY: this task's own port, and a buffer of the `count` words the flavor fills.
    let kr = unsafe { task_info(mach_task_self_, MACH_TASK_BASIC_INFO, &mut info, &mut count) };
    if kr == 0 {
        info.resident_size
    } else {
        0
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub(crate) fn resident_bytes() -> u64 {
    std::fs::read_to_string("/proc/self/statm")
        .ok()
        .and_then(|s| s.split_whitespace().nth(1)?.parse::<u64>().ok())
        .map_or(0, |pages| pages * 4096)
}

thread_local! {
    // The wall-clock instant `vl run --batch --case-timeout` stops the running case at, `None`
    // outside such a case. Read by the deadline callbacks of the case's compile and run stores.
    pub(crate) static CASE_DEADLINE: std::cell::Cell<Option<std::time::Instant>> =
        const { std::cell::Cell::new(None) };
}

/// The error a store past `CASE_DEADLINE` traps with, or `None` while the case has time left.
fn case_deadline_passed() -> Option<Error> {
    let d = CASE_DEADLINE.with(|c| c.get())?;
    (std::time::Instant::now() >= d).then(|| Error::msg("the case ran past --case-timeout"))
}

/// Arm a seed `store` so each epoch bump takes a profile sample, on a profiled run, and
/// checks `--case-timeout`'s deadline, on a copying engine. A NO-OP for a store needing neither.
///
/// Must run BEFORE the store executes anything: with epoch interruption enabled the
/// default deadline is 0 and the default action is a trap, so an unarmed store dies
/// inside the module's start function.
pub(crate) fn arm_seed_store(store: &mut Store<()>) {
    let prof = GUEST_PROFILE
        .lock()
        .unwrap()
        .as_ref()
        .map(|g| g.profiler.clone());
    let clocked = seed_clock_ticks(store.engine());
    if prof.is_none() && !clocked {
        return;
    }
    store.set_epoch_deadline(1);
    let alloc = std::env::var("VL_PROFILE_GUEST_ALLOC").is_ok_and(|v| v == "1");
    let fuel = guest_profile_fuel_on();
    if fuel {
        FUEL_WEIGHED_AT.with(|c| c.set(Some(u64::MAX)));
    }
    let mut last = resident_bytes();
    let stop_on_sigint = prof.is_some() && guest_sigint_stop_arm();
    store.epoch_deadline_callback(move |cx| {
        if let Some(e) = case_deadline_passed() {
            return Err(e);
        }
        if stop_on_sigint && GUEST_SIGINT.load(Ordering::Relaxed) {
            return Err(Error::msg("stopped by SIGINT ($VL_PROFILE_GUEST_SIGINT)"));
        }
        if let Some(p) = prof.as_ref() {
            if let Some(p) = p.lock().unwrap().as_mut() {
                let delta = if fuel {
                    fuel_weigh_since(cx.as_context().get_fuel().ok())
                } else if alloc {
                    let now = resident_bytes();
                    let grew = now.saturating_sub(last);
                    last = now;
                    std::time::Duration::from_nanos(grew)
                } else {
                    GUEST_SAMPLE_INTERVAL
                };
                p.sample(&cx, delta);
            }
        }
        Ok(UpdateDeadline::Continue(1))
    });
}

/// Set by SIGINT under `$VL_PROFILE_GUEST_SIGINT=1`; the next sample traps the guest.
static GUEST_SIGINT: AtomicBool = AtomicBool::new(false);

#[cfg(unix)]
extern "C" fn guest_sigint(_: libc::c_int) {
    GUEST_SIGINT.store(true, Ordering::Relaxed);
}

/// Under `$VL_PROFILE_GUEST_SIGINT=1`, makes SIGINT stop a profiled guest at its next sample with a
/// trap, so a hung compile ends with the guest's backtrace and its profile written; false when the
/// flag is off or the platform has no SIGINT handler.
fn guest_sigint_stop_arm() -> bool {
    if std::env::var("VL_PROFILE_GUEST_SIGINT").ok().as_deref() != Some("1") {
        return false;
    }
    #[cfg(unix)]
    {
        let handler: extern "C" fn(libc::c_int) = guest_sigint;
        unsafe { libc::signal(libc::SIGINT, handler as libc::sighandler_t) };
        true
    }
    #[cfg(not(unix))]
    {
        false
    }
}

/// Stop sampling and write the profile. Idempotent — the second call finds `None` —
/// so it can sit on both ways out of the process: `main` after `real_main` returns
/// (success or failure), and the pump's own `process::exit`.
///
/// A FAILED compile still writes its profile: the interesting runs are often the
/// slow ones that end in a diagnostic. A write error is reported and swallowed
/// rather than replacing the command's own exit status.
pub(crate) fn finish_guest_profile() {
    if let Some(g) = GUEST_PROFILE.lock().unwrap().take() {
        write_sampler(g);
    }
}

/// What `vl run --profile` asked for, as the seed decided it (`profile-kind`): a
/// Firefox-profiler JSON at `profile`, or a map Linux `perf` reads.
pub(crate) enum ProgramProfile {
    Json(String),
    Perf(ProfilingStrategy),
}

impl ProgramProfile {
    pub(crate) fn of(cl: &CommandLine) -> Option<ProgramProfile> {
        Some(match cl.get("profile-kind")? {
            "perfmap" => ProgramProfile::Perf(ProfilingStrategy::PerfMap),
            "jitdump" => ProgramProfile::Perf(ProfilingStrategy::JitDump),
            _ => ProgramProfile::Json(cl.owned("profile").unwrap_or_default()),
        })
    }
}

/// The profiled run in progress: what it writes, the engine it profiles, when it began and the
/// GC readings it started from, so the summary is the program's alone and not its compile's.
struct ProgramRun {
    profile: ProgramProfile,
    engine: EngineWeak,
    copying: bool,
    start: std::time::Instant,
    compiled: Option<std::time::Instant>,
    collections0: u64,
    live0: u64,
}

/// `Some` while `vl run --profile` runs: `run_cmd` begins it, `run_compiled` marks the compile
/// done, and `finish_program_profile` reports, from `__proc_exit__` too on its way out.
static PROGRAM_RUN: Mutex<Option<ProgramRun>> = Mutex::new(None);

/// The user program's sampler (`start_sampler`) on the profiled engine.
static PROGRAM_PROFILE: Mutex<Option<GuestProfile>> = Mutex::new(None);

/// The stacks `vl run --profile` sampled, tallied for its stderr summary: per function name, the
/// samples whose leaf it is (self) and the samples with it anywhere on the stack, counted once
/// per sample so recursion cannot count twice (incl). `scripts/profile-rank.vl` ranks the same.
#[derive(Default)]
struct StackTally {
    samples: u64,
    by_name: std::collections::HashMap<String, (u64, u64)>,
}

impl StackTally {
    fn add(&mut self, bt: &WasmBacktrace) {
        let frames = bt.frames();
        if frames.is_empty() {
            return;
        }
        self.samples += 1;
        let name = |f: &FrameInfo| match f.func_name() {
            Some(n) => n.to_string(),
            None => format!("wasm-function[{}]", f.func_index()),
        };
        let mut seen = std::collections::HashSet::new();
        for (k, f) in frames.iter().enumerate() {
            let n = name(f);
            let e = self.by_name.entry(n.clone()).or_default();
            if k == 0 {
                e.0 += 1;
            }
            if seen.insert(n) {
                e.1 += 1;
            }
        }
    }

    /// The `top` functions by self samples, then incl, as stderr lines.
    fn report(&self, top: usize) -> Vec<String> {
        if self.samples == 0 {
            return vec!["vl: profile: no samples; the run was shorter than one sample".to_string()];
        }
        let mut rows: Vec<(&String, &(u64, u64))> = self.by_name.iter().collect();
        rows.sort_by(|a, b| b.1.cmp(a.1).then_with(|| a.0.cmp(b.0)));
        let pct = |n: u64| 100.0 * n as f64 / self.samples as f64;
        let mut out = vec![format!(
            "vl: profile: {} samples; the top {} by self time:",
            self.samples,
            top.min(rows.len())
        )];
        out.push("    self%   incl%  function".to_string());
        for (n, (s, i)) in rows.into_iter().take(top) {
            out.push(format!("  {:7.2} {:7.2}  {n}", pct(*s), pct(*i)));
        }
        out
    }
}

/// The profiled run's tally, fed from the same epoch callback that feeds its sampler.
static PROGRAM_TALLY: Mutex<Option<StackTally>> = Mutex::new(None);

/// How many functions `vl run --profile`'s stderr summary lists.
const PROFILE_TOP: usize = 10;

/// Starts `vl run --profile`'s clock on `engine`, before the compile, so the compile is timed.
pub(crate) fn begin_program_profile(profile: ProgramProfile, engine: &Engine, copying: bool) {
    install_gc_log();
    *PROGRAM_RUN.lock().unwrap() = Some(ProgramRun {
        profile,
        engine: engine.weak(),
        copying,
        start: std::time::Instant::now(),
        compiled: None,
        collections0: 0,
        live0: 0,
    });
}

/// The compile is done and `module` is about to run on `engine`: marks the time, sets the GC
/// readings aside, and starts the sampler when a JSON was asked for.
pub(crate) fn start_program_profile(engine: &Engine, module: &Module) -> Result<()> {
    let mut run = PROGRAM_RUN.lock().unwrap();
    let Some(run) = run.as_mut() else {
        return Ok(());
    };
    run.compiled = Some(std::time::Instant::now());
    run.collections0 = GC_COLLECTIONS.load(Ordering::Relaxed);
    run.live0 = GC_MAX_LIVE.swap(0, Ordering::Relaxed);
    if let ProgramProfile::Json(out_path) = &run.profile {
        *PROGRAM_PROFILE.lock().unwrap() =
            Some(start_sampler(engine, "program", module, out_path.clone())?);
        *PROGRAM_TALLY.lock().unwrap() = Some(StackTally::default());
    }
    Ok(())
}

/// Arms a program `store` before it runs anything: on the profiled engine, one sample per epoch
/// tick; in a timed `--batch` case, the deadline. Keyed on the engine, as `arm_seed_store` is,
/// because an unarmed store on an epoch engine traps at deadline 0. One callback per store.
pub(crate) fn arm_program_store(store: &mut Store<()>) {
    let profiled = PROGRAM_RUN
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|r| r.engine.upgrade())
        .is_some_and(|e| Engine::same(&e, store.engine()));
    let timed = CASE_DEADLINE.with(|c| c.get()).is_some();
    if !profiled && !timed {
        return;
    }
    let prof = if profiled {
        PROGRAM_PROFILE
            .lock()
            .unwrap()
            .as_ref()
            .map(|g| g.profiler.clone())
    } else {
        None
    };
    store.set_epoch_deadline(1);
    store.epoch_deadline_callback(move |cx| {
        if let Some(e) = case_deadline_passed() {
            return Err(e);
        }
        if let Some(p) = prof.as_ref() {
            if let Some(p) = p.lock().unwrap().as_mut() {
                p.sample(&cx, GUEST_SAMPLE_INTERVAL);
            }
            if let Some(t) = PROGRAM_TALLY.lock().unwrap().as_mut() {
                t.add(&WasmBacktrace::capture(&cx));
            }
        }
        Ok(UpdateDeadline::Continue(1))
    });
}

/// Ends `vl run --profile`: one stderr line with the compile and run times and, under the
/// copying collector, the program's collections and peak live set; then the profile written
/// and, for a JSON profile, the functions with the most self time.
/// Idempotent; a no-op on an unprofiled run.
pub(crate) fn finish_program_profile() {
    let Some(run) = PROGRAM_RUN.lock().unwrap().take() else {
        return;
    };
    let end = std::time::Instant::now();
    let compiled = run.compiled.unwrap_or(end);
    let live = GC_MAX_LIVE.fetch_max(run.live0, Ordering::Relaxed);
    let secs = |d: std::time::Duration| format!("{:.3} s", d.as_secs_f64());
    let collections = GC_COLLECTIONS
        .load(Ordering::Relaxed)
        .saturating_sub(run.collections0);
    let gc = match (run.copying, collections) {
        (false, _) => "GC collections are counted under the copying collector only".to_string(),
        (true, 0) => "no GC collections".to_string(),
        (true, n) => format!(
            "{n} GC collection{}, peak live {} KiB",
            if n == 1 { "" } else { "s" },
            live >> 10
        ),
    };
    eprintln!(
        "vl: profile: compile {}, run {}; {gc}",
        secs(compiled - run.start),
        secs(end - compiled),
    );
    match run.profile {
        ProgramProfile::Perf(ProfilingStrategy::JitDump) => eprintln!(
            "vl: profile: wrote jit-{}.dump; `perf inject --jit` reads it beside `perf record -k mono`",
            std::process::id()
        ),
        ProgramProfile::Perf(_) => eprintln!(
            "vl: profile: wrote /tmp/perf-{}.map, which `perf report` reads",
            std::process::id()
        ),
        ProgramProfile::Json(_) => {
            if let Some(g) = PROGRAM_PROFILE.lock().unwrap().take() {
                write_sampler(g);
            }
            if let Some(t) = PROGRAM_TALLY.lock().unwrap().take() {
                for line in t.report(PROFILE_TOP) {
                    eprintln!("{line}");
                }
            }
        }
    }
}
