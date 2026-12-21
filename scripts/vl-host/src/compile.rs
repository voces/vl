//! One compile through the seed: staging the source and module roots into the guest, the
//! marshalling of strings and bytes across the boundary, arming the compile's switches, reading
//! the emitted module or the refusal back, and naming an invalid module's fault.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use wasmtime::*;
use crate::{
    CommandLine, compile_cache, COMPILE_HEAP_AT_FAULT, EXIT_FAILED, EXIT_USAGE, from_compiler,
    heap_names, INVALID_MODULE, note_compiling, note_trap_site, std_embedded,
};
use crate::compile_cache::by_module_size;
use crate::engine::{copying_seed_engine, report_guest_alloc, report_guest_fuel, resident_bytes};
use crate::optimize::{LOW_MEMORY_BINARYEN, stage_host_arg};
use crate::seed::{
    CompilerSource, load_compiler, read_std_module, report_seed, std_source, StdSource,
};

/// Read one guest string through the per-element `<name>Len(i)` / `<name>At(i, j)` ABI.
///
/// STAGE 2c: the element is a UTF-8 **byte**, not a code point. Every one of the five
/// hand-copied `char::from_u32(at(i, j))` loops this replaces would render a non-ASCII
/// diagnostic as mojibake the moment the guest's `s[j]` changed unit — and §2.6 of the
/// migration map named exactly that: "all five change together or diagnostics render
/// mojibake". They are one function now so they cannot change separately again.
///
/// Lossy by design (`strings-design.md` §Validity, Go-lean): a guest string is bytes that
/// are USUALLY UTF-8, so a malformed run becomes U+FFFD rather than an error.
pub(crate) fn read_guest_str<F>(len: i32, mut at: F) -> Result<String>
where
    F: FnMut(i32) -> Result<i32>,
{
    let mut bytes = Vec::with_capacity(len.max(0) as usize);
    for j in 0..len {
        bytes.push(at(j)? as u8);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// How a refused compile's diagnostics print: `vl check`'s pretty report, or `--concise`'s one
/// line each, styled when the stream takes colour. Set once from the command line; a compile
/// that stores its refusal keys it (`DiagStyle::key`).
#[derive(Clone, Copy)]
pub(crate) struct DiagStyle {
    pub(crate) concise: bool,
    pub(crate) color: bool,
}

static DIAG_STYLE: Mutex<DiagStyle> = Mutex::new(DiagStyle { concise: false, color: false });

impl DiagStyle {
    pub(crate) fn get() -> DiagStyle {
        DIAG_STYLE.lock().map(|s| *s).unwrap_or(DiagStyle { concise: false, color: false })
    }
    pub(crate) fn set(style: DiagStyle) {
        if let Ok(mut s) = DIAG_STYLE.lock() {
            *s = style;
        }
    }
    pub(crate) fn key(self) -> String {
        format!("{}{}", if self.concise { "concise" } else { "pretty" }, if self.color { "+color" } else { "" })
    }
}

/// A refused compile's report, rendered by the compiler's own `vl check` renderer
/// (`diagReportBuild`, compiler/cli.vl) so every command prints one shape.
fn diag_report(inst: &Instance, store: &mut Store<()>, rc: i32) -> Result<String> {
    let style = DiagStyle::get();
    let build = inst.get_typed_func::<(i32, i32, i32), i32>(&mut *store, "diagReportBuild")?;
    build.call(&mut *store, (rc, i32::from(style.concise), i32::from(style.color)))?;
    StrOut::probe(store, inst, "diagReport")?.read(store)
}

/// The reply to a guest's request for module `key`: a `std:` key maps to `<stdDir>/<name>.vl`
/// (slash segments are subdirectories), every other key is a filesystem path read as-is, and
/// `None` is "not found". A [`ROOT_QUERY`] key is answered with that module's project root.
/// Every module the compiler is told about comes through here, so a compile-cache recording
/// on this thread sees each one (`compile_cache::record_read`), its root included.
pub(crate) fn read_module_key(key: &str) -> Option<String> {
    let data = if let Some(path) = key.strip_prefix(ROOT_QUERY) {
        Some(module_root_of(path))
    } else if let Some(path) = key.strip_prefix(DIR_QUERY) {
        dir_listing(path)
    } else {
        match key.strip_prefix("std:") {
            Some(name) => read_std_module(name),
            None => read_utf8(std::path::Path::new(key)),
        }
    };
    compile_cache::record_read(key, data.as_deref());
    data
}

/// The key prefix that asks [`read_module_key`] for a module's project root rather than its
/// source. No path holds a NUL, so it cannot name a file.
pub(crate) const ROOT_QUERY: &str = "\0root:";

/// The key prefix that asks [`read_module_key`] for a directory's listing, in the form
/// [`dir_listing`] returns: `CMD_LIST_DIR` is served through it, so a recording sees it.
pub(crate) const DIR_QUERY: &str = "\0dir:";

/// The entries of directory `path` as `CMD_LIST_DIR` commits them, in `read_dir` order: per
/// entry a `1` (a directory) or `0`, its name, and a NUL. `None` when `path` is not a
/// directory (a file, or missing).
fn dir_listing(path: &str) -> Option<String> {
    let entries = std::fs::read_dir(path).ok()?;
    let mut s = String::new();
    for entry in entries.flatten() {
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        s.push(if is_dir { '1' } else { '0' });
        s.push_str(&entry.file_name().to_string_lossy());
        s.push('\0');
    }
    Some(s)
}

/// The entries that mark a directory as a module's root (modules.md M3.7): a `vl.json` file,
/// which must be empty, or a `.git` file or directory. `lsp/src/vlRoot.ts` (`ROOT_MARKERS`)
/// holds the same list, so the CLI and the editor find one root per module.
const ROOT_SENTINELS: [&str; 2] = ["vl.json", ".git"];

/// `--root=<dir>` from this process's command line, absolute and `/`-separated, or "": the
/// root of a module that has none of its own. Read once, before `--`, for every command.
fn root_flag() -> &'static str {
    static FLAG: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    FLAG.get_or_init(|| {
        let dir = std::env::args()
            .skip(1)
            .take_while(|a| a != "--")
            .filter_map(|a| a.strip_prefix("--root=").map(str::to_string))
            .last()
            .unwrap_or_default();
        if dir.is_empty() {
            return String::new();
        }
        let p = std::path::Path::new(&dir);
        let abs = if p.is_absolute() {
            p.to_path_buf()
        } else {
            std::env::current_dir().map(|c| c.join(p)).unwrap_or_else(|_| p.to_path_buf())
        };
        lexical_normalise(&abs).to_string_lossy().replace('\\', "/")
    })
}

/// Set while `vl run` compiles `-e` or standard input, whose `source.vl` key names no file and
/// so has no root of its own (modules.md M3.7).
pub(crate) static INLINE_ENTRY: AtomicBool = AtomicBool::new(false);

/// `path` with `.` dropped and each `..` taking the segment before it, without touching disk.
fn lexical_normalise(path: &std::path::Path) -> std::path::PathBuf {
    let mut norm = std::path::PathBuf::new();
    for c in path.components() {
        match c {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                norm.pop();
            }
            other => norm.push(other),
        }
    }
    norm
}

/// Whether directory `dir` marks a root: a `.git` entry, or a `vl.json` file. A `vl.json` holding
/// anything but whitespace is refused, as a program is (exit 1), since its fields are not ruled.
fn marks_root(dir: &std::path::Path) -> bool {
    let manifest = dir.join("vl.json");
    if manifest.is_file() {
        let text = std::fs::read_to_string(&manifest).unwrap_or_default();
        if !text.trim().is_empty() {
            eprintln!(
                "[ERROR]: {} marks a project root and must be empty: its fields are not ruled yet",
                manifest.display()
            );
            std::process::exit(EXIT_FAILED);
        }
        return true;
    }
    dir.join(ROOT_SENTINELS[1]).exists()
}

/// The root of module path `key` (modules.md M3.7): the nearest ancestor of its directory that
/// [`marks_root`], else `--root` ([`root_flag`]), absolute, lexically normalised and
/// `/`-separated, or "" when neither gives one. A relative key is taken against the cwd, which
/// the guest is staged with too. The inline source has no ancestor of its own.
fn module_root_of(key: &str) -> String {
    if INLINE_ENTRY.load(Ordering::Relaxed) && key == "source.vl" {
        return root_flag().to_string();
    }
    let path = std::path::Path::new(key);
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        match std::env::current_dir() {
            Ok(c) => c.join(path),
            Err(_) => return String::new(),
        }
    };
    let norm = lexical_normalise(&abs);
    let found = norm.parent().and_then(|d| d.ancestors().find(|a| marks_root(a)));
    match found {
        Some(r) if cfg!(windows) => r.to_string_lossy().replace('\\', "/"),
        Some(r) => r.to_string_lossy().into_owned(),
        None => root_flag().to_string(),
    }
}

/// Stages a module's project root into the guest (`modRootKey`/`modRootDir` and
/// `modRootCommit`, driver.vl), which keys the module's stable id on its path relative to that
/// root (D5760). `probe` is `None` on a seed that predates the channel.
pub(crate) struct RootIn {
    key: StrIn,
    dir: StrIn,
    commit: TypedFunc<(), i32>,
}

impl RootIn {
    pub(crate) fn probe(store: &mut Store<()>, inst: &Instance) -> Option<Self> {
        Some(RootIn {
            key: StrIn::probe(&mut *store, inst, "modRootKey").ok()?,
            dir: StrIn::probe(&mut *store, inst, "modRootDir").ok()?,
            commit: inst
                .get_typed_func::<(), i32>(&mut *store, "modRootCommit")
                .ok()?,
        })
    }

    /// Stages `key`'s root. A `std:` key keys on its name and is skipped.
    pub(crate) fn note(this: &Option<Self>, store: &mut Store<()>, key: &str) -> Result<()> {
        let Some(r) = this else { return Ok(()) };
        if key.starts_with("std:") {
            return Ok(());
        }
        let root = read_module_key(&format!("{ROOT_QUERY}{key}")).unwrap_or_default();
        r.key.send(&mut *store, key)?;
        r.dir.send(&mut *store, &root)?;
        r.commit.call(&mut *store, ())?;
        Ok(())
    }
}

/// Read a file as UTF-8, distinguishing "missing/unreadable" from "present but
/// not UTF-8": the latter gets a stderr note naming the real cause — otherwise
/// it surfaces downstream as a generic "cannot read" / "cannot resolve import"
/// diagnostic pointing the user at the wrong problem.
pub(crate) fn read_utf8(path: &std::path::Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    match String::from_utf8(bytes) {
        Ok(s) => Some(s),
        Err(e) => {
            eprintln!(
                "vl: `{}` is not valid UTF-8 (first invalid byte at offset {}) — treating it as unreadable",
                path.display(),
                e.utf8_error().valid_up_to()
            );
            None
        }
    }
}

/// One string-INPUT channel into the compiler module (`src`, `modKey`, `modSrc`,
/// `cliResult`, …): the required per-code-point `<name>Push(cp)` export, plus two
/// optional BATCHED variants probed from the instance — the same graceful-ABI-
/// fallback idiom as the module fetch loop. A seed exporting
/// them gets the batched path; a seed that predates them falls back to
/// per-code-point pushes, byte-identical in behavior.
///
/// Batched ABI (live since the seed grew `srcLoad`/`modKeyLoad`/`modSrcLoad`/
/// `cliResultLoad` — `compiler/driver.vl`'s `srcLoad` header owns the protocol):
///   `<name>Reserve(n: i32) -> i32` — capacity hint: about to append n more code
///       points (lets the buffer preallocate once instead of growing per push).
///       No seed exports one: VL has no list-capacity primitive, and `.push`'s 2×
///       growth already bounds the copy. Probed anyway — the two halves are
///       INDEPENDENTLY optional, so a seed may offer either, both or neither.
///   the staging memory + `<name>Load(count: i32) -> i32` — append the `count`
///       UTF-32LE code points the host wrote at mem[0..4*count).
///
/// The staging memory is probed as `ioMem` FIRST and then as `memory`. `ioMem` was
/// this ABI's private name, written before VL had linear memory at all; since P0.2
/// (`buffer-design.md` §C5, ruling O4(i)) a module that touches linear memory
/// exports it AUTOMATICALLY under the universal name `memory`, and there is no way
/// for a `.vl` file to name it anything else — nor should there be, since a
/// bespoke export name for the compiler's own memory would be language surface
/// invented for one consumer. So `memory` is the name that actually arrives and
/// `ioMem` is kept as the first probe: it costs one failed lookup at startup and
/// keeps the door open for a module that ever does dedicate a second memory to
/// staging. Widening a probe is back-compatible in BOTH directions — an old seed
/// exports neither and falls back, and an old host finds neither on a new seed and
/// falls back too (see the fallback-composition proofs in `perf-program.md` §6).
pub(crate) struct StrIn {
    push: TypedFunc<i32, i32>,
    reserve: Option<TypedFunc<i32, i32>>,
    bulk: Option<(Memory, TypedFunc<i32, i32>)>,
}

impl StrIn {
    /// Errors only when the required `<name>Push` export is missing/mistyped, so
    /// callers gate on it exactly as they gated on `get_typed_func` before.
    pub(crate) fn probe(store: &mut Store<()>, inst: &Instance, name: &str) -> Result<Self> {
        let push = inst.get_typed_func::<i32, i32>(&mut *store, &format!("{name}Push"))?;
        let reserve = inst
            .get_typed_func::<i32, i32>(&mut *store, &format!("{name}Reserve"))
            .ok();
        let mem = io_mem(&mut *store, inst);
        let bulk = mem.zip(
            inst.get_typed_func::<i32, i32>(&mut *store, &format!("{name}Load"))
                .ok(),
        );
        Ok(StrIn {
            push,
            reserve,
            bulk,
        })
    }

    /// Send one whole string: reserve hint (when offered), then memory-staged
    /// chunks (when offered), else one `Push` call per code point.
    pub(crate) fn send(&self, store: &mut Store<()>, s: &str) -> Result<()> {
        if self.reserve.is_some() || self.bulk.is_some() {
            let n = s.chars().count();
            if let Some(reserve) = &self.reserve {
                reserve.call(&mut *store, n as i32)?;
            }
            if let Some((mem, load)) = &self.bulk {
                let cap = mem.data_size(&mut *store) / 4;
                if cap > 0 {
                    let mut chars = s.chars().peekable();
                    let mut bytes: Vec<u8> = Vec::with_capacity(cap.min(n) * 4);
                    while chars.peek().is_some() {
                        bytes.clear();
                        for ch in chars.by_ref().take(cap) {
                            bytes.extend_from_slice(&(ch as u32).to_le_bytes());
                        }
                        mem.write(&mut *store, 0, &bytes)?;
                        load.call(&mut *store, (bytes.len() / 4) as i32)?;
                    }
                    return Ok(());
                }
            }
        }
        for ch in s.chars() {
            self.push.call(&mut *store, ch as i32)?;
        }
        Ok(())
    }
}

/// The module's staging window for BOTH directions of the bulk ABI: `ioMem` first,
/// then `memory`. See `StrIn`'s header for why the second name is the one that
/// actually arrives and why the first is kept.
pub(crate) fn io_mem(store: &mut Store<()>, inst: &Instance) -> Option<Memory> {
    inst.get_memory(&mut *store, "ioMem")
        .or_else(|| inst.get_memory(&mut *store, "memory"))
}

/// One BYTE-output channel out of the compiler module (`rbyte` — the emitted wasm):
/// the required `<name>Len()` / `<name>At(i)` accessor pair, plus the optional bulk
/// `<name>Store(off, count)` probed from the instance. It is the exact mirror of
/// `StrIn`, and the same graceful-ABI-fallback idiom: a seed exporting `Store` gets
/// the bulk path, a seed that predates it falls back to one call per byte,
/// byte-identical in behaviour.
///
/// Bulk ABI (`compiler/driver.vl`'s `rbyteStore` header owns the protocol): the
/// guest packs `written` bytes FOUR PER i32 WORD, little-endian, at byte 0 of the
/// staging memory and returns `written`; the host copies `mem[0..written)` straight
/// out. Chunk = the whole window (65,536 bytes), so a ~1.1 MB self-compile reads
/// back in 17 calls instead of 1,112,716.
///
/// A `Store` that returns 0, a negative, or more than it was asked for is a
/// PROTOCOL VIOLATION and fails the read. It is deliberately not "fall back and
/// carry on": re-asking from the same offset is an infinite loop, and a hang is a
/// witness that breaks every comparator downstream of it (`perf-program.md` §6.7).
pub(crate) struct BytesOut {
    name: String,
    len: TypedFunc<(), i32>,
    at: TypedFunc<i32, i32>,
    bulk: Option<(Memory, TypedFunc<(i32, i32), i32>)>,
}

impl BytesOut {
    /// Errors only when the required `<name>Len`/`<name>At` exports are missing or
    /// mistyped, so callers gate on them exactly as they gated on `get_typed_func`.
    pub(crate) fn probe(store: &mut Store<()>, inst: &Instance, name: &str) -> Result<Self> {
        let len = inst.get_typed_func::<(), i32>(&mut *store, &format!("{name}Len"))?;
        let at = inst.get_typed_func::<i32, i32>(&mut *store, &format!("{name}At"))?;
        let bulk = io_mem(&mut *store, inst).zip(
            inst.get_typed_func::<(i32, i32), i32>(&mut *store, &format!("{name}Store"))
                .ok(),
        );
        Ok(BytesOut {
            name: name.to_string(),
            len,
            at,
            bulk,
        })
    }

    pub(crate) fn read(&self, store: &mut Store<()>) -> Result<Vec<u8>> {
        let n = self.len.call(&mut *store, ())?.max(0);
        let mut out: Vec<u8> = Vec::with_capacity(n as usize);
        if let Some((mem, store_fn)) = &self.bulk {
            let cap = mem.data_size(&mut *store);
            if cap > 0 {
                let mut off = 0i32;
                while off < n {
                    let want = ((n - off) as usize).min(cap) as i32;
                    let got = store_fn.call(&mut *store, (off, want))?;
                    if got <= 0 || got > want {
                        bail!(
                            "{}Store({off}, {want}) returned {got} — bulk read-back ABI violation",
                            self.name
                        );
                    }
                    out.extend_from_slice(&mem.data(&*store)[..got as usize]);
                    off += got;
                }
                return Ok(out);
            }
        }
        for i in 0..n {
            out.push(self.at.call(&mut *store, i)? as u8);
        }
        Ok(out)
    }
}

/// One STRING-output channel out of the compiler module (`cliCmdData`, `cliCmdPath`,
/// …): the `<name>Len()` / `<name>At(j)` code-point accessor pair plus the optional
/// bulk `<name>Store(off, count)`, which writes `written` UTF-32LE code points at
/// byte 0 of the staging memory. Same protocol and same failure rule as `BytesOut`;
/// the chunk is `memory_size / 4` code points because the element is already a word.
///
/// `cliCmdPath` deliberately has NO `Store` twin in the compiler, so the fallback
/// arm here is not a museum piece for old seeds — it runs on every `vl check`.
pub(crate) struct StrOut {
    name: String,
    len: TypedFunc<(), i32>,
    at: TypedFunc<i32, i32>,
    bulk: Option<(Memory, TypedFunc<(i32, i32), i32>)>,
}

impl StrOut {
    pub(crate) fn probe(store: &mut Store<()>, inst: &Instance, name: &str) -> Result<Self> {
        let len = inst.get_typed_func::<(), i32>(&mut *store, &format!("{name}Len"))?;
        let at = inst.get_typed_func::<i32, i32>(&mut *store, &format!("{name}At"))?;
        let bulk = io_mem(&mut *store, inst).zip(
            inst.get_typed_func::<(i32, i32), i32>(&mut *store, &format!("{name}Store"))
                .ok(),
        );
        Ok(StrOut {
            name: name.to_string(),
            len,
            at,
            bulk,
        })
    }

    /// STAGE 2c: the payload is UTF-8 **bytes**, so the bulk window carries FOUR elements
    /// per i32 word instead of one, and the host's copy is a `memcpy` of exactly the bytes
    /// it wants rather than a strided gather that rebuilt each code point from four. That
    /// is the same packing `rbyteStore` has always used on the wasm read-back channel —
    /// §2.6 predicted the two would converge the moment the element became a byte, and this
    /// is that convergence: the guest halves are now the same loop.
    pub(crate) fn read(&self, store: &mut Store<()>) -> Result<String> {
        let n = self.len.call(&mut *store, ())?.max(0);
        let mut bytes = Vec::with_capacity(n as usize);
        if let Some((mem, store_fn)) = &self.bulk {
            let cap = mem.data_size(&mut *store);
            if cap > 0 {
                let mut off = 0i32;
                while off < n {
                    let want = ((n - off) as usize).min(cap) as i32;
                    let got = store_fn.call(&mut *store, (off, want))?;
                    if got <= 0 || got > want {
                        bail!(
                            "{}Store({off}, {want}) returned {got} — bulk read-back ABI violation",
                            self.name
                        );
                    }
                    bytes.extend_from_slice(&mem.data(&*store)[..got as usize]);
                    off += got;
                }
                return Ok(String::from_utf8_lossy(&bytes).into_owned());
            }
        }
        for j in 0..n {
            bytes.push(self.at.call(&mut *store, j)? as u8);
        }
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

/// Stage `source` (as `source_path`) into a freshly-loaded compiler instance: run
/// the module fetch loop when it has imports, then `srcReset` + `srcPush`. Leaves
/// the instance ready for a `checkSrc` / `compileSrc` / `lintSrc` call. Used by
/// `compile_vl_located` (build/run); `check` drives its own module fetch from VL via the
/// True when `source` spells `.name(` (blanks allowed around the name) for a `name` in
/// [`std_embedded::HOME_METHODS`]: the call may reach `std:array` or `std:str` with no import
/// (E11.4 step 3), so the module fetch loop is armed. A superset of the driver's token scan;
/// mirror of `cliHasHomeMethod` (`compiler/cli_util.vl`); graded by
/// `tests/vl/module_gate.test.vl`.
fn has_home_method(source: &str) -> bool {
    let b = source.as_bytes();
    let n = b.len();
    let blank = |c: u8| matches!(c, b' ' | b'\t' | b'\n' | b'\r');
    let ident = |c: u8| c.is_ascii_alphanumeric() || c == b'_';
    let mut i = 0;
    while i < n {
        if b[i] == b'.' {
            let mut j = i + 1;
            while j < n && blank(b[j]) {
                j += 1;
            }
            let st = j;
            while j < n && ident(b[j]) {
                j += 1;
            }
            if j > st {
                let name = &source[st..j];
                while j < n && blank(b[j]) {
                    j += 1;
                }
                if j < n && b[j] == b'(' && std_embedded::HOME_METHODS.contains(&name) {
                    return true;
                }
            }
        }
        i += 1;
    }
    false
}

/// True when `source` holds a backtick template literal that has a `${…}` hole.
///
/// Skips `//` comments and `"…"` / `'…'` literals so a backtick written in prose
/// — the common case in this repo's own sources — never arms the module fetch
/// loop. A hole-less `` `plain` `` needs no `std:fmt` renderer and is left on the
/// single-source path. Byte-oriented: every character it tests is ASCII, and a
/// multi-byte UTF-8 sequence's continuation bytes are all >= 0x80.
fn has_template_hole(source: &str) -> bool {
    let b = source.as_bytes();
    let n = b.len();
    let mut i = 0;
    while i < n {
        match b[i] {
            b'/' if i + 1 < n && b[i + 1] == b'/' => {
                while i < n && b[i] != b'\n' {
                    i += 1;
                }
            }
            q @ (b'"' | b'\'') => {
                // `"` interpolates, `'` does not: a char literal is one code
                // point and could not hold a hole.
                let holes = q == b'"';
                i += 1;
                while i < n && b[i] != q {
                    if b[i] == b'\\' {
                        if holes && i + 1 < n && b[i + 1] == b'{' {
                            return true;
                        }
                        i += 1;
                    }
                    i += 1;
                }
                i += 1;
            }
            b'`' => {
                i += 1;
                while i < n && b[i] != b'`' {
                    if b[i] == b'\\' {
                        if i + 1 < n && b[i + 1] == b'{' {
                            return true;
                        }
                        i += 1;
                    }
                    i += 1;
                }
                i += 1;
            }
            _ => i += 1,
        }
    }
    false
}

/// Stage the two process-wide facts `lintScopeKeyOf` (driver.vl) needs to judge a
/// RELATIVE path safely: the VL checkout `std_source()` resolves `std:` from
/// (`vlRootPush`/`vlRootCommit`), and this process's cwd (`cwdPush`/`cwdCommit`) —
/// what a relative CLI argument resolves against, without which `cd /tmp/proj &&
/// vl check std/evil.vl` passed as std by spelling alone (D2355 review round 2).
/// Shared by `cli_pump` (fmt/check/test) and `stage_program` (build/run), so the
/// three commands agree. An older seed lacks these exports; `.ok()` then leaves
/// every such rule declining, same as before them.
pub(crate) fn stage_vl_root_and_cwd(store: &mut Store<()>, inst: &Instance) -> Result<()> {
    let (root, cwd) = staged_root_and_cwd();
    if let (Ok(root_push), Ok(root_commit)) = (
        inst.get_typed_func::<i32, i32>(&mut *store, "vlRootPush"),
        inst.get_typed_func::<(), i32>(&mut *store, "vlRootCommit"),
    ) {
        for ch in root.chars() {
            root_push.call(&mut *store, ch as i32)?;
        }
        root_commit.call(&mut *store, ())?;
    }
    if let (Ok(cwd_push), Ok(cwd_commit)) = (
        inst.get_typed_func::<i32, i32>(&mut *store, "cwdPush"),
        inst.get_typed_func::<(), i32>(&mut *store, "cwdCommit"),
    ) {
        for ch in cwd.chars() {
            cwd_push.call(&mut *store, ch as i32)?;
        }
        cwd_commit.call(&mut *store, ())?;
    }
    Ok(())
}

/// The two strings `stage_vl_root_and_cwd` stages, computed apart from the staging so the
/// compile cache keys exactly what the guest would be told. Empty when there is none.
pub(crate) fn staged_root_and_cwd() -> (String, String) {
    let root = match std_source() {
        (StdSource::Dir(d), _) => d.parent().map(|r| r.to_string_lossy().into_owned()),
        _ => None,
    };
    let cwd = std::env::current_dir()
        .ok()
        .map(|c| c.to_string_lossy().into_owned());
    // The guest compares `/`-separated keys (`checkOriginKeyOf`), so Windows paths are
    // staged with forward slashes, as `stage_program` stages the entry path.
    let slash = |s: String| {
        if cfg!(windows) {
            s.replace('\\', "/")
        } else {
            s
        }
    };
    (
        slash(root.unwrap_or_default()),
        slash(cwd.unwrap_or_default()),
    )
}

/// command-queue pump.
pub(crate) fn stage_program(
    store: &mut Store<()>,
    inst: &Instance,
    source: &str,
    source_path: &str,
) -> Result<()> {
    // Module keys are `/`-separated: the compiler joins a relative import onto the entry key
    // by splitting at `/`, so a Windows `compiler\entry.vl` would find no directory.
    let slashed;
    let source_path = if cfg!(windows) && source_path.contains('\\') {
        slashed = source_path.replace('\\', "/");
        slashed.as_str()
    } else {
        source_path
    };
    let src_reset = inst.get_typed_func::<(), i32>(&mut *store, "srcReset")?;
    let src_in = StrIn::probe(store, inst, "src")?;
    stage_vl_root_and_cwd(store, inst)?;
    // `checkMemSharedOrigin` (D2355) needs the RAW entry path even when `source`
    // has no imports at all, in which case the module commit below never runs —
    // staged unconditionally so `vl build`/`vl run` agree with `vl check`.
    if let (Ok(cep_push), Ok(cep_commit)) = (
        inst.get_typed_func::<i32, i32>(&mut *store, "checkEntryPathPush"),
        inst.get_typed_func::<(), i32>(&mut *store, "checkEntryPathCommit"),
    ) {
        for ch in source_path.chars() {
            cep_push.call(&mut *store, ch as i32)?;
        }
        cep_commit.call(&mut *store, ())?;
    }

    // Multi-file module resolution (H3): when the source has a line-leading
    // `import {` (the host CLI's cheap textual gate — an import-free file keeps
    // the single-source path byte-identical) AND the compiler module exposes the
    // module-table exports (older seeds: fall back to today's behavior), run the
    // FETCH LOOP — commit the entry, then read + commit whatever resolved keys
    // the compiler still needs, until the graph is closed. Module keys are
    // `/`-separated paths relative to whatever the entry path was, so the host
    // just reads them; a missing file commits `found = 0` (the unresolvable
    // diagnostic fires inside the wasm instead of an infinite re-request).
    // A re-export (`export { … } from "…"`) is a module dependency too, so it must
    // also arm the fetch loop — gate on a leading `import {` OR `export {`.
    // AN INTERPOLATION HOLE `\{…}` also arms it — in EITHER quoted form, a
    // `"…"` string or a `` `…` `` template: the hole desugars to a call into
    // `std:fmt`, which the compiler can only reach through this loop. Its scan
    // is real rather than `contains('`')` because a backtick in a `//` comment
    // is ordinary (2,409 corpus files carry one) and must not move a program off
    // the single-source path.
    //
    // This gate, `has_template_hole` and `has_home_method` are a mirror of
    // `cliNeedsModules` (compiler/cli_util.vl); graded by tests/vl/module_gate.test.vl.
    // A host that does not arm the loop leaves the guest asking for a module nobody
    // fetches, and the symptom is silence rather than an error.
    let has_imports = source.lines().any(|l| {
        let t = l.trim_start();
        let imp = t
            .strip_prefix("import")
            .map(|rest| rest.trim_start().starts_with('{'))
            .unwrap_or(false);
        let reexp = t
            .strip_prefix("export")
            .map(|rest| rest.trim_start().starts_with('{'))
            .unwrap_or(false);
        imp || reexp
    }) || has_template_hole(source)
        || has_home_method(source);
    // Set when the module fetch loop stages the program: `compileSrc`/`checkSrc`
    // then run the module pipeline off the module table and never read the
    // single-source buffer, so pushing the entry source AGAIN through the
    // per-code-point boundary would only double the staging cost.
    let mut staged_via_modules = false;
    if has_imports {
        if let (
            Ok(mod_reset),
            Ok(key_in),
            Ok(msrc_in),
            Ok(commit),
            Ok(pend_n),
            Ok(pend_len),
            Ok(pend_at),
        ) = (
            inst.get_typed_func::<(), i32>(&mut *store, "modReset"),
            StrIn::probe(&mut *store, inst, "modKey"),
            StrIn::probe(&mut *store, inst, "modSrc"),
            inst.get_typed_func::<i32, i32>(&mut *store, "modCommit"),
            inst.get_typed_func::<(), i32>(&mut *store, "modPendingCount"),
            inst.get_typed_func::<i32, i32>(&mut *store, "modPendingLen"),
            inst.get_typed_func::<(i32, i32), i32>(&mut *store, "modPendingAt"),
        ) {
            let root_in = RootIn::probe(&mut *store, inst);
            let commit_module =
                |store: &mut Store<()>, key: &str, src: Option<&str>| -> Result<()> {
                    RootIn::note(&root_in, store, key)?;
                    key_in.send(store, key)?;
                    if let Some(s) = src {
                        msrc_in.send(store, s)?;
                    }
                    commit.call(&mut *store, if src.is_some() { 1 } else { 0 })?;
                    Ok(())
                };
            mod_reset.call(&mut *store, ())?;
            commit_module(store, source_path, Some(source))?;
            loop {
                let n = pend_n.call(&mut *store, ())?;
                if n == 0 {
                    break;
                }
                // Snapshot the pending keys first — committing mutates the list.
                let mut keys = Vec::with_capacity(n as usize);
                for i in 0..n {
                    let len = pend_len.call(&mut *store, i)?;
                    let key = read_guest_str(len, |j| Ok(pend_at.call(&mut *store, (i, j))?))?;
                    keys.push(key);
                }
                for key in keys {
                    // A missing file commits `found = 0` (the compiler's
                    // Cannot-resolve diagnostic fires, never the host).
                    let src = read_module_key(&key);
                    commit_module(store, &key, src.as_deref())?;
                }
            }
            staged_via_modules = true;
        }
    }

    if !staged_via_modules {
        src_reset.call(&mut *store, ())?;
        src_in.send(store, source)?;
    }
    Ok(())
}

/// Coarse phase timer, active only when `$VL_PROFILE` is set. Prints
/// `[profile] <label>: <ms>` to stderr so the self-compile pipeline can be
/// attributed (load/deserialize vs staging vs compile vs readback) without perf.
macro_rules! phase {
    ($label:expr, $body:expr) => {{
        let profiling = std::env::var_os("VL_PROFILE").is_some();
        let t0 = profiling.then(std::time::Instant::now);
        let r = $body;
        if let Some(t0) = t0 {
            eprintln!("[profile] {}: {} ms", $label, t0.elapsed().as_millis());
        }
        r
    }};
}
pub(crate) use phase;

/// How a `vl build` module links into its host: `--import-memory` and the `std:buffer`
/// heap window. The default is the shape every other path emits — a defined memory and
/// the historical window — so only `build_cmd` ever passes anything else.
#[derive(Clone, Copy, Default, Debug)]
pub(crate) struct LinkOpts {
    pub(crate) import_memory: bool,
    /// `--shared-memory=<pages>`: the memory's declared max, which makes it shared.
    pub(crate) shared_pages: Option<i32>,
    /// `--initial-memory=<size>` / `--max-memory=<size>`, in pages (D3560).
    initial_pages: Option<i32>,
    max_pages: Option<i32>,
    /// `(base, limit)`, validated by the seed's parse (`compiler/cli_args.vl`).
    pub(crate) heap: Option<(i32, i32)>,
    /// `--low-memory-unused[=<bytes>]`: no access reaches below this address (`None`: no promise).
    low_memory: Option<i32>,
    /// `-O` / `-O3`: the seed emits the shapes binaryen scalarises (an inline map store) rather
    /// than the smaller out-of-line ones a plain build gets.
    pub(crate) optimizing: bool,
    /// `--test-emit-refusal`: test harness only, the seed refuses a call to its test hooks.
    test_emit_refusal: bool,
    /// `$VL_NO_HOST_IMPORTS=1`: the module may import nothing (the compiler seed's own build), and
    /// the seed refuses the construct that demands an import.
    no_host_imports: bool,
}

impl LinkOpts {
    /// The memory and heap fields of a parsed `vl run` or `vl build` command line.
    pub(crate) fn of(cl: &CommandLine) -> LinkOpts {
        let heap = cl.num("heap-base").zip(cl.num("heap-limit"));
        LinkOpts {
            import_memory: cl.has("import-memory"),
            shared_pages: cl.num("shared"),
            initial_pages: cl.num("initial"),
            max_pages: cl.num("max"),
            heap,
            low_memory: cl.num("low-memory"),
            optimizing: cl.has("opt"),
            test_emit_refusal: cl.has("test-emit-refusal"),
            no_host_imports: std::env::var("VL_NO_HOST_IMPORTS").is_ok_and(|v| v == "1"),
        }
    }
}

/// The refusal for a link flag the seed has no setter for.
pub(crate) fn stale_seed_for(flag: &str, export: &str) -> Error {
    Error::msg(format!(
        "this compiler seed predates `{flag}` (no `{export}` export) — refresh it \
         (`scripts/refresh-compiler.sh`) or drop the flag"
    ))
}

/// The default `std:buffer` window's base, as the compiler holds it (`gHeapBase`).
pub(crate) const HEAP_BASE_DEFAULT: i64 = 1024;

/// A `vl build` refusal that depends on the compiled module, exit 2.
pub(crate) fn usage_exit(msg: &str) -> ! {
    eprintln!("vl build: {msg}");
    eprintln!("    see `vl help build`");
    std::process::exit(EXIT_USAGE);
}

/// Which `--names` custom sections a compile asks the seed for.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Names {
    Off,
    /// The name section and `vl-src`.
    Full,
    /// The name section alone: an `-O`/`-O3` build strips `vl-src` before binaryen, so
    /// the seed need not build it (D2311).
    NoSrcMap,
}

/// Load the seed, stage `source`, call `entry`, and hand the emitted bytes back
/// ALONGSIDE the live compiler instance, so a failure that happens after the compile
/// - the engine refusing the emitted module - can still ask it where the offending
/// bytes came from (`locate_invalid_module`, D1578).
///
/// ZERO COST ON THE HAPPY PATH, which is why it exists rather than a pre-validate:
/// nothing is read out of the guest unless the module is already known not to load.
///
/// `$VL_PROFILE_GUEST` rides in `load_compiler`, which arms the store this call runs
/// on; `engine` has to have come from `seed_engine` or the sampler never fires.
/// A program the compiler refused: the parse, type or emit error it reported, and the notes
/// printed before it. Both are functions of the compile's inputs, so the compile cache stores
/// them (`pack_compile`) and a hit prints them again and exits as the cold run did.
pub(crate) struct Refused {
    pub(crate) text: String,
    pub(crate) notes: Vec<String>,
}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.text)
    }
}

impl std::fmt::Debug for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.text)
    }
}

impl std::error::Error for Refused {}

/// The refusal `e` is when nothing wraps it: printed as its report, stored by the compile cache.
pub(crate) fn bare_refusal(e: &Error) -> Option<&Refused> {
    (e.chain().count() == 1).then(|| e.downcast_ref::<Refused>()).flatten()
}

/// A compile's result as a compile-cache blob: `0` and the module when `valid` accepts it,
/// or `1`, the notes and the text of a bare `Refused`. Anything else is `None`: a trap, an
/// invalid module, a refusal with context around it, or one printed with a backtrace.
pub(crate) fn pack_compile<X>(r: &Result<(Vec<u8>, X)>, valid: impl Fn(&[u8]) -> bool) -> Option<Vec<u8>> {
    match r {
        Ok((bytes, _)) => valid(bytes).then(|| [&[0u8][..], bytes].concat()),
        Err(e) => {
            if compile_cache::backtraces_on() {
                return None;
            }
            let refused = bare_refusal(e)?;
            let mut v = vec![1u8];
            v.extend_from_slice(&(refused.notes.len() as u64).to_le_bytes());
            for s in refused.notes.iter().chain([&refused.text]) {
                v.extend_from_slice(&(s.len() as u64).to_le_bytes());
                v.extend_from_slice(s.as_bytes());
            }
            Some(v)
        }
    }
}

/// `pack_compile`'s inverse, as a hit's result: a refusal prints its notes, as the cold
/// compile did, and returns the same error. A blob it did not write exits 71.
pub(crate) fn unpack_compile<X>(blob: Vec<u8>) -> Result<(Vec<u8>, Option<X>)> {
    fn strings(b: &[u8]) -> Option<Vec<String>> {
        let n = usize::try_from(u64::from_le_bytes(b.get(..8)?.try_into().ok()?)).ok()?;
        let mut at = 8;
        let mut out = Vec::new();
        for _ in 0..=n {
            let len = usize::try_from(u64::from_le_bytes(b.get(at..at + 8)?.try_into().ok()?)).ok()?;
            let s = b.get(at + 8..(at + 8).checked_add(len)?)?;
            out.push(String::from_utf8(s.to_vec()).ok()?);
            at += 8 + len;
        }
        (at == b.len()).then_some(out)
    }
    match blob.first() {
        Some(0) => Ok((blob[1..].to_vec(), None)),
        Some(1) => match strings(&blob[1..]) {
            Some(mut notes) => {
                let text = notes.pop().unwrap_or_default();
                for note in &notes {
                    eprintln!("{note}");
                }
                Err(Error::new(Refused { text, notes }))
            }
            None => malformed_cached_result(),
        },
        _ => malformed_cached_result(),
    }
}

pub(crate) fn malformed_cached_result() -> ! {
    eprintln!("vl: compile cache: a malformed cached result");
    std::process::exit(compile_cache::EXIT_CACHE_MISMATCH);
}

pub(crate) fn compile_vl_located(
    engine: &Engine,
    compiler: &CompilerSource,
    source: &str,
    source_path: &str,
    entry: &str,
    emit_names: Names,
    link: LinkOpts,
) -> Result<(Vec<u8>, Option<(Store<()>, Instance)>)> {
    let (mut store, inst) = phase!("load_compiler", load_compiler(engine, compiler))?;
    let compiled = compile_vl_instance(
        &mut store,
        &inst,
        source,
        source_path,
        entry,
        emit_names,
        link,
    );
    // A claim whose build or lowering met a refusal declined, so the compile refused: the note
    // names the claim beside the refusal.
    let bytes = match compiled {
        Err(refusal) => {
            let notes: Vec<String> = invalid_claims(&mut store, &inst, 0)
                .map(|t| t.lines().map(str::to_string).collect())
                .unwrap_or_default();
            for note in &notes {
                eprintln!("{note}");
            }
            return Err(match refusal.downcast::<Refused>() {
                Ok(r) => Error::new(Refused { notes, ..r }),
                Err(e) => e,
            });
        }
        Ok(b) => b,
    };
    // A declined claim fails the compile, so a recorded refusal beside a module is a compiler bug.
    if let Some(bug) = invalid_claims(&mut store, &inst, 1) {
        INVALID_MODULE.store(true, Ordering::Relaxed);
        return Err(Error::msg(bug));
    }
    // A module the engine refuses is the compiler's bug: rc 70, naming the function and line.
    if claims_taken(&inst, &mut store) {
        if let Err(e) = by_module_size(bytes.len(), || Module::validate(engine, &bytes)) {
            return Err(invalid_module(&format!("{e:?}"), Some((store, inst)), source_path, Some(&bytes), true));
        }
    }
    Ok((bytes, Some((store, inst))))
}

/// Is `text` the engine refusing a MODULE (rather than a program failing at run time)?
/// Keyed on the two host paths that produce it - `Module::new`'s translation error and
/// `validate_written_module`'s context - never on the validator's own sentence, which
/// says nothing about which module it was reading.
fn is_invalid_module(text: &str) -> bool {
    text.contains("Invalid input WebAssembly code")
        || text.contains("is not a valid WebAssembly module")
}

/// `sentence` with the heap types it elides named (`heap_names::explain`), asking the
/// compiler instance that emitted `bytes` for each type's VL name. A seed without the
/// `emitTypeLabel*` exports still gets the indices and shapes.
pub(crate) fn name_heap_types(
    bytes: &[u8],
    sentence: &str,
    store: &mut Store<()>,
    inst: &Instance,
) -> Option<String> {
    let len = inst
        .get_typed_func::<i32, i32>(&mut *store, "emitTypeLabelLen")
        .ok();
    let at = inst
        .get_typed_func::<(i32, i32), i32>(&mut *store, "emitTypeLabelAt")
        .ok();
    heap_names::explain(bytes, sentence, &mut |idx| match (&len, &at) {
        (Some(len), Some(at)) => {
            let n = len.call(&mut *store, idx as i32).unwrap_or(0);
            read_guest_str(n, |j| at.call(&mut *store, (idx as i32, j))).unwrap_or_default()
        }
        _ => String::new(),
    })
}

/// D1578 - turn "the engine refused the module at offset 188" into a diagnostic that
/// names the FUNCTION and the line of its declaration, and mark the failure a vl BUG so
/// it exits 70. Any other error passes through untouched.
///
/// `session` is the compiler instance the module came out of; without it (an older seed,
/// or the profiler rung) the sentence keeps the engine's text and loses only the
/// position - which is what every such failure printed before this row.
pub(crate) fn locate_invalid_module(
    err: Error,
    session: Option<(Store<()>, Instance)>,
    entry: &str,
    bytes: Option<&[u8]>,
    emitted: bool,
) -> Error {
    let text = format!("{err:?}");
    if !is_invalid_module(&text) {
        return err;
    }
    invalid_module(&text, session, entry, bytes, emitted)
}

/// `--keep-invalid`'s path for this build: an engine-refused module's bytes are written there.
pub(crate) static KEEP_INVALID: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// Writes `bytes`, a module the engine refused, to `--keep-invalid`'s path when one was given.
fn keep_invalid_module(bytes: Option<&[u8]>) {
    let path = KEEP_INVALID.lock().ok().and_then(|g| g.clone());
    if let (Some(p), Some(b)) = (path, bytes) {
        match std::fs::write(&p, b) {
            Ok(()) => eprintln!("vl: kept the invalid module at {p}"),
            Err(e) => eprintln!("vl: could not keep the invalid module at {p}: {e}"),
        }
    }
}

/// The engine's refusal `text` of the module `bytes` (written by the compile `session`, for
/// `entry`; `emitted` when the bytes are the emitter's, not binaryen's) as the vl bug it is,
/// exiting 70. The seed renders it (`invalidReportOut`, compiler/invalid_report.vl) from the text,
/// the entry and the sentence with its heap types named by the validator (`heap_names`).
pub(crate) fn invalid_module(
    text: &str,
    session: Option<(Store<()>, Instance)>,
    entry: &str,
    bytes: Option<&[u8]>,
    emitted: bool,
) -> Error {
    keep_invalid_module(bytes);
    INVALID_MODULE.store(true, Ordering::Relaxed);
    let report = (|| {
        let (mut store, inst) = match session {
            Some(s) => s,
            None => load_compiler(&copying_seed_engine().ok()?, &report_seed()).ok()?,
        };
        let sentence = invalid_out(&mut store, &inst, "invalidSentenceOut", text, None)?;
        let named = bytes
            .and_then(|b| name_heap_types(b, &sentence, &mut store, &inst))
            .unwrap_or_default();
        let optimized = if emitted { "" } else { "binaryen" };
        let arg = format!("{text}\0{named}\0{entry}\0{optimized}");
        invalid_out(&mut store, &inst, "invalidReportOut", &arg, None)
    })();
    Error::msg(report.unwrap_or_else(|| {
        eprintln!("vl: the compiler seed has no `invalidReportOut` export, so this refusal prints unrendered");
        text.to_string()
    }))
}

/// Calls the seed's `export` (compiler/invalid_report.vl) over `arg`, with `strict` when it takes
/// one, and reads `invalidOut`; `None` when the seed lacks it.
fn invalid_out(
    store: &mut Store<()>,
    inst: &Instance,
    export: &str,
    arg: &str,
    strict: Option<i32>,
) -> Option<String> {
    stage_host_arg(store, inst, arg).ok()?;
    match strict {
        Some(k) => inst.get_typed_func::<i32, i32>(&mut *store, export).ok()?.call(&mut *store, k).ok()?,
        None => inst.get_typed_func::<(), i32>(&mut *store, export).ok()?.call(&mut *store, ()).ok()?,
    };
    StrOut::probe(store, inst, "invalidOut").ok()?.read(store).ok()
}

/// The IR claim refusals of the compile that just ran on `inst`, rendered by the seed
/// (`invalidClaimsOut`); `None` when there were none. `mode` 0 is the notes beside a refusal, a
/// line each; 1 the vl bug when the compile wrote a module anyway; 2 that bug's sentence alone.
pub(crate) fn invalid_claims(store: &mut Store<()>, inst: &Instance, mode: i32) -> Option<String> {
    if inst.get_export(&mut *store, "invalidClaimsOut").is_none() {
        return None;
    }
    invalid_out(store, inst, "invalidClaimsOut", "", Some(mode)).filter(|s| !s.is_empty())
}

/// Every switch a compile's instance takes before it compiles, from its names mode, its link
/// options and the environment: `vl run` and `vl build` arm through this, and so does a
/// `vl check --codegen` whose module they reuse, so the two cannot emit apart. Returns whether
/// the rep shadow and which identity shadow mode were armed, which the compile reports after.
pub(crate) fn arm_compile(
    store: &mut Store<()>,
    inst: &Instance,
    emit_names: Names,
    link: LinkOpts,
) -> Result<bool> {
    let mut store = store;
    // Opt into the wasm "name" custom section so trap backtraces name functions.
    // The export is OFF by default (the compiler leaves goldens byte-identical);
    // we flip it on only here, for the native tool's build/run paths. The export
    // is absent from older compiler modules, so treat a missing symbol as a no-op.
    if emit_names != Names::Off {
        if let Ok(set_names) = inst.get_typed_func::<i32, i32>(&mut store, "setEmitNames") {
            set_names.call(&mut store, 1)?;
        }
    }
    // Dropping `vl-src` is an optimisation only: a seed without the export writes the
    // section, and the `-O` path strips it before binaryen runs either way.
    if emit_names == Names::NoSrcMap {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setEmitSrcMap") {
            set.call(&mut store, 0)?;
        }
    }
    // `-O` / `-O3` next: the seed keeps a map store inline, where binaryen can scalarise the map.
    // Optional, like `setEmitNames`: an older seed has no out-of-line store to withhold.
    if link.optimizing {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setOptimized") {
            set.call(&mut store, 1)?;
        }
    }
    // `vl build --import-memory`. Unlike the name section this changes what the module
    // LINKS against, so a seed without the export is refused rather than ignored: a
    // module that silently defined its own memory would link and then not share it.
    if link.import_memory {
        let set = inst
            .get_typed_func::<i32, i32>(&mut store, "setImportMemory")
            .map_err(|_| stale_seed_for("--import-memory", "setImportMemory"))?;
        set.call(&mut store, 1)?;
    }
    // `--shared-memory=<pages>`: refused on an old seed for the same reason — a module whose
    // memory is not shared cannot back two instances, and fails only when a host tries.
    if let Some(pages) = link.shared_pages {
        let set = inst
            .get_typed_func::<i32, i32>(&mut store, "setSharedMemory")
            .map_err(|_| stale_seed_for("--shared-memory", "setSharedMemory"))?;
        if set.call(&mut store, pages)? != 0 {
            bail!("the compiler refused a shared memory of {pages} pages");
        }
    }
    // `--test-emit-refusal`: refused on an old seed, since a test that pins a refusal would
    // otherwise build clean and measure nothing.
    // `$VL_TEST_CLAIM_REFUSAL=1|2`: every claimed function or start refuses before or after its body
    // lowers (tests only), the control for the soft-refusal fallback. A seed without the export ignores it.
    if let Ok(k) = std::env::var("VL_TEST_CLAIM_REFUSAL") {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setTestClaimRefusal") {
            set.call(&mut store, k.parse().unwrap_or(0))?;
        }
    }
    arm_test_fault(inst, &mut *store)?;
    // `$VL_IR_GRAPH=1`: each claimed function banks its IR def-use as shadow rows, which
    // `$VL_IR_SHADOW` prints (the analyses' test instrument). A seed without the export ignores it.
    if std::env::var("VL_IR_GRAPH").is_ok_and(|v| v == "1") {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setIrGraph") {
            set.call(&mut store, 1)?;
        }
    }
    // `$VL_FNREP_SHADOW=1`: FNREP R1's shadow walks every kept unit's function-value places and
    // banks its class rows, which `$VL_IR_SHADOW` prints. A seed without the export ignores it.
    if std::env::var("VL_FNREP_SHADOW").is_ok_and(|v| v == "1") {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setFnrepShadow") {
            set.call(&mut store, 1)?;
        }
    }
    // `$VL_IR_SHADOW`: the rows are collected, so lowering also computes the census rows only
    // their reader needs (`row fit`, D18077). A seed without the export ignores it.
    if ir_shadow_on() {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setIrShadow") {
            set.call(&mut store, 1)?;
        }
    }
    // `$VL_IR_REQUIRE_CLAIM=1`: a function or start body the IR does not claim fails instead of
    // lowering through legacy. Refused on an old seed, which would build legacy's bytes and pass.
    if std::env::var("VL_IR_REQUIRE_CLAIM").is_ok_and(|v| !v.is_empty() && v != "0") {
        let set = inst
            .get_typed_func::<i32, i32>(&mut store, "setRequireClaim")
            .map_err(|_| stale_seed_for("$VL_IR_REQUIRE_CLAIM", "setRequireClaim"))?;
        set.call(&mut store, 1)?;
    }
    // `$VL_NO_HOST_IMPORTS=1`: optional on an older seed, which cannot record a demand, because a
    // refresh's first rung compiles with the previous seed; the rungs after it build with the new one.
    if link.no_host_imports {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setNoHostImports") {
            set.call(&mut store, 1)?;
        }
    }
    if link.test_emit_refusal {
        let set = inst
            .get_typed_func::<i32, i32>(&mut store, "setTestEmitRefusal")
            .map_err(|_| stale_seed_for("--test-emit-refusal", "setTestEmitRefusal"))?;
        set.call(&mut store, 1)?;
    }
    // `--initial-memory=` / `--max-memory=`: refused on an old seed for the same reason — a
    // module that started at one page would grow, and detach the host's views, after all.
    if link.initial_pages.is_some() || link.max_pages.is_some() {
        let (initial, max) = (link.initial_pages.unwrap_or(1), link.max_pages.unwrap_or(0));
        let set = inst
            .get_typed_func::<(i32, i32), i32>(&mut store, "setMemoryPages")
            .map_err(|_| stale_seed_for("--initial-memory / --max-memory", "setMemoryPages"))?;
        if set.call(&mut store, (initial, max))? != 0 {
            bail!("the compiler refused a memory of {initial} initial and {max} max pages");
        }
    }
    // `--heap-base=` / `--heap-limit=`: refused on an old seed for the same reason — a
    // module that ignored its window would allocate over whatever the host put there.
    if let Some((base, limit)) = link.heap {
        let set = inst
            .get_typed_func::<(i32, i32), i32>(&mut store, "setHeapWindow")
            .map_err(|_| stale_seed_for("--heap-base / --heap-limit", "setHeapWindow"))?;
        if set.call(&mut store, (base, limit))? != 0 {
            bail!("the compiler refused the heap window [{base:#x}, {limit:#x})");
        }
    }
    // `--low-memory-unused`: the seed folds `a + K` into the memarg under the promise. The bare
    // flag's 1 KiB is also binaryen's, which folds an i32 `a + K` on its own, so an older seed
    // only loses the i64 form there; a sized promise is the seed's alone and needs the export.
    if let Some(bytes) = link.low_memory {
        match inst.get_typed_func::<i32, i32>(&mut store, "setLowMemoryUnused") {
            Ok(set) => {
                if set.call(&mut store, bytes)? != 0 {
                    bail!("the compiler refused --low-memory-unused={bytes}");
                }
            }
            Err(_) if bytes as i64 == LOW_MEMORY_BINARYEN => {}
            Err(_) => {
                return Err(stale_seed_for(
                    "--low-memory-unused=<bytes>",
                    "setLowMemoryUnused",
                ))
            }
        }
    }

    // Rep-tree differential mode ($VL_REP_SHADOW): arm the guest's shadow
    // harness (same missing-export tolerance as `setEmitNames` — older
    // compiler modules just no-op) and read its disagreement + coverage
    // report back to stderr after the compile. Debug-only: the baseline
    // gates run with the variable unset, where the harness costs the guest
    // one boolean test and prints nothing.
    let rep_shadow = std::env::var_os("VL_REP_SHADOW").is_some();
    if rep_shadow {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setRepShadow") {
            set.call(&mut store, 1)?;
        }
    }
    arm_cls_census(inst, &mut store);
    arm_opaque_snames(inst, &mut store);
    Ok(rep_shadow)
}

/// The per-invocation body of a compile, over an already-instantiated compiler:
/// stage the source, call `entry`, read the emitted bytes back (or the compiler's
/// diagnostics as the error). `vl run --batch` instantiates the compiler once per
/// case (cheap) from a once-loaded Module (expensive) and calls this directly.
pub(crate) fn compile_vl_instance(
    store: &mut Store<()>,
    inst: &Instance,
    source: &str,
    source_path: &str,
    entry: &str,
    emit_names: Names,
    link: LinkOpts,
) -> Result<Vec<u8>> {
    let mut store = store;
    note_compiling(source_path);

    let compile = from_compiler(inst.get_typed_func::<(), i32>(&mut store, entry))?;
    let result = from_compiler(BytesOut::probe(&mut store, inst, "rbyte"))?;

    let rep_shadow = arm_compile(store, inst, emit_names, link)?;
    // Every caller here compiles once on a fresh instance and drops it, so the compiler may
    // release what it keeps for a later compile (the module token cache) once it has served
    // this one (D2317). Optional, like `setEmitNames`: an older seed just keeps it.
    if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setOneShot") {
        set.call(&mut store, 1)?;
    }

    from_compiler(phase!(
        "stage_program",
        stage_program(store, inst, source, source_path)
    ))?;
    // THE D1500 CALL. A non-zero `rc` is the compiler REPORTING on the program and
    // is not a fault; an `Err` here is the compiler dying mid-compile, which is.
    let resident0 = resident_bytes();
    let called = phase!("compile.call", compile.call(&mut store, ()));
    if called.is_err() {
        COMPILE_HEAP_AT_FAULT.store(store.gc_heap_capacity() as u64, Ordering::Relaxed);
        note_trap_site(store, inst);
    }
    let rc = from_compiler(called)?;
    report_guest_fuel(store);
    report_guest_alloc(resident0);
    report_compile(inst, store, source_path);
    if rc != 0 {
        let text = from_compiler(diag_report(inst, store, rc))?;
        return Err(Error::new(Refused { text: text.trim_end().to_string(), notes: Vec::new() }));
    }
    let bytes = from_compiler(phase!("readback", result.read(&mut store)))?;
    if rep_shadow {
        from_compiler(report_rep_shadow(inst, &mut store, source_path))?;
    }
    Ok(bytes)
}

/// Whether `$VL_IR_SHADOW` asks for the IR's per-function rows (any value but empty or `0`). The
/// guest keeps them on every compile, so the switch only prints them.
pub(crate) fn ir_shadow_on() -> bool {
    std::env::var("VL_IR_SHADOW").is_ok_and(|v| !v.is_empty() && v != "0")
}

/// Whether the measuring knob `name` is set to `1`.
fn knob_on(name: &str) -> bool {
    std::env::var(name).ok().as_deref() == Some("1")
}

/// The knobs that print a per-compile guest report (`report_compile`).
const REPORT_KNOBS: [&str; 6] = [
    "VL_LATE_DEMANDS",
    "VL_CHECK_COST",
    "VL_INST_KEYS",
    "VL_TY_CENSUS",
    "VL_TOUCH_SET",
    "VL_CLS_CENSUS",
];

/// Whether any per-compile guest report is asked for.
pub(crate) fn reports_on() -> bool {
    REPORT_KNOBS.iter().any(|k| knob_on(k)) || ir_shadow_on()
}

/// Whether the compile that just ran on `inst` took an IR claim: the guest counts a
/// `claimed …` row per claimed unit even unarmed. A seed without the rows answers false.
fn claims_taken(inst: &Instance, store: &mut Store<()>) -> bool {
    let (Ok(count), Ok(len), Ok(at)) = (
        inst.get_typed_func::<(), i32>(&mut *store, "irShadowRowCount"),
        inst.get_typed_func::<i32, i32>(&mut *store, "irShadowRowLen"),
        inst.get_typed_func::<(i32, i32), i32>(&mut *store, "irShadowRowAt"),
    ) else {
        return false;
    };
    let n = count.call(&mut *store, ()).unwrap_or(0);
    (0..n).any(|i| {
        len.call(&mut *store, i).unwrap_or(0) >= 7
            && (0..7).all(|j| at.call(&mut *store, (i, j)).ok() == Some(b"claimed"[j as usize] as i32))
    })
}

/// The rows of a guest report whose exports are `[count, len, at]`: `count()` rows, row `i`
/// `len(i)` code points long, each read by `at(i, j)`. `None` when the seed lacks an export.
fn guest_rows(inst: &Instance, store: &mut Store<()>, [count, len, at]: [&str; 3]) -> Option<Vec<String>> {
    let count = inst.get_typed_func::<(), i32>(&mut *store, count).ok()?;
    let len = inst.get_typed_func::<i32, i32>(&mut *store, len).ok()?;
    let at = inst.get_typed_func::<(i32, i32), i32>(&mut *store, at).ok()?;
    let n = count.call(&mut *store, ()).unwrap_or(0);
    let mut rows = Vec::new();
    for i in 0..n {
        let l = len.call(&mut *store, i).unwrap_or(0);
        let mut row = String::new();
        for j in 0..l {
            let c = at.call(&mut *store, (i, j)).unwrap_or(63) as u32;
            row.push(char::from_u32(c).unwrap_or('?'));
        }
        rows.push(row);
    }
    Some(rows)
}

/// Print `[<tag>] <path>: <row>` to stderr for each row, in one write.
fn print_rows<S: AsRef<str>>(tag: &str, path: &str, rows: impl IntoIterator<Item = S>) {
    let text: String = rows
        .into_iter()
        .map(|r| format!("[{tag}] {path}: {}\n", r.as_ref()))
        .collect();
    eprint!("{text}");
}

/// Under `knob=1`, print the guest report `exports` as `[<tag>] <path>: <row>` lines. A seed
/// without the exports prints nothing.
fn report_rows(inst: &Instance, store: &mut Store<()>, path: &str, knob: &str, tag: &str, exports: [&str; 3]) {
    if knob_on(knob) {
        if let Some(rows) = guest_rows(inst, store, exports) {
            print_rows(tag, path, &rows);
        }
    }
}

/// A knob that reads a tool only the tooling compiler (`compiler/entry_tooling.vl`) carries, set on
/// a compile whose seed lacks it: say so and exit, rather than print nothing.
fn tooling_knob_missing(knob: &str) -> ! {
    eprintln!(
        "error: {knob} needs the tooling compiler: vl build compiler/entry_tooling.vl -o <tooling.wasm>, \
         then pass --compiler <tooling.wasm>"
    );
    std::process::exit(EXIT_USAGE);
}

/// Print the per-compile guest reports the knobs ask for, to stderr, in this order:
/// - `$VL_LATE_DEMANDS=1`: `[late] <path>: <n>`, then `demand <name>` per key the elaboration
///   minted after `elabRun` returned.
/// - `$VL_CHECK_COST=1`: the checker's cost rows (full check passes by cause, type arena rows).
/// - `$VL_INST_KEYS=1`: the instance-key shadow, a summary then each key only one side has.
/// - `$VL_TY_CENSUS=1`: the substitution census per (node, instance). Only the tooling compiler
///   carries it, so another seed is refused with `tooling_knob_missing`.
/// - `$VL_TOUCH_SET=1`: per top-level function, the module globals it or its callees touch, with
///   a trailing `lambda` / `unknown` where the set may be short (init-order-design-2026-11.md §2.1).
/// - `$VL_CLS_CENSUS=1`: the classifier phase census, `<fn>\t<site>\t<phase>\t<n>` per row.
/// - `$VL_IR_SHADOW`: the IR shadow's rows as `<n>\t<row>` (a verifier failure's row carries the
///   function's printed IR).
///
/// A seed without a report's exports prints nothing for it.
pub(crate) fn report_compile(inst: &Instance, store: &mut Store<()>, path: &str) {
    if knob_on("VL_LATE_DEMANDS") {
        if let Some(rows) = guest_rows(inst, store, ["elabLateCount", "elabLateLen", "elabLateAt"]) {
            let head = format!("{}", rows.len());
            print_rows("late", path, std::iter::once(head).chain(rows.iter().map(|r| format!("demand {r}"))));
        }
    }
    report_rows(inst, store, path, "VL_CHECK_COST", "check-cost", ["checkStatsCount", "checkStatsLen", "checkStatsAt"]);
    report_rows(inst, store, path, "VL_INST_KEYS", "inst", ["instKeysBuild", "instKeysLen", "instKeysAt"]);
    if knob_on("VL_TY_CENSUS") {
        match guest_rows(inst, store, ["tyCensusBuild", "tyCensusLen", "tyCensusAt"]) {
            Some(rows) => print_rows("tyat", path, &rows),
            None => tooling_knob_missing("$VL_TY_CENSUS"),
        }
    }
    if knob_on("VL_TOUCH_SET") {
        if let (Ok(build), Ok(at)) = (
            inst.get_typed_func::<(), i32>(&mut *store, "touchDumpBuild"),
            inst.get_typed_func::<i32, i32>(&mut *store, "touchDumpAt"),
        ) {
            let n = build.call(&mut *store, ()).unwrap_or(0);
            let text: String = (0..n)
                .map(|j| char::from_u32(at.call(&mut *store, j).unwrap_or(63) as u32).unwrap_or('?'))
                .collect();
            print_rows("touch", path, text.lines());
        }
    }
    report_rows(inst, store, path, "VL_CLS_CENSUS", "cls", ["clsCensusCount", "clsCensusLen", "clsCensusAt"]);
    if ir_shadow_on() {
        let exports = ["irShadowRowCount", "irShadowRowLen", "irShadowRowAt"];
        if let (Ok(num), Some(rows)) = (
            inst.get_typed_func::<i32, i32>(&mut *store, "irShadowRowN"),
            guest_rows(inst, store, exports),
        ) {
            let numbered = rows
                .iter()
                .enumerate()
                .map(|(i, r)| format!("{}\t{r}", num.call(&mut *store, i as i32).unwrap_or(0)))
                .collect::<Vec<_>>();
            print_rows("ir", path, &numbered);
        }
    }
}

/// `$VL_TEST_FAULT=<name>=<k>[,<name>=<k>…]`: the compiler's test-only faults (`fnrep`, `nofs`,
/// `verify-move`, …), each read by name in the guest (`compiler/test_fault.vl`), armed on every
/// compiler instance a command compiles through (a single compile and a batch session alike). The
/// spec goes over a byte at a time, then 0. A seed without the export ignores it.
pub(crate) fn arm_test_fault(inst: &Instance, store: &mut Store<()>) -> wasmtime::Result<()> {
    if let Ok(spec) = std::env::var("VL_TEST_FAULT") {
        if let Ok(push) = inst.get_typed_func::<i32, i32>(&mut *store, "testFaultByte") {
            for b in spec.bytes().filter(|b| *b != 0) {
                push.call(&mut *store, i32::from(b))?;
            }
            push.call(&mut *store, 0)?;
        }
    }
    Ok(())
}

/// Arms the opaque shape-row labels ($VL_OPAQUE_SNAMES=1, a measuring instrument) for the
/// compiles this instance runs. A seed without `setOpaqueSNames` ignores it.
pub(crate) fn arm_opaque_snames(inst: &Instance, store: &mut Store<()>) {
    if knob_on("VL_OPAQUE_SNAMES") {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut *store, "setOpaqueSNames") {
            let _ = set.call(&mut *store, 1);
        }
    }
}

/// Under `$VL_CLS_CENSUS=1`, arm the guest's classifier census. A seed without
/// `setClsCensus` ignores it.
pub(crate) fn arm_cls_census(inst: &Instance, store: &mut Store<()>) {
    if knob_on("VL_CLS_CENSUS") {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut *store, "setClsCensus") {
            let _ = set.call(&mut *store, 1);
        }
    }
}

/// Stream the guest's rep-shadow report ($VL_REP_SHADOW mode) to stderr: one
/// greppable `rep-shadow[path]` line per coverage tally / unsupported-reason
/// bucket / flat-vs-tree disagreement (the indexed accessor pattern —
/// strings cross the no-import boundary one code point at a time). Tolerates a
/// compiler module without the exports (a pre-harness seed): silent no-op.
fn report_rep_shadow(inst: &Instance, store: &mut Store<()>, path: &str) -> Result<()> {
    let read_str = |store: &mut Store<()>,
                    len_of: &TypedFunc<i32, i32>,
                    at: &TypedFunc<(i32, i32), i32>,
                    i: i32|
     -> Result<String> {
        let len = len_of.call(&mut *store, i)?;
        read_guest_str(len, |j| Ok(at.call(&mut *store, (i, j))?))
    };
    if let (Ok(stat), Ok(rcount), Ok(rlen), Ok(rat), Ok(rn), Ok(mcount), Ok(mlen), Ok(mat)) = (
        inst.get_typed_func::<i32, i32>(&mut *store, "repShadowStat"),
        inst.get_typed_func::<(), i32>(&mut *store, "repShadowReasonCount"),
        inst.get_typed_func::<i32, i32>(&mut *store, "repShadowReasonLen"),
        inst.get_typed_func::<(i32, i32), i32>(&mut *store, "repShadowReasonAt"),
        inst.get_typed_func::<i32, i32>(&mut *store, "repShadowReasonN"),
        inst.get_typed_func::<(), i32>(&mut *store, "repShadowCount"),
        inst.get_typed_func::<i32, i32>(&mut *store, "repShadowMsgLen"),
        inst.get_typed_func::<(i32, i32), i32>(&mut *store, "repShadowMsgAt"),
    ) {
        let total = stat.call(&mut *store, 0)?;
        let real = stat.call(&mut *store, 1)?;
        eprintln!("rep-shadow[{path}]: types={total} real={real}");
        // The structural-identity equivalence tallies (the rep-column rewrite's proof):
        // how many (spelling, id) pairs were compared, and the three ways they can part —
        // a false MERGE (two spellings, one id: the dangerous one, it fuses layouts), a
        // false SPLIT (one spelling, two ids), and a rendered-length mismatch (the two
        // recursions have different shapes even where they agree on the partition).
        let hc_checked = stat.call(&mut *store, 2)?;
        let hc_merge = stat.call(&mut *store, 3)?;
        let hc_split = stat.call(&mut *store, 4)?;
        let hc_len = stat.call(&mut *store, 5)?;
        eprintln!(
            "rep-shadow[{path}]: hc checked={hc_checked} merge={hc_merge} split={hc_split} len={hc_len}"
        );
        for i in 0..rcount.call(&mut *store, ())? {
            let name = read_str(&mut *store, &rlen, &rat, i)?;
            let n = rn.call(&mut *store, i)?;
            eprintln!("rep-shadow[{path}]: unsup {name} x{n}");
        }
        for i in 0..mcount.call(&mut *store, ())? {
            let msg = read_str(&mut *store, &mlen, &mat, i)?;
            eprintln!("rep-shadow[{path}]: DISAGREE {msg}");
        }
    }
    Ok(())
}
