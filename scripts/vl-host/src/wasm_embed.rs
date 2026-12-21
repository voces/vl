//! `std:wasm`'s guest engine (docs/architecture/proposals/wasm-embed.md). One engine and one
//! compiled-module cache per process; each program's guests run on an embed thread of its own,
//! which alone owns that program's module and instance tables. A floor row is one request to it
//! and one reply, carrying the row's value and its error cell. A "program" guest's imports are
//! this file's own `std:io` handlers over a buffer the guest's closures share, never the program
//! host's: no guest write reaches process exit, the process's stdin or `vl run`'s thread-locals.
//! A "recorder" guest's imports all share one set the same way.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use wasmtime::*;

/// The cell's kind bytes: a misuse (std traps with the message), then `WasmErrorKind` in order.
const MISUSE: u8 = 0;
const COMPILE: u8 = 1;
const LINK: u8 = 2;
const TRAP: u8 = 3;
const EXPORT: u8 = 4;
const VALUE: u8 = 5;

/// `instantiateWasm`'s import kinds, as std passes them.
const KIND_NONE: i32 = 0;
const KIND_RECORDER: i32 = 1;
const KIND_PROGRAM: i32 = 2;

/// The longest `readWasmBytes` answer: 2^30 bytes.
const READ_MAX: i32 = 1 << 30;

/// The embed thread's native stack: the seed's wasm stack cap plus headroom for the host's frames
/// and wasmtime's trap handling, as the main thread has.
const EMBED_STACK: usize = crate::SEED_WASM_STACK + (64 << 20);

/// One floor row's request, its `u8[]` arguments already copied out of the program.
pub(crate) enum Req {
    Compile(Vec<u8>),
    Instantiate {
        module: i32,
        kind: i32,
    },
    Call {
        inst: i32,
        name: Vec<u8>,
        args: Vec<u8>,
        want: i32,
    },
    Push {
        inst: i32,
        name: Vec<u8>,
        text: Vec<u8>,
    },
    Read {
        inst: i32,
        len: Vec<u8>,
        at: Vec<u8>,
        args: Vec<u8>,
    },
    Global {
        inst: i32,
        name: Vec<u8>,
    },
    Recorded(i32),
    Stdout(i32),
    Drop(i32),
}

/// What a row answers to the program.
pub(crate) enum Out {
    I32(i32),
    I64(i64),
    Bytes(Vec<u8>),
}

struct Reply {
    out: Out,
    cell: Vec<u8>,
}

/// The longest either side of a row polls, yielding its core, before it sleeps.
const HANDOFF_SPIN_US: u32 = 20;

/// The next message on `rx`: polled, yielding the core, for up to `*window` µs, then waited for.
/// A message that arrived within `HANDOFF_SPIN_US` doubles the window and a later one halves it,
/// so rows that follow each other hand over without a thread wake, and rows spaced further apart
/// fall back to sleeping at once. `None` when the other side has gone.
fn handoff<T>(rx: &mpsc::Receiver<T>, window: &mut u32) -> Option<T> {
    let start = std::time::Instant::now();
    let limit = std::time::Duration::from_micros(u64::from(*window));
    loop {
        match rx.try_recv() {
            Ok(v) => {
                *window = (*window * 2).clamp(1, HANDOFF_SPIN_US);
                return Some(v);
            }
            Err(mpsc::TryRecvError::Disconnected) => return None,
            Err(mpsc::TryRecvError::Empty) => {}
        }
        if start.elapsed() >= limit {
            let v = rx.recv().ok();
            // A message that came within the longest window would have been caught by polling.
            let soon = start.elapsed() <= std::time::Duration::from_micros(u64::from(HANDOFF_SPIN_US));
            *window = if soon { (*window * 2).clamp(1, HANDOFF_SPIN_US) } else { *window / 2 };
            return v;
        }
        std::thread::yield_now();
    }
}

/// One program's side of the embedding: its embed thread's queue, started on the program's first
/// row, and the cell `__wasm_error__` reads. Dropped with the program's store, which ends the
/// thread and frees its guests.
pub(crate) struct Program {
    // The queue to the embed thread, the one reply channel back, made with the thread, and the
    // program side's polling window.
    link: Mutex<Option<(mpsc::Sender<Req>, mpsc::Receiver<Reply>, u32)>>,
    cell: Mutex<Vec<u8>>,
}

impl Program {
    pub(crate) fn new() -> Arc<Program> {
        Arc::new(Program {
            link: Mutex::new(None),
            cell: Mutex::new(Vec::new()),
        })
    }

    /// Runs `req` on the program's embed thread, started on the first row, waiting for it, and
    /// keeps the cell it left. A program's rows are sequential, so one reply channel serves them.
    pub(crate) fn row(&self, req: Req) -> Result<Out> {
        let mut link = self.link.lock().unwrap();
        if link.is_none() {
            let (tx, rx) = mpsc::channel::<Req>();
            let (rtx, rrx) = mpsc::channel::<Reply>();
            std::thread::Builder::new()
                .name("vl-wasm".to_string())
                .stack_size(EMBED_STACK)
                .spawn(move || serve(rx, rtx))
                .map_err(|e| Error::msg(format!("std:wasm: cannot start the guest thread: {e}")))?;
            *link = Some((tx, rrx, HANDOFF_SPIN_US));
        }
        let stopped = || Error::msg("std:wasm: the guest thread has stopped");
        let (tx, rrx, window) = link.as_mut().ok_or_else(stopped)?;
        tx.send(req).map_err(|_| stopped())?;
        let r = handoff(rrx, window).ok_or_else(stopped)?;
        *self.cell.lock().unwrap() = r.cell;
        Ok(r.out)
    }

    /// The outcome of the last row: empty, or a kind byte and the message.
    pub(crate) fn cell(&self) -> Vec<u8> {
        self.cell.lock().unwrap().clone()
    }
}

/// The process's guest engine, built on the first row any program sends.
fn engine() -> std::result::Result<Engine, String> {
    static ENGINE: OnceLock<std::result::Result<Engine, String>> = OnceLock::new();
    ENGINE
        .get_or_init(|| {
            guest_engine().map_err(|e| format!("std:wasm: cannot build the guest engine: {e:#}"))
        })
        .clone()
}

/// Compiled modules by the SHA-256 of their bytes, for the process: a module outlives the program
/// that compiled it, so a later compile of the same bytes is a lookup.
static CACHE: Mutex<Option<HashMap<[u8; 32], Module>>> = Mutex::new(None);

/// Each seed this process resolved, whose compile also uses the disk cache: its length, and its
/// SHA-256 once a module of that length asks.
static SEEDS: Mutex<Option<Vec<SeedRef>>> = Mutex::new(None);

/// The guest engine: wasm GC and the features `vl build` writes, the seed's wasm stack cap with an
/// async stack at least that large, and no epoch or fuel, so no store needs a deadline.
fn guest_engine() -> Result<Engine> {
    let mut cfg = crate::engine::gc_config(Collector::Copying);
    cfg.gc_heap_initial_size(64 << 20);
    cfg.async_stack_size(crate::SEED_WASM_STACK + (1 << 20));
    cfg.max_wasm_stack(crate::SEED_WASM_STACK);
    cfg.wasm_threads(true);
    cfg.shared_memory(true);
    // A failure keeps its first line only, so a trap at the stack cap walks no frames.
    cfg.wasm_backtrace_max_frames(None);
    crate::engine::pin_seed_isa(&mut cfg)?;
    Engine::new(&cfg)
}

struct Guest {
    store: Store<()>,
    inst: Instance,
    /// A "program" guest's standard streams; `None` for the other kinds.
    io: Option<Arc<GuestIo>>,
    /// A "recorder" guest's set; `None` for the other kinds.
    rec: Option<Arc<Recorder>>,
}

/// A "recorder" guest's set, shared by its import closures: a bit per `i32`, in 2^16-bit pages
/// made on first use and found by the value's top two bytes, so a value already recorded costs
/// two lookups and one load. Only the embed thread writes it; the atomics are for the closures'
/// `Send + Sync`, so a bit is set by a plain load and store.
struct Recorder {
    top: [OnceLock<Box<[OnceLock<Box<Page>>; 256]>>; 256],
}

type Page = [AtomicU64; 1024];

impl Recorder {
    fn new() -> Recorder {
        Recorder {
            top: [const { OnceLock::new() }; 256],
        }
    }

    fn insert(&self, v: i32) {
        let u = v as u32;
        let mid = self.top[(u >> 24) as usize].get_or_init(|| Box::new([const { OnceLock::new() }; 256]));
        let page = mid[((u >> 16) & 255) as usize]
            .get_or_init(|| Box::new([const { AtomicU64::new(0) }; 1024]));
        let word = &page[((u & 0xffff) >> 6) as usize];
        let bit = 1u64 << (u & 63);
        let cur = word.load(Ordering::Relaxed);
        if cur & bit == 0 {
            word.store(cur | bit, Ordering::Relaxed);
        }
    }

    /// The values as little-endian `i32`s, ascending: the negative ones' top bytes come first.
    fn bytes(&self) -> Vec<u8> {
        let mut out = Vec::new();
        for t in (128..256).chain(0..128) {
            let Some(mid) = self.top[t].get() else { continue };
            for (m, page) in mid.iter().enumerate() {
                let Some(page) = page.get() else { continue };
                for (w, word) in page.iter().enumerate() {
                    let mut bits = word.load(Ordering::Relaxed);
                    while bits != 0 {
                        let u = ((t as u32) << 24)
                            | ((m as u32) << 16)
                            | ((w as u32) << 6)
                            | bits.trailing_zeros();
                        out.extend_from_slice(&(u as i32).to_le_bytes());
                        bits &= bits - 1;
                    }
                }
            }
        }
        out
    }
}

/// A "program" guest's side of `std:io`, shared by its import closures: the standard output it
/// wrote, a trap reason being streamed, and its IO window once a host call has shown it. Only the
/// embed thread touches it; the locks are for the closures' `Send + Sync`.
#[derive(Default)]
struct GuestIo {
    out: Mutex<Vec<u8>>,
    reason: Mutex<Vec<u8>>,
    win: Mutex<Option<crate::floor::IoWin>>,
}

/// A guest's call of an import the kind leaves unbound: answered as `link`, naming it.
#[derive(Debug)]
struct Unbound(String);

impl std::fmt::Display for Unbound {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Unbound {}

/// One program's guests. Handles come from one counter that starts at 1 and never reuses a value.
#[derive(Default)]
struct Tables {
    next: i64,
    modules: HashMap<i32, Module>,
    insts: HashMap<i32, Guest>,
    dropped: HashSet<i32>,
}

struct SeedRef {
    len: usize,
    source: crate::seed::CompilerSource,
    sha: Option<[u8; 32]>,
}

/// One program's embed thread's state.
struct Embed {
    tables: Tables,
}

fn serve(rx: mpsc::Receiver<Req>, reply: mpsc::Sender<Reply>) {
    let mut e = Embed {
        tables: Tables {
            next: 1,
            ..Tables::default()
        },
    };
    let mut window = HANDOFF_SPIN_US;
    while let Some(req) = handoff(&rx, &mut window) {
        let r = e.row(req);
        if reply.send(r).is_err() {
            return;
        }
    }
}

fn ok(out: Out) -> Reply {
    Reply {
        out,
        cell: Vec::new(),
    }
}

fn fail(kind: u8, msg: &str, out: Out) -> Reply {
    let mut cell = vec![kind];
    cell.extend_from_slice(msg.as_bytes());
    Reply { out, cell }
}

/// The failure value each row answers beside its cell.
fn none_of(req: &Req) -> Out {
    match req {
        Req::Read { .. } | Req::Recorded(_) | Req::Stdout(_) => Out::Bytes(Vec::new()),
        Req::Global { .. } => Out::I64(0),
        _ => Out::I32(-1),
    }
}

/// A failed guest call's reply: `link` for an unbound import it called, else `trap`, whose message
/// is the reason the guest streamed before trapping when it streamed one.
fn guest_fail(g: &Guest, e: &Error, out: Out) -> Reply {
    if e.downcast_ref::<Unbound>().is_some() {
        return fail(LINK, &first_line(e), out);
    }
    fail(TRAP, &trap_msg(g.io.as_deref(), e), out)
}

/// A trap's message: the guest's streamed reason, taken, or the trap's first line.
fn trap_msg(io: Option<&GuestIo>, e: &Error) -> String {
    let reason = io.map(|io| std::mem::take(&mut *io.reason.lock().unwrap()));
    match reason {
        Some(r) if !r.is_empty() => String::from_utf8_lossy(&r).into_owned(),
        _ => first_line(e),
    }
}

/// The first line of a guest failure: a trap's own message, else the error's chain.
fn first_line(e: &Error) -> String {
    let s = match e.downcast_ref::<Trap>() {
        Some(t) => t.to_string(),
        None => format!("{e:#}"),
    };
    s.lines().next().unwrap_or("").to_string()
}

fn i32s(b: &[u8]) -> Vec<i32> {
    b.chunks_exact(4)
        .map(|c| i32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

/// Whether `ty` is `(i32) -> ()`, the one import shape "recorder" binds.
fn is_record_fn(ty: &FuncType) -> bool {
    shape_is(ty, 1, &[0])
}

/// `want` `i32` results, or none, for `n` `i32` parameters: the shape a call asks of an export.
fn shape_is(ty: &FuncType, n: usize, results: &[usize]) -> bool {
    ty.params().len() == n
        && ty.params().all(|p| matches!(p, ValType::I32))
        && results.contains(&ty.results().len())
        && ty.results().all(|r| matches!(r, ValType::I32))
}

/// A value type as `i32`.
fn render_ty(t: &ValType) -> &'static str {
    match t {
        ValType::I32 => "i32",
        ValType::I64 => "i64",
        ValType::F32 => "f32",
        ValType::F64 => "f64",
        ValType::V128 => "v128",
        ValType::Ref(_) => "ref",
    }
}

/// A function type as `(i32, i32) -> i32`.
fn render(ty: &FuncType) -> String {
    let list = |it: &mut dyn Iterator<Item = ValType>| {
        it.map(|t| render_ty(&t))
            .collect::<Vec<_>>()
            .join(", ")
    };
    format!(
        "({}) -> ({})",
        list(&mut ty.params()),
        list(&mut ty.results())
    )
}

impl Embed {
    fn row(&mut self, req: Req) -> Reply {
        let none = none_of(&req);
        let engine = match engine() {
            Ok(e) => e,
            Err(m) => return fail(MISUSE, &m, none),
        };
        match req {
            Req::Compile(bytes) => self.compile(&engine, &bytes),
            Req::Instantiate { module, kind } => self.instantiate(&engine, module, kind),
            Req::Call {
                inst,
                name,
                args,
                want,
            } => match self.guest(inst) {
                Ok(g) => drained(g, |g| call(g, &name, &i32s(&args), want)),
                Err(r) => r.with(none),
            },
            Req::Push { inst, name, text } => match self.guest(inst) {
                Ok(g) => drained(g, |g| push(g, &name, &text)),
                Err(r) => r.with(none),
            },
            Req::Read {
                inst,
                len,
                at,
                args,
            } => match self.guest(inst) {
                Ok(g) => drained(g, |g| read(g, &len, &at, &i32s(&args))),
                Err(r) => r.with(none),
            },
            Req::Global { inst, name } => match self.guest(inst) {
                Ok(g) => global(g, &name),
                Err(r) => r.with(none),
            },
            Req::Recorded(h) => match self.guest(h) {
                Ok(Guest { rec: Some(rec), .. }) => ok(Out::Bytes(rec.bytes())),
                Ok(_) => Misuse(format!(
                    "std:wasm: instance {h} was not made with the \"recorder\" kind, so it records nothing"
                ))
                .with(none),
                Err(r) => r.with(none),
            },
            Req::Stdout(h) => match self.guest(h) {
                Ok(Guest { io: Some(io), .. }) => ok(Out::Bytes(io.out.lock().unwrap().clone())),
                Ok(_) => Misuse(format!(
                    "std:wasm: instance {h} was not made with the \"program\" kind, so it keeps no output"
                ))
                .with(none),
                Err(r) => r.with(none),
            },
            Req::Drop(h) => {
                if let Err(r) = self.guest(h) {
                    return r.with(none);
                }
                let t = &mut self.tables;
                t.insts.remove(&h);
                t.dropped.insert(h);
                ok(Out::I32(0))
            }
        }
    }

    /// A fresh handle, or the misuse past `2^31 - 1`.
    fn issue(&mut self) -> std::result::Result<i32, Misuse> {
        let t = &mut self.tables;
        let Ok(h) = i32::try_from(t.next) else {
            return Err(Misuse(
                "std:wasm: this program has made 2^31 - 1 handles, the most it can".to_string(),
            ));
        };
        t.next += 1;
        Ok(h)
    }

    /// The live instance `h` names, or the misuse naming the handle.
    fn guest(&mut self, h: i32) -> std::result::Result<&mut Guest, Misuse> {
        let t = &mut self.tables;
        if t.dropped.contains(&h) {
            return Err(Misuse(format!("std:wasm: instance {h} was dropped")));
        }
        if t.modules.contains_key(&h) {
            return Err(Misuse(format!(
                "std:wasm: handle {h} is a module, not an instance"
            )));
        }
        t.insts.get_mut(&h).ok_or_else(|| {
            Misuse(format!(
                "std:wasm: handle {h} names no instance this program made"
            ))
        })
    }

    fn compile(&mut self, engine: &Engine, bytes: &[u8]) -> Reply {
        let sha = crate::compile_cache::sha256(bytes);
        let cached = CACHE
            .lock()
            .unwrap()
            .get_or_insert_with(HashMap::new)
            .get(&sha)
            .cloned();
        let module = match cached {
            Some(m) => m,
            None => {
                // Compiled outside the lock, so one program's compile never waits on another's.
                // The seed keeps its own disk group; any other module uses the user-module
                // cache, keyed by its bytes and this engine's configuration.
                let made = if is_seed(bytes, &sha) {
                    seed_cached(engine, bytes)
                } else {
                    crate::compile_cache::cached_user_module(engine, bytes, || Module::from_binary(engine, bytes))
                };
                match made {
                    Ok(m) => CACHE
                        .lock()
                        .unwrap()
                        .get_or_insert_with(HashMap::new)
                        .entry(sha)
                        .or_insert(m)
                        .clone(),
                    Err(e) => return fail(COMPILE, &first_line(&e), Out::I32(-1)),
                }
            }
        };
        match self.issue() {
            Ok(h) => {
                self.tables.modules.insert(h, module);
                ok(Out::I32(h))
            }
            Err(m) => m.with(Out::I32(-1)),
        }
    }

    fn instantiate(&mut self, engine: &Engine, module: i32, kind: i32) -> Reply {
        let shown = match kind {
            KIND_NONE => "none",
            KIND_RECORDER => "recorder",
            KIND_PROGRAM => "program",
            _ => {
                return fail(
                    MISUSE,
                    &format!("std:wasm: import kind {kind} is unknown to this host"),
                    Out::I32(-1),
                )
            }
        };
        let t = &self.tables;
        let m = match t.modules.get(&module) {
            Some(m) => m.clone(),
            None if t.insts.contains_key(&module) || t.dropped.contains(&module) => {
                return fail(
                    MISUSE,
                    &format!("std:wasm: handle {module} is an instance, not a module"),
                    Out::I32(-1),
                );
            }
            None => {
                return fail(
                    MISUSE,
                    &format!("std:wasm: handle {module} names no module this program compiled"),
                    Out::I32(-1),
                );
            }
        };
        let bound = |i: &ImportType<'_>| match kind {
            KIND_RECORDER => matches!(i.ty(), ExternType::Func(f) if is_record_fn(&f)),
            KIND_PROGRAM => i.module() == "imports" && PROGRAM_IMPORTS.contains(&i.name()),
            _ => false,
        };
        if let Some(i) = m.imports().find(|i| !bound(i)) {
            let why = match (kind, i.ty()) {
                (KIND_RECORDER, ExternType::Func(f)) => format!(": it is {}, not (i32) -> ()", render(&f)),
                (KIND_RECORDER, _) => ": it is not a function".to_string(),
                _ => String::new(),
            };
            return fail(
                LINK,
                &format!(
                    "the module imports `{}.{}`, which the \"{shown}\" kind does not bind{why}",
                    i.module(),
                    i.name()
                ),
                Out::I32(-1),
            );
        }
        let mut store = Store::new(engine, ());
        let io = (kind == KIND_PROGRAM).then(|| Arc::new(GuestIo::default()));
        let rec = (kind == KIND_RECORDER).then(|| Arc::new(Recorder::new()));
        let made = match (&io, &rec) {
            (Some(io), _) => program_linker(engine, io).and_then(|l| l.instantiate(&mut store, &m)),
            (_, Some(rec)) => {
                let s = rec.clone();
                let f = Func::wrap(&mut store, move |v: i32| s.insert(v));
                let all = vec![Extern::Func(f); m.imports().len()];
                Instance::new(&mut store, &m, &all)
            }
            (None, None) => Instance::new(&mut store, &m, &[]),
        };
        let inst = match made {
            Ok(i) => i,
            Err(e) => {
                let kind = if e.downcast_ref::<Trap>().is_some() {
                    TRAP
                } else {
                    LINK
                };
                // What the start function left in its window goes out (its stdout is lost with
                // the instance; its stderr is passed through).
                if let Some(io) = &io {
                    let w = io.win.lock().unwrap().take();
                    if let Some(w) = w {
                        drain(&mut store, &w, io);
                    }
                    if kind == TRAP {
                        return fail(TRAP, &trap_msg(Some(io), &e), Out::I32(-1));
                    }
                }
                return fail(kind, &first_line(&e), Out::I32(-1));
            }
        };
        let mut guest = Guest {
            store,
            inst,
            io,
            rec,
        };
        drain_guest(&mut guest);
        match self.issue() {
            Ok(h) => {
                self.tables.insts.insert(h, guest);
                ok(Out::I32(h))
            }
            Err(m) => m.with(Out::I32(-1)),
        }
    }
}

/// Whether `bytes` (hashing to `sha`) are a seed this process resolved: the one it compiles
/// with, or the development tree's plain seed its native form stands for.
fn is_seed(bytes: &[u8], sha: &[u8; 32]) -> bool {
    let mut guard = SEEDS.lock().unwrap();
    let seeds = guard.get_or_insert_with(|| {
        let mut sources = Vec::new();
        if let Ok(g) = crate::seed::RESOLVED_SEED.lock() {
            sources.extend(g.clone());
        }
        sources.push(crate::seed::resolve_compiler_with_origin(None).0);
        sources
            .into_iter()
            .filter_map(|source| {
                let len = match &source {
                    crate::seed::CompilerSource::Path(p) => std::fs::metadata(p).ok()?.len() as usize,
                    crate::seed::CompilerSource::Embedded(b) => b.len(),
                };
                Some(SeedRef {
                    len,
                    source,
                    sha: None,
                })
            })
            .collect()
    });
    for s in seeds.iter_mut() {
        if s.len != bytes.len() {
            continue;
        }
        if s.sha.is_none() {
            s.sha = match &s.source {
                crate::seed::CompilerSource::Path(p) => std::fs::read(p).ok().map(|b| crate::compile_cache::sha256(&b)),
                crate::seed::CompilerSource::Embedded(b) => Some(b.sha256()),
            };
        }
        if s.sha.as_ref() == Some(sha) {
            return true;
        }
    }
    false
}

/// A misuse's message: std traps with it.
struct Misuse(String);

impl Misuse {
    fn with(self, out: Out) -> Reply {
        fail(MISUSE, &self.0, out)
    }
}

/// Export `name` as a function, or the `export` failure naming it.
fn export_fn(g: &mut Guest, name: &[u8]) -> std::result::Result<(Func, String), Reply> {
    let shown = String::from_utf8_lossy(name).into_owned();
    let found = std::str::from_utf8(name)
        .ok()
        .and_then(|n| g.inst.get_export(&mut g.store, n));
    match found {
        Some(Extern::Func(f)) => Ok((f, shown)),
        Some(_) => Err(fail(
            EXPORT,
            &format!("export `{shown}` is not a function"),
            Out::I32(-1),
        )),
        None => Err(fail(
            EXPORT,
            &format!("the module has no export `{shown}`"),
            Out::I32(-1),
        )),
    }
}

fn call(g: &mut Guest, name: &[u8], args: &[i32], want: i32) -> Reply {
    let (f, shown) = match export_fn(g, name) {
        Ok(x) => x,
        Err(r) => return r,
    };
    let ty = f.ty(&g.store);
    let want = usize::from(want == 1);
    if !shape_is(&ty, args.len(), &[want]) {
        let asked = format!(
            "({}) -> ({})",
            vec!["i32"; args.len()].join(", "),
            if want == 1 { "i32" } else { "" }
        );
        return fail(
            EXPORT,
            &format!("export `{shown}` is {}, not {asked}", render(&ty)),
            Out::I32(-1),
        );
    }
    let params: Vec<Val> = args.iter().map(|a| Val::I32(*a)).collect();
    let mut results = vec![Val::I32(0); want];
    match f.call(&mut g.store, &params, &mut results) {
        Ok(()) => ok(Out::I32(results.first().and_then(Val::i32).unwrap_or(0))),
        Err(e) => guest_fail(g, &e, Out::I32(-1)),
    }
}

fn push(g: &mut Guest, name: &[u8], text: &[u8]) -> Reply {
    let (f, shown) = match export_fn(g, name) {
        Ok(x) => x,
        Err(r) => return r,
    };
    let ty = f.ty(&g.store);
    if !shape_is(&ty, 1, &[0, 1]) {
        return fail(
            EXPORT,
            &format!(
                "export `{shown}` is {}, not (i32) -> () or (i32) -> (i32)",
                render(&ty)
            ),
            Out::I32(-1),
        );
    }
    let Ok(text) = std::str::from_utf8(text) else {
        return fail(VALUE, "the text is not UTF-8", Out::I32(-1));
    };
    let r = if ty.results().len() == 0 {
        f.typed::<i32, ()>(&g.store).and_then(|t| {
            text.chars()
                .try_for_each(|c| t.call(&mut g.store, c as i32))
        })
    } else {
        f.typed::<i32, i32>(&g.store).and_then(|t| {
            text.chars()
                .try_for_each(|c| t.call(&mut g.store, c as i32).map(|_| ()))
        })
    };
    match r {
        Ok(()) => ok(Out::I32(0)),
        Err(e) => guest_fail(g, &e, Out::I32(-1)),
    }
}

fn read(g: &mut Guest, len: &[u8], at: &[u8], args: &[i32]) -> Reply {
    let none = || Out::Bytes(Vec::new());
    let (lf, lname) = match export_fn(g, len) {
        Ok(x) => x,
        Err(r) => {
            return Reply {
                out: none(),
                cell: r.cell,
            }
        }
    };
    let (af, aname) = match export_fn(g, at) {
        Ok(x) => x,
        Err(r) => {
            return Reply {
                out: none(),
                cell: r.cell,
            }
        }
    };
    let n = args.len();
    let lty = lf.ty(&g.store);
    if !shape_is(&lty, n, &[1]) {
        let msg = format!(
            "export `{lname}` is {}, not a length taking {n} i32(s)",
            render(&lty)
        );
        return fail(EXPORT, &msg, none());
    }
    let aty = af.ty(&g.store);
    if !shape_is(&aty, n + 1, &[1]) {
        let msg = format!(
            "export `{aname}` is {}, not a byte taking {} i32(s)",
            render(&aty),
            n + 1
        );
        return fail(EXPORT, &msg, none());
    }
    let mut params: Vec<Val> = args.iter().map(|a| Val::I32(*a)).collect();
    let mut one = [Val::I32(0)];
    if let Err(e) = lf.call(&mut g.store, &params, &mut one) {
        return guest_fail(g, &e, none());
    }
    let count = one[0].i32().unwrap_or(-1);
    if !(0..=READ_MAX).contains(&count) {
        let msg = format!("`{lname}` answered {count}, not a length from 0 to 2^30");
        return fail(VALUE, &msg, none());
    }
    let mut out = Vec::with_capacity(count as usize);
    // The common arities call through a typed function; the rest through `Func::call`.
    let r: Result<std::result::Result<(), (i32, i32)>> = match n {
        0 => af.typed::<i32, i32>(&g.store).and_then(|t| {
            for j in 0..count {
                let b = t.call(&mut g.store, j)?;
                if !(0..=255).contains(&b) {
                    return Ok(Err((j, b)));
                }
                out.push(b as u8);
            }
            Ok(Ok(()))
        }),
        1 => af.typed::<(i32, i32), i32>(&g.store).and_then(|t| {
            for j in 0..count {
                let b = t.call(&mut g.store, (args[0], j))?;
                if !(0..=255).contains(&b) {
                    return Ok(Err((j, b)));
                }
                out.push(b as u8);
            }
            Ok(Ok(()))
        }),
        _ => (|| {
            params.push(Val::I32(0));
            for j in 0..count {
                params[n] = Val::I32(j);
                af.call(&mut g.store, &params, &mut one)?;
                let b = one[0].i32().unwrap_or(-1);
                if !(0..=255).contains(&b) {
                    return Ok(Err((j, b)));
                }
                out.push(b as u8);
            }
            Ok(Ok(()))
        })(),
    };
    match r {
        Ok(Ok(())) => ok(Out::Bytes(out)),
        Ok(Err((j, b))) => {
            let msg = format!("`{aname}` answered {b} at {j}, not a byte from 0 to 255");
            fail(VALUE, &msg, none())
        }
        Err(e) => guest_fail(g, &e, none()),
    }
}

/// Exported global `name`'s value, an `i32` sign-extended, or the `export` failure naming it.
fn global(g: &mut Guest, name: &[u8]) -> Reply {
    let shown = String::from_utf8_lossy(name).into_owned();
    let found = std::str::from_utf8(name)
        .ok()
        .and_then(|n| g.inst.get_export(&mut g.store, n));
    let msg = match found {
        Some(Extern::Global(gl)) => match gl.get(&mut g.store) {
            Val::I32(v) => return ok(Out::I64(i64::from(v))),
            Val::I64(v) => return ok(Out::I64(v)),
            v => format!(
                "export `{shown}` is a global of type {}, not i32 or i64",
                render_ty(&v.ty(&g.store).unwrap_or(ValType::I32))
            ),
        },
        Some(_) => format!("export `{shown}` is not a global"),
        None => format!("the module has no export `{shown}`"),
    };
    fail(EXPORT, &msg, Out::I64(0))
}

/// `f` on `g`, then what a "program" guest left in its IO window sent on. A trap reason a
/// previous call streamed but never flushed (its print answered `link`) is dropped first.
fn drained(g: &mut Guest, f: impl FnOnce(&mut Guest) -> Reply) -> Reply {
    if let Some(io) = &g.io {
        io.reason.lock().unwrap().clear();
    }
    let r = f(g);
    drain_guest(g);
    r
}

/// The imports a "program" guest may declare. The `__print_*` and `__trap_flush__` rows are
/// bound only until io's step 2 deletes them (`bind_print_until_io_step2`).
const PROGRAM_IMPORTS: &[&str] = &[
    "__io_write__",
    "__io_read__",
    "__io_terminal__",
    "__print_i32__",
    "__print_i64__",
    "__print_f32__",
    "__print_f64__",
    "__print_bool__",
    "__print_char__",
    "__print_str_flush__",
    "__trap_flush__",
];

/// The "program" kind's imports over `io`: `std:io`'s three rows, standard input empty, standard
/// output kept in `io.out` as written, standard error passed through to this process's. Every
/// row but `__io_write__` first drains the guest's window, as the program host's floor does.
fn program_linker(engine: &Engine, io: &Arc<GuestIo>) -> Result<Linker<()>> {
    let mut l: Linker<()> = Linker::new(engine);
    let s = io.clone();
    l.func_wrap(
        "imports",
        "__io_write__",
        move |mut c: Caller<'_, ()>, fd: i32, addr: i32, len: i32| -> i32 {
            let Some(m) = crate::floor::GuestMem::of(c.get_export("memory")) else {
                return -crate::floor_fs::wasi::EBADF;
            };
            let bytes = m
                .read(&c, addr.max(0) as usize, len.max(0) as usize)
                .unwrap_or_default();
            send(&s, fd, &bytes)
        },
    )?;
    let s = io.clone();
    l.func_wrap(
        "imports",
        "__io_read__",
        move |mut c: Caller<'_, ()>, _fd: i32, _addr: i32, _cap: i32| -> i32 {
            drain_caller(&mut c, &s);
            0
        },
    )?;
    let s = io.clone();
    l.func_wrap(
        "imports",
        "__io_terminal__",
        move |mut c: Caller<'_, ()>, _fd: i32| -> i32 {
            drain_caller(&mut c, &s);
            0
        },
    )?;
    bind_print_until_io_step2(&mut l, io)?;
    Ok(l)
}

/// The print family a module `vl build` writes still imports (io's step 2 deletes it, and
/// this arm with it): a trap's reason streams through `__print_char__` to `__trap_flush__` and
/// becomes the `trap`'s message, nothing written; a print answers `link`, naming its row.
fn bind_print_until_io_step2(l: &mut Linker<()>, io: &Arc<GuestIo>) -> Result<()> {
    fn unbound(name: &str) -> Error {
        Error::new(Unbound(format!(
            "the guest called `imports.{name}`, which the \"program\" kind does not bind: \
             a guest writes through std:io"
        )))
    }
    l.func_wrap("imports", "__print_i32__", |_: i32| -> Result<()> {
        Err(unbound("__print_i32__"))
    })?;
    l.func_wrap("imports", "__print_i64__", |_: i64| -> Result<()> {
        Err(unbound("__print_i64__"))
    })?;
    l.func_wrap("imports", "__print_f32__", |_: f32| -> Result<()> {
        Err(unbound("__print_f32__"))
    })?;
    l.func_wrap("imports", "__print_f64__", |_: f64| -> Result<()> {
        Err(unbound("__print_f64__"))
    })?;
    l.func_wrap("imports", "__print_bool__", |_: i32| -> Result<()> {
        Err(unbound("__print_bool__"))
    })?;
    l.func_wrap("imports", "__print_str_flush__", || -> Result<()> {
        Err(unbound("__print_str_flush__"))
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__print_char__", move |b: i32| {
        s.reason.lock().unwrap().push(b as u8);
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__trap_flush__", move |mut c: Caller<'_, ()>| {
        drain_caller(&mut c, &s);
    })?;
    Ok(())
}

/// `bytes` on the guest's stream `fd`: stdout into its buffer as written, stderr to this
/// process's after its stdout is flushed. 0, -errno, or -EBADF for any other stream. Never ends
/// the process: a failed stderr write is the guest's errno.
fn send(io: &GuestIo, fd: i32, bytes: &[u8]) -> i32 {
    use std::io::Write;
    match fd {
        1 => {
            io.out.lock().unwrap().extend_from_slice(bytes);
            0
        }
        2 => {
            let _ = std::io::stdout().flush();
            match std::io::stderr().write_all(bytes) {
                Ok(()) => 0,
                Err(e) => -crate::floor_fs::wasi_errno(&e),
            }
        }
        _ => -crate::floor_fs::wasi::EBADF,
    }
}

/// The calling guest's window, kept for a trap in its start function, then drained.
fn drain_caller(c: &mut Caller<'_, ()>, io: &GuestIo) {
    let Some(w) = crate::floor::io_win(c.get_export("memory"), c.get_export("__vl_io_window__")) else {
        return;
    };
    *io.win.lock().unwrap() = Some(w.clone());
    drain(c, &w, io);
}

/// A "program" guest's window drained, read from its instance.
fn drain_guest(g: &mut Guest) {
    let Some(io) = g.io.clone() else { return };
    let w = crate::floor::io_win(
        g.inst.get_export(&mut g.store, "memory"),
        g.inst.get_export(&mut g.store, "__vl_io_window__"),
    );
    if let Some(w) = w {
        drain(&mut g.store, &w, &io);
    }
}

/// What window `w` holds, decoded and cleared by the program host's own reader, sent on.
fn drain(cx: impl AsContextMut, w: &crate::floor::IoWin, io: &GuestIo) {
    if let Some((stream, bytes)) = crate::floor::io_take(cx, w) {
        let _ = send(io, stream, &bytes);
    }
}

/// The resolved seed's module through the seed's disk cache: the same group as its own sidecars
/// (`seed-<key>-<guest engine tag>.cwasm`), so the seed cache's pruning bounds it.
fn seed_cached(engine: &Engine, bytes: &[u8]) -> Result<Module> {
    let dir = crate::seed::seed_cache_dir();
    let tag = crate::seed::engine_cache_tag(engine);
    let sidecar = dir.as_ref().map(|d| {
        d.join(format!(
            "seed-{}-{tag}.cwasm",
            crate::seed::seed_content_key(bytes)
        ))
    });
    let hit = sidecar.as_ref().is_some_and(|p| p.exists());
    let m = crate::seed::cached_module(engine, sidecar.as_deref(), hit, None, None, || {
        Module::from_binary(engine, bytes)
    })?;
    if let (Some(p), false) = (sidecar.as_ref(), hit) {
        crate::compile_cache::prune_user_cache(p);
    }
    Ok(m)
}
