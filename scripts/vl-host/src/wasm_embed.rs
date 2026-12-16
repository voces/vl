//! `std:wasm`'s guest engine (docs/architecture/proposals/wasm-embed.md). One engine per process
//! runs on its own thread, which alone owns every program's module and instance tables; a floor
//! row is one request to it and one reply, carrying the row's value and its error cell.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use wasmtime::*;

/// The cell's kind bytes: a misuse (std traps with the message), then `WasmErrorKind` in order.
const MISUSE: u8 = 0;
const COMPILE: u8 = 1;
const LINK: u8 = 2;
const TRAP: u8 = 3;
const EXPORT: u8 = 4;
const VALUE: u8 = 5;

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
    Drop(i32),
}

/// What a row answers to the program.
pub(crate) enum Out {
    I32(i32),
    Bytes(Vec<u8>),
}

struct Reply {
    out: Out,
    cell: Vec<u8>,
}

enum Msg {
    Row {
        prog: u64,
        req: Req,
        reply: mpsc::SyncSender<Reply>,
    },
    Forget(u64),
}

/// One program's side of the embedding: its id on the embed thread and the cell `__wasm_error__`
/// reads. Dropped with the program's store, which frees its guests.
pub(crate) struct Program {
    id: u64,
    used: AtomicBool,
    cell: Mutex<Vec<u8>>,
}

impl Program {
    pub(crate) fn new() -> Arc<Program> {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        Arc::new(Program {
            id: NEXT.fetch_add(1, Ordering::Relaxed),
            used: AtomicBool::new(false),
            cell: Mutex::new(Vec::new()),
        })
    }

    /// Runs `req` on the embed thread, waiting for it, and keeps the cell it left.
    pub(crate) fn row(&self, req: Req) -> Result<Out> {
        self.used.store(true, Ordering::Relaxed);
        let (tx, rx) = mpsc::sync_channel(1);
        sender()?
            .send(Msg::Row {
                prog: self.id,
                req,
                reply: tx,
            })
            .map_err(|_| Error::msg("std:wasm: the guest engine's thread has stopped"))?;
        let r = rx
            .recv()
            .map_err(|_| Error::msg("std:wasm: the guest engine's thread has stopped"))?;
        *self.cell.lock().unwrap() = r.cell;
        Ok(r.out)
    }

    /// The outcome of the last row: empty, or a kind byte and the message.
    pub(crate) fn cell(&self) -> Vec<u8> {
        self.cell.lock().unwrap().clone()
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        if self.used.load(Ordering::Relaxed) {
            if let Ok(tx) = sender() {
                let _ = tx.send(Msg::Forget(self.id));
            }
        }
    }
}

/// The embed thread's queue, started on the first row any program sends.
fn sender() -> Result<mpsc::Sender<Msg>> {
    static TX: OnceLock<std::result::Result<Mutex<mpsc::Sender<Msg>>, String>> = OnceLock::new();
    let tx = TX.get_or_init(|| {
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new()
            .name("vl-wasm".to_string())
            .stack_size(EMBED_STACK)
            .spawn(move || serve(rx))
            .map(|_| Mutex::new(tx))
            .map_err(|e| format!("std:wasm: cannot start the guest engine's thread: {e}"))
    });
    match tx {
        Ok(m) => Ok(m.lock().unwrap().clone()),
        Err(e) => bail!("{e}"),
    }
}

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
    crate::pin_seed_isa(&mut cfg)?;
    Engine::new(&cfg)
}

struct Guest {
    store: Store<()>,
    inst: Instance,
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

struct Embed {
    engine: std::result::Result<Engine, String>,
    /// Compiled modules by the SHA-256 of their bytes, for the process.
    cache: HashMap<[u8; 32], Module>,
    /// Each seed this process resolved, whose compile also uses the disk cache: its length, and
    /// its SHA-256 once a module of that length asks.
    seeds: Option<Vec<SeedRef>>,
    progs: HashMap<u64, Tables>,
}

fn serve(rx: mpsc::Receiver<Msg>) {
    let mut e = Embed {
        engine: guest_engine()
            .map_err(|e| format!("std:wasm: cannot build the guest engine: {e:#}")),
        cache: HashMap::new(),
        seeds: None,
        progs: HashMap::new(),
    };
    for msg in rx {
        match msg {
            Msg::Row { prog, req, reply } => {
                let r = e.row(prog, req);
                let _ = reply.send(r);
            }
            Msg::Forget(prog) => {
                e.progs.remove(&prog);
            }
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
        Req::Read { .. } => Out::Bytes(Vec::new()),
        _ => Out::I32(-1),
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

/// `want` `i32` results, or none, for `n` `i32` parameters: the shape a call asks of an export.
fn shape_is(ty: &FuncType, n: usize, results: &[usize]) -> bool {
    ty.params().len() == n
        && ty.params().all(|p| matches!(p, ValType::I32))
        && results.contains(&ty.results().len())
        && ty.results().all(|r| matches!(r, ValType::I32))
}

/// A function type as `(i32, i32) -> i32`.
fn render(ty: &FuncType) -> String {
    let list = |it: &mut dyn Iterator<Item = ValType>| {
        it.map(|t| match t {
            ValType::I32 => "i32".to_string(),
            ValType::I64 => "i64".to_string(),
            ValType::F32 => "f32".to_string(),
            ValType::F64 => "f64".to_string(),
            ValType::V128 => "v128".to_string(),
            ValType::Ref(_) => "ref".to_string(),
        })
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
    fn row(&mut self, prog: u64, req: Req) -> Reply {
        let none = none_of(&req);
        let engine = match &self.engine {
            Ok(e) => e.clone(),
            Err(m) => return fail(MISUSE, m, none),
        };
        match req {
            Req::Compile(bytes) => self.compile(&engine, prog, &bytes),
            Req::Instantiate { module, kind } => self.instantiate(&engine, prog, module, kind),
            Req::Call {
                inst,
                name,
                args,
                want,
            } => match self.guest(prog, inst) {
                Ok(g) => call(g, &name, &i32s(&args), want),
                Err(r) => r.with(none),
            },
            Req::Push { inst, name, text } => match self.guest(prog, inst) {
                Ok(g) => push(g, &name, &text),
                Err(r) => r.with(none),
            },
            Req::Read {
                inst,
                len,
                at,
                args,
            } => match self.guest(prog, inst) {
                Ok(g) => read(g, &len, &at, &i32s(&args)),
                Err(r) => r.with(none),
            },
            Req::Drop(h) => {
                if let Err(r) = self.guest(prog, h) {
                    return r.with(none);
                }
                let t = self.progs.get_mut(&prog).unwrap();
                t.insts.remove(&h);
                t.dropped.insert(h);
                ok(Out::I32(0))
            }
        }
    }

    fn tables(&mut self, prog: u64) -> &mut Tables {
        self.progs.entry(prog).or_insert_with(|| Tables {
            next: 1,
            ..Tables::default()
        })
    }

    /// A fresh handle, or the misuse past `2^31 - 1`.
    fn issue(&mut self, prog: u64) -> std::result::Result<i32, Misuse> {
        let t = self.tables(prog);
        let Ok(h) = i32::try_from(t.next) else {
            return Err(Misuse(
                "std:wasm: this program has made 2^31 - 1 handles, the most it can".to_string(),
            ));
        };
        t.next += 1;
        Ok(h)
    }

    /// The live instance `h` names, or the misuse naming the handle.
    fn guest(&mut self, prog: u64, h: i32) -> std::result::Result<&mut Guest, Misuse> {
        let t = self.tables(prog);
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

    fn compile(&mut self, engine: &Engine, prog: u64, bytes: &[u8]) -> Reply {
        let sha = crate::sha256(bytes);
        let module = match self.cache.get(&sha) {
            Some(m) => m.clone(),
            None => {
                let made = if self.is_seed(bytes, &sha) {
                    seed_cached(engine, bytes)
                } else {
                    Module::from_binary(engine, bytes)
                };
                match made {
                    Ok(m) => {
                        self.cache.insert(sha, m.clone());
                        m
                    }
                    Err(e) => return fail(COMPILE, &first_line(&e), Out::I32(-1)),
                }
            }
        };
        match self.issue(prog) {
            Ok(h) => {
                self.tables(prog).modules.insert(h, module);
                ok(Out::I32(h))
            }
            Err(m) => m.with(Out::I32(-1)),
        }
    }

    /// Whether `bytes` (hashing to `sha`) are a seed this process resolved: the one it compiles
    /// with, or the development tree's plain seed its native form stands for.
    fn is_seed(&mut self, bytes: &[u8], sha: &[u8; 32]) -> bool {
        let seeds = self.seeds.get_or_insert_with(|| {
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
                    crate::CompilerSource::Path(p) => {
                        std::fs::read(p).ok().map(|b| crate::sha256(&b))
                    }
                    crate::CompilerSource::Embedded(b) => Some(crate::sha256(b)),
                };
            }
            if s.sha.as_ref() == Some(sha) {
                return true;
            }
        }
        false
    }

    fn instantiate(&mut self, engine: &Engine, prog: u64, module: i32, kind: i32) -> Reply {
        if kind != 0 {
            return fail(
                MISUSE,
                &format!("std:wasm: import kind {kind} is unknown to this host"),
                Out::I32(-1),
            );
        }
        let t = self.tables(prog);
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
        if let Some(i) = m.imports().next() {
            return fail(
                LINK,
                &format!(
                    "the module imports `{}.{}`, which the \"none\" kind does not bind",
                    i.module(),
                    i.name()
                ),
                Out::I32(-1),
            );
        }
        let mut store = Store::new(engine, ());
        let inst = match Instance::new(&mut store, &m, &[]) {
            Ok(i) => i,
            Err(e) => {
                let kind = if e.downcast_ref::<Trap>().is_some() {
                    TRAP
                } else {
                    LINK
                };
                return fail(kind, &first_line(&e), Out::I32(-1));
            }
        };
        match self.issue(prog) {
            Ok(h) => {
                self.tables(prog).insts.insert(h, Guest { store, inst });
                ok(Out::I32(h))
            }
            Err(m) => m.with(Out::I32(-1)),
        }
    }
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
        Err(e) => fail(TRAP, &first_line(&e), Out::I32(-1)),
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
        Err(e) => fail(TRAP, &first_line(&e), Out::I32(-1)),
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
        return fail(TRAP, &first_line(&e), none());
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
        Err(e) => fail(TRAP, &first_line(&e), none()),
    }
}

/// The resolved seed's module through the seed's disk cache: the same group as its own sidecars
/// (`seed-<key>-<guest engine tag>.cwasm`), so the seed cache's pruning bounds it.
fn seed_cached(engine: &Engine, bytes: &[u8]) -> Result<Module> {
    let dir = crate::seed_cache_dir();
    let tag = crate::engine_cache_tag(engine);
    let sidecar = dir.as_ref().map(|d| {
        d.join(format!(
            "seed-{}-{tag}.cwasm",
            crate::seed_content_key(bytes)
        ))
    });
    let hit = sidecar.as_ref().is_some_and(|p| p.exists());
    let m = crate::cached_module(engine, sidecar.as_deref(), hit, None, None, || {
        Module::from_binary(engine, bytes)
    })?;
    if let (Some(d), Some(p), false) = (dir.as_ref(), sidecar.as_ref(), hit) {
        crate::prune_seed_cache(d, p, 8);
    }
    Ok(m)
}
