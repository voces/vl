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
    let mut cfg = crate::gc_config(Collector::Copying);
    cfg.gc_heap_initial_size(64 << 20);
    cfg.async_stack_size(crate::SEED_WASM_STACK + (1 << 20));
    cfg.max_wasm_stack(crate::SEED_WASM_STACK);
    cfg.wasm_threads(true);
    cfg.shared_memory(true);
    // A failure keeps its first line only, so a trap at the stack cap walks no frames.
    cfg.wasm_backtrace_max_frames(None);
    // `crate::failed_index` reads a trapped start function's instance from it.
    cfg.coredump_on_trap(true);
    crate::pin_seed_isa(&mut cfg)?;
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
/// wrote, the text being streamed through `__print_char__` (a print's string or a trap's reason),
/// and its IO window once a host call has shown it. Only the embed thread touches it; the locks
/// are for the closures' `Send + Sync`.
#[derive(Default)]
struct GuestIo {
    out: Mutex<Vec<u8>>,
    reason: Mutex<Vec<u8>>,
    win: Mutex<Option<crate::IoWin>>,
}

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
    source: crate::CompilerSource,
    sha: Option<[u8; 32]>,
}

fn serve(rx: mpsc::Receiver<Req>, reply: mpsc::Sender<Reply>) {
    let mut t = Tables { next: 1, ..Tables::default() };
    let mut window = HANDOFF_SPIN_US;
    while let Some(req) = handoff(&rx, &mut window) {
        let none = none_of(&req);
        let r = match t.row(req) {
            Ok(out) => Reply { out, cell: Vec::new() },
            Err(Fault(kind, msg)) => Reply { out: none, cell: [&[kind], msg.as_bytes()].concat() },
        };
        if reply.send(r).is_err() {
            return;
        }
    }
}

/// Why a row failed: a kind byte and the message, the program's error cell.
struct Fault(u8, String);

type Row = std::result::Result<Out, Fault>;

/// A misuse: std traps with its message.
fn misuse(msg: String) -> Fault {
    Fault(MISUSE, format!("std:wasm: {msg}"))
}

/// The failure value each row answers beside its cell.
fn none_of(req: &Req) -> Out {
    match req {
        Req::Read { .. } | Req::Recorded(_) | Req::Stdout(_) => Out::Bytes(Vec::new()),
        Req::Global { .. } => Out::I64(0),
        _ => Out::I32(-1),
    }
}

/// A failed guest call's fault: a `trap`, whose message is the reason the guest streamed before
/// trapping when it streamed one.
fn guest_fault(g: &mut Guest, e: &Error) -> Fault {
    if let Some(why) = crate::failed_index(&mut g.store, Some(g.inst), e) {
        return Fault(TRAP, why);
    }
    Fault(TRAP, trap_msg(g.io.as_deref(), e))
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
        None => format!("{e:#}").trim_start_matches("wasm core dump captured: ").to_string(),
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

impl Tables {
    fn row(&mut self, req: Req) -> Row {
        let engine = engine().map_err(|m| Fault(MISUSE, m))?;
        match req {
            Req::Compile(bytes) => self.compile(&engine, &bytes),
            Req::Instantiate { module, kind } => self.instantiate(&engine, module, kind),
            Req::Call { inst, name, args, want } => {
                drained(self.guest(inst)?, |g| call(g, &name, &i32s(&args), want))
            }
            Req::Push { inst, name, text } => drained(self.guest(inst)?, |g| push(g, &name, &text)),
            Req::Read { inst, len, at, args } => {
                drained(self.guest(inst)?, |g| read(g, &len, &at, &i32s(&args)))
            }
            Req::Global { inst, name } => global(self.guest(inst)?, &name),
            Req::Recorded(h) => match &self.guest(h)?.rec {
                Some(rec) => Ok(Out::Bytes(rec.bytes())),
                None => Err(misuse(format!(
                    "instance {h} was not made with the \"recorder\" kind, so it records nothing"
                ))),
            },
            Req::Stdout(h) => match &self.guest(h)?.io {
                Some(io) => Ok(Out::Bytes(io.out.lock().unwrap().clone())),
                None => Err(misuse(format!(
                    "instance {h} was not made with the \"program\" kind, so it keeps no output"
                ))),
            },
            Req::Drop(h) => {
                self.guest(h)?;
                self.insts.remove(&h);
                self.dropped.insert(h);
                Ok(Out::I32(0))
            }
        }
    }

    /// A fresh handle, or the misuse past `2^31 - 1`.
    fn issue(&mut self) -> std::result::Result<i32, Fault> {
        let h = i32::try_from(self.next).map_err(|_| {
            misuse("this program has made 2^31 - 1 handles, the most it can".to_string())
        })?;
        self.next += 1;
        Ok(h)
    }

    /// The live instance `h` names, or the misuse naming the handle.
    fn guest(&mut self, h: i32) -> std::result::Result<&mut Guest, Fault> {
        if self.dropped.contains(&h) {
            return Err(misuse(format!("instance {h} was dropped")));
        }
        if self.modules.contains_key(&h) {
            return Err(misuse(format!("handle {h} is a module, not an instance")));
        }
        let none = || misuse(format!("handle {h} names no instance this program made"));
        self.insts.get_mut(&h).ok_or_else(none)
    }

    fn compile(&mut self, engine: &Engine, bytes: &[u8]) -> Row {
        let sha = crate::sha256(bytes);
        let cached = CACHE.lock().unwrap().get_or_insert_with(HashMap::new).get(&sha).cloned();
        let module = match cached {
            Some(m) => m,
            None => {
                // Compiled outside the lock, so one program's compile never waits on another's.
                // The seed keeps its own disk group; any other module uses the user-module cache.
                let build = || Module::from_binary(engine, bytes);
                let made = if is_seed(bytes, &sha) {
                    crate::keyed_seed_module(engine, &crate::seed_content_key(bytes), build)
                } else {
                    crate::cached_user_module(engine, bytes, build)
                };
                let m = made.map_err(|e| Fault(COMPILE, first_line(&e)))?;
                let mut cache = CACHE.lock().unwrap();
                cache.get_or_insert_with(HashMap::new).entry(sha).or_insert(m).clone()
            }
        };
        let h = self.issue()?;
        self.modules.insert(h, module);
        Ok(Out::I32(h))
    }

    fn instantiate(&mut self, engine: &Engine, module: i32, kind: i32) -> Row {
        let shown = match kind {
            KIND_NONE => "none",
            KIND_RECORDER => "recorder",
            KIND_PROGRAM => "program",
            _ => return Err(misuse(format!("import kind {kind} is unknown to this host"))),
        };
        let Some(m) = self.modules.get(&module) else {
            let instance = self.insts.contains_key(&module) || self.dropped.contains(&module);
            return Err(misuse(if instance {
                format!("handle {module} is an instance, not a module")
            } else {
                format!("handle {module} names no module this program compiled")
            }));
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
            let (from, name) = (i.module(), i.name());
            return Err(Fault(
                LINK,
                format!("the module imports `{from}.{name}`, which the \"{shown}\" kind does not bind{why}"),
            ));
        }
        let mut store = Store::new(engine, ());
        let io = (kind == KIND_PROGRAM).then(|| Arc::new(GuestIo::default()));
        let rec = (kind == KIND_RECORDER).then(|| Arc::new(Recorder::new()));
        let made = match (&io, &rec) {
            (Some(io), _) => program_linker(engine, io).and_then(|l| l.instantiate(&mut store, m)),
            (_, Some(rec)) => {
                let s = rec.clone();
                let f = Func::wrap(&mut store, move |v: i32| s.insert(v));
                let all = vec![Extern::Func(f); m.imports().len()];
                Instance::new(&mut store, m, &all)
            }
            (None, None) => Instance::new(&mut store, m, &[]),
        };
        let inst = made.map_err(|e| {
            // What the start function left in its window goes out (its stdout is lost with the
            // instance; its stderr is passed through).
            if let Some(io) = &io {
                let w = io.win.lock().unwrap().take();
                if let Some(w) = w {
                    drain(&mut store, &w, io);
                }
            }
            if let Some(why) = crate::failed_index(&mut store, None, &e) {
                return Fault(TRAP, why);
            }
            match e.downcast_ref::<Trap>() {
                Some(_) => Fault(TRAP, trap_msg(io.as_deref(), &e)),
                None => Fault(LINK, first_line(&e)),
            }
        })?;
        let mut guest = Guest { store, inst, io, rec };
        drain_guest(&mut guest);
        let h = self.issue()?;
        self.insts.insert(h, guest);
        Ok(Out::I32(h))
    }
}

/// Whether `bytes` (hashing to `sha`) are a seed this process resolved: the one it compiles
/// with, or the development tree's plain seed its native form stands for.
fn is_seed(bytes: &[u8], sha: &[u8; 32]) -> bool {
    let mut guard = SEEDS.lock().unwrap();
    let seeds = guard.get_or_insert_with(|| {
        let mut sources = Vec::new();
        if let Ok(g) = crate::RESOLVED_SEED.lock() {
            sources.extend(g.clone());
        }
        sources.push(crate::resolve_compiler_with_origin(None).0);
        sources
            .into_iter()
            .filter_map(|source| {
                let len = match &source {
                    crate::CompilerSource::Path(p) => std::fs::metadata(p).ok()?.len() as usize,
                    crate::CompilerSource::Embedded(b) => b.len(),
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
                crate::CompilerSource::Path(p) => std::fs::read(p).ok().map(|b| crate::sha256(&b)),
                crate::CompilerSource::Embedded(b) => Some(b.sha256()),
            };
        }
        if s.sha.as_ref() == Some(sha) {
            return true;
        }
    }
    false
}

/// Export `name`, and the name as text.
fn export(g: &mut Guest, name: &[u8]) -> std::result::Result<(Extern, String), Fault> {
    let shown = String::from_utf8_lossy(name).into_owned();
    let found = std::str::from_utf8(name).ok().and_then(|n| g.inst.get_export(&mut g.store, n));
    match found {
        Some(e) => Ok((e, shown)),
        None => Err(Fault(EXPORT, format!("the module has no export `{shown}`"))),
    }
}

/// Export `name` as a function, its type and its name as text.
fn export_fn(g: &mut Guest, name: &[u8]) -> std::result::Result<(Func, FuncType, String), Fault> {
    match export(g, name)? {
        (Extern::Func(f), shown) => Ok((f, f.ty(&g.store), shown)),
        (_, shown) => Err(Fault(EXPORT, format!("export `{shown}` is not a function"))),
    }
}

/// The fault of an export `ty` whose shape is not the one `asked`.
fn wrong_shape(shown: &str, ty: &FuncType, asked: &str) -> Fault {
    Fault(EXPORT, format!("export `{shown}` is {}, not {asked}", render(ty)))
}

fn call(g: &mut Guest, name: &[u8], args: &[i32], want: i32) -> Row {
    let (f, ty, shown) = export_fn(g, name)?;
    let want = usize::from(want == 1);
    if !shape_is(&ty, args.len(), &[want]) {
        let params = vec!["i32"; args.len()].join(", ");
        let result = if want == 1 { "i32" } else { "" };
        return Err(wrong_shape(&shown, &ty, &format!("({params}) -> ({result})")));
    }
    let params: Vec<Val> = args.iter().map(|a| Val::I32(*a)).collect();
    let mut results = vec![Val::I32(0); want];
    f.call(&mut g.store, &params, &mut results).map_err(|e| guest_fault(g, &e))?;
    Ok(Out::I32(results.first().and_then(Val::i32).unwrap_or(0)))
}

fn push(g: &mut Guest, name: &[u8], text: &[u8]) -> Row {
    let (f, ty, shown) = export_fn(g, name)?;
    if !shape_is(&ty, 1, &[0, 1]) {
        return Err(wrong_shape(&shown, &ty, "(i32) -> () or (i32) -> (i32)"));
    }
    let Ok(text) = std::str::from_utf8(text) else {
        return Err(Fault(VALUE, "the text is not UTF-8".to_string()));
    };
    let r = match f.typed::<i32, ()>(&g.store) {
        Ok(t) => text.chars().try_for_each(|c| t.call(&mut g.store, c as i32)),
        Err(_) => f.typed::<i32, i32>(&g.store).and_then(|t| {
            text.chars().try_for_each(|c| t.call(&mut g.store, c as i32).map(|_| ()))
        }),
    };
    r.map_err(|e| guest_fault(g, &e))?;
    Ok(Out::I32(0))
}

fn read(g: &mut Guest, len: &[u8], at: &[u8], args: &[i32]) -> Row {
    let (lf, lty, lname) = export_fn(g, len)?;
    let (af, aty, aname) = export_fn(g, at)?;
    let n = args.len();
    if !shape_is(&lty, n, &[1]) {
        return Err(wrong_shape(&lname, &lty, &format!("a length taking {n} i32(s)")));
    }
    if !shape_is(&aty, n + 1, &[1]) {
        return Err(wrong_shape(&aname, &aty, &format!("a byte taking {} i32(s)", n + 1)));
    }
    let mut params: Vec<Val> = args.iter().map(|a| Val::I32(*a)).collect();
    let mut one = [Val::I32(0)];
    lf.call(&mut g.store, &params, &mut one).map_err(|e| guest_fault(g, &e))?;
    let count = one[0].i32().unwrap_or(-1);
    if !(0..=READ_MAX).contains(&count) {
        let msg = format!("`{lname}` answered {count}, not a length from 0 to 2^30");
        return Err(Fault(VALUE, msg));
    }
    params.push(Val::I32(0));
    // The common arities call through a typed function; the rest through `Func::call`.
    let (t0, t1) = (af.typed::<i32, i32>(&g.store).ok(), af.typed::<(i32, i32), i32>(&g.store).ok());
    let mut out = Vec::with_capacity(count as usize);
    for j in 0..count {
        let b = match (&t0, &t1) {
            (Some(t), _) => t.call(&mut g.store, j),
            (_, Some(t)) => t.call(&mut g.store, (args[0], j)),
            _ => {
                params[n] = Val::I32(j);
                let r = af.call(&mut g.store, &params, &mut one);
                r.map(|()| one[0].i32().unwrap_or(-1))
            }
        };
        let b = b.map_err(|e| guest_fault(g, &e))?;
        out.push(u8::try_from(b).map_err(|_| {
            Fault(VALUE, format!("`{aname}` answered {b} at {j}, not a byte from 0 to 255"))
        })?);
    }
    Ok(Out::Bytes(out))
}

/// Exported global `name`'s value, an `i32` sign-extended.
fn global(g: &mut Guest, name: &[u8]) -> Row {
    let (Extern::Global(gl), shown) = export(g, name)? else {
        let shown = String::from_utf8_lossy(name);
        return Err(Fault(EXPORT, format!("export `{shown}` is not a global")));
    };
    match gl.get(&mut g.store) {
        Val::I32(v) => Ok(Out::I64(i64::from(v))),
        Val::I64(v) => Ok(Out::I64(v)),
        v => {
            let ty = render_ty(&v.ty(&g.store).unwrap_or(ValType::I32));
            Err(Fault(EXPORT, format!("export `{shown}` is a global of type {ty}, not i32 or i64")))
        }
    }
}

/// `f` on `g`, then what a "program" guest left in its IO window sent on. A trap reason a
/// previous call streamed but never flushed is dropped first.
fn drained(g: &mut Guest, f: impl FnOnce(&mut Guest) -> Row) -> Row {
    if let Some(io) = &g.io {
        io.reason.lock().unwrap().clear();
    }
    let r = f(g);
    drain_guest(g);
    r
}

/// The imports a "program" guest may declare.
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
///
/// The print family is on the guest's standard output as `vl run` prints it. A string streams
/// through `__print_char__` and ends at `__print_str_flush__`; a trap's reason streams the same way
/// to `__trap_flush__` and becomes the `trap`'s message, nothing written.
fn program_linker(engine: &Engine, io: &Arc<GuestIo>) -> Result<Linker<()>> {
    let mut l: Linker<()> = Linker::new(engine);
    let s = io.clone();
    l.func_wrap("imports", "__io_write__", move |mut c: Caller<'_, ()>, fd: i32, addr: i32, len: i32| {
        let Some(m) = crate::GuestMem::of(c.get_export("memory")) else {
            return -crate::wasi::EBADF;
        };
        let bytes = m.read(&c, addr.max(0) as usize, len.max(0) as usize).unwrap_or_default();
        send(&s, fd, &bytes)
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__io_read__", move |mut c: Caller<'_, ()>, _: i32, _: i32, _: i32| {
        drain_caller(&mut c, &s);
        0
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__io_terminal__", move |mut c: Caller<'_, ()>, _: i32| {
        drain_caller(&mut c, &s);
        0
    })?;
    let s = io.clone();
    crate::bind_value_prints(&mut l, move |c, text| {
        drain_caller(c, &s);
        let _ = send(&s, 1, format!("{text}\n").as_bytes());
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__print_str_flush__", move |mut c: Caller<'_, ()>| {
        drain_caller(&mut c, &s);
        let mut text = std::mem::take(&mut *s.reason.lock().unwrap());
        text.push(b'\n');
        let _ = send(&s, 1, &text);
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__print_char__", move |b: i32| {
        s.reason.lock().unwrap().push(b as u8);
    })?;
    let s = io.clone();
    l.func_wrap("imports", "__trap_flush__", move |mut c: Caller<'_, ()>| {
        drain_caller(&mut c, &s);
    })?;
    Ok(l)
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
                Err(e) => -crate::wasi_errno(&e),
            }
        }
        _ => -crate::wasi::EBADF,
    }
}

/// The calling guest's window, kept for a trap in its start function, then drained.
fn drain_caller(c: &mut Caller<'_, ()>, io: &GuestIo) {
    let Some(w) = crate::io_win(c.get_export("memory"), c.get_export("__vl_io_window__")) else {
        return;
    };
    *io.win.lock().unwrap() = Some(w.clone());
    drain(c, &w, io);
}

/// A "program" guest's window drained, read from its instance.
fn drain_guest(g: &mut Guest) {
    let Some(io) = g.io.clone() else { return };
    let w = crate::io_win(
        g.inst.get_export(&mut g.store, "memory"),
        g.inst.get_export(&mut g.store, "__vl_io_window__"),
    );
    if let Some(w) = w {
        drain(&mut g.store, &w, &io);
    }
}

/// What window `w` holds, decoded and cleared by the program host's own reader, sent on.
fn drain(cx: impl AsContextMut, w: &crate::IoWin, io: &GuestIo) {
    if let Some((stream, bytes)) = crate::io_take(cx, w) {
        let _ = send(io, stream, &bytes);
    }
}
