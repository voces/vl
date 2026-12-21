// The whole-compile file cache, stage S1 of docs/internals/incremental-compilation-design.md
// (§4.1, §4.2). On by default outside CI: `VL_NO_CACHE=compile` (or `1`) turns it off, `$CI` set
// turns it off unless `VL_COMPILE_CACHE=1`.
//
// An ACTION is one compile in a fresh compiler instance (`vl build`, `vl run` of a source
// file, one pooled `vl test` file). Its key has two levels. The MANIFEST key hashes everything the host knows before
// the guest runs: the action kind, the resolved seed's SHA-256, this host's build id, every
// keyed environment variable, and the values the host stages (argv with the resolved colour,
// the VL root, the cwd, the entry and its bytes). The manifest holds the last few
// TRANSCRIPTS recorded under that key: every module the guest asked for, with the SHA-256 of
// the reply or `absent`. A lookup replays a transcript against the filesystem, without a
// guest; when every reply matches, the guest would have asked for the same things and been
// told the same things, so it would have emitted the same bytes, and the result is served.
//
// A compile stores the guest's emitted bytes, or the text of a refusal the compiler reported,
// which a hit prints again with the same exit code. A trap, an invalid module, and any run
// under a bypass variable store nothing. Stage S2 adds one more action kind, `opt`: the host's `-O`
// chain (its own steps and `wasm-opt`), keyed on the bytes it is given rather than on a
// transcript, whose result is the final module and its source map. Kind `check` is one
// whole `vl check` invocation: its transcript is every module read and directory listing of the
// run and its pool workers, as a set, and its result is the printed text and the exit code. A
// check that wrote a file or read stdin stores nothing. Kind `type` is the guest's own: `vl type`
// asks for its file's listing (`CMD_CACHE_GET`, keyed on what the guest names), and on a miss the
// host records the reads until the guest hands the listing back (`CMD_CACHE_PUT`). Kind `args` is
// the seed's parse
// of a `vl run`/`build`/`seed`/`std` command line, with the same result; one that asked the host
// about a file stores nothing. Its entries live in `<cache>/args/`.

use std::cell::RefCell;
use std::sync::atomic::{AtomicUsize, Ordering};
use wasmtime::{Engine, Module};
use std::path::{Path, PathBuf};

use crate::seed::{
    engine_cache_tag, private_cache_dir, seed_cache_dir, sidecar_memo, user_cache_root,
};

/// The exit code of a `VL_COMPILE_CACHE_VERIFY=1` mismatch: a cache defect, not a compiler
/// crash (70), so the two stay separable in a report.
pub const EXIT_CACHE_MISMATCH: i32 = 71;

/// The transcripts one manifest keeps, most recent first.
const MANIFEST_KEEP: usize = 4;
const MANIFEST_MAGIC: &str = "VLCM1";
const RESULT_MAGIC: &[u8; 8] = b"VLCR0001";

/// Invisible to every output: the cache's own controls, the Cranelift module cache's, and
/// `VL_JOBS`, which sizes a pool whose report is byte-identical to one instance's
/// (tests/vl_check_dir_test.ts, tests/vl-instruments/test_runner.test.vl).
const INERT: &[&str] = &[
    "VL_CACHE_DIR",
    "VL_CACHE_MAX_MB",
    "VL_COMPILE_CACHE",
    "VL_COMPILE_CACHE_MAX_MB",
    "VL_COMPILE_CACHE_TRACE",
    "VL_COMPILE_CACHE_VERIFY",
    "VL_JOBS",
    "VL_NO_CACHE",
];

/// Variables a test harness hands to the programs it runs (`scripts/vl-test.sh`), which the
/// host never reads: a fresh `$VL_TEST_TMP` per run would otherwise key every compile apart.
/// tests/vl/compile_cache_*.test.vl fails if any host source other than this file names one.
const HARNESS: &[&str] = &["VL_BIN", "VL_BINARYEN", "VL_TEST_TMP"];

/// A variable that exists to OBSERVE a compile: a hit would skip the thing measured, and a
/// store would key a result on an observation. `VL_REP_SHADOW` prints a report the guest
/// computes during the compile, so it is one too, as is `VL_CHECK_STATS` (read off the
/// instances after a check). `VL_CHECK_KEEP_MODULES` writes files a hit would not write, and
/// `VL_LATE_DEMANDS` prints the elaboration work the compile asked for after the run,
/// `VL_INST_KEYS` the instance-key shadow, `VL_TY_CENSUS` the substitution census,
/// `VL_TOUCH_SET` each function's touch set, `VL_CHECK_COST` the checker's passes and arena size,
/// `VL_CLS_CENSUS` the classifier phase census, `VL_IR_SHADOW` the IR shadow's rows, and
/// `VL_IR_GRAPH` adds the IR analyses' rows to them, as `VL_FNREP_SHADOW` adds FNREP R1's.
fn is_bypass(k: &str) -> bool {
    matches!(
        k,
        "VL_FUEL"
            | "VL_GC_STATS"
            | "VL_TEST_TRACE"
            | "VL_COMPILE_GC_TRACE"
            | "VL_FAULT_INJECT"
            | "VL_REP_SHADOW"
            | "VL_CHECK_STATS"
            | "VL_CHECK_COST"
            | "VL_CHECK_KEEP_MODULES"
            | "VL_LATE_DEMANDS"
            | "VL_INST_KEYS"
            | "VL_TY_CENSUS"
            | "VL_TOUCH_SET"
            | "VL_CLS_CENSUS"
            | "VL_IR_SHADOW"
            | "VL_IR_GRAPH"
            | "VL_FNREP_SHADOW"
    ) || k.starts_with("VL_PROFILE")
        || k.ends_with("_DUMP")
        || k.ends_with("_EXPLAIN")
}

/// What decides whether a printed error carries a backtrace: keyed, since a stored refusal's
/// text is printed through one.
const BACKTRACE_VARS: &[&str] = &["RUST_BACKTRACE", "RUST_LIB_BACKTRACE"];

/// Every `VL_*` and `BINARYEN_*` variable that is neither inert nor bypass, and the backtrace
/// variables, sorted. The
/// default is over-keying: a missing input is a wrong result, an extra one only a miss.
fn keyed_env() -> Vec<(String, String)> {
    let mut v: Vec<(String, String)> = std::env::vars_os()
        .map(|(k, val)| (k.to_string_lossy().into_owned(), val.to_string_lossy().into_owned()))
        .filter(|(k, _)| {
            (k.starts_with("VL_") || k.starts_with("BINARYEN_") || BACKTRACE_VARS.contains(&k.as_str()))
                && !INERT.contains(&k.as_str())
                && !HARNESS.contains(&k.as_str())
        })
        .collect();
    v.sort();
    v
}

fn env_on(k: &str) -> bool {
    std::env::var_os(k).is_some_and(|v| !v.is_empty() && v != "0")
}

/// `VL_COMPILE_CACHE_TRACE=1`: one stderr line per lookup — `hit`, `miss`, `stored`,
/// `verified` or `off (<why>)`. `=log` appends each line after its Unix second to
/// `<cache dir>/compile/trace.log` instead, so a session's counts outlive its commands
/// (scripts/compile-cache-stats.vl); the log stops growing at `TRACE_LOG_CAP` bytes.
pub fn trace(what: &str) {
    match std::env::var_os("VL_COMPILE_CACHE_TRACE") {
        Some(v) if v == "log" => trace_log(what),
        _ if env_on("VL_COMPILE_CACHE_TRACE") => eprintln!("vl: compile cache {what}"),
        _ => {}
    }
}

const TRACE_LOG_CAP: u64 = 16 << 20;

/// One `<unix seconds> <line>` append; a failure loses the line, never the command.
fn trace_log(what: &str) {
    use std::io::Write;
    let Some(root) = user_cache_root() else {
        return;
    };
    let dir = root.join("compile");
    if private_cache_dir(&root).is_err() || private_cache_dir(&dir).is_err() {
        return;
    }
    let path = dir.join("trace.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() >= TRACE_LOG_CAP) {
        return;
    }
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = f.write_all(format!("{secs} {what}\n").as_bytes());
    }
}

/// Which hits are also compiled cold and compared (`$VL_COMPILE_CACHE_VERIFY`): none (unset,
/// empty or `0`), all (`1`), or `sample:N`, the hits whose selector `H(result key, UTC day)`
/// is 0 mod N. `sample:N@D` fixes the day, so a sampled mismatch reproduces from its trace.
/// Any other value verifies every hit: a typo over-verifies rather than verifying nothing.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Verify {
    Off,
    All,
    Sample { n: u64, day: Option<u64> },
}

fn verify_mode() -> Verify {
    let Some(v) = std::env::var_os("VL_COMPILE_CACHE_VERIFY") else {
        return Verify::Off;
    };
    let v = v.to_string_lossy();
    if v.is_empty() || v == "0" {
        return Verify::Off;
    }
    let sample = v.strip_prefix("sample:").and_then(|rest| {
        let (n, day) = match rest.split_once('@') {
            Some((n, d)) => (n, Some(d.parse::<u64>().ok()?)),
            None => (rest, None),
        };
        let n = n.parse::<u64>().ok().filter(|n| *n >= 1)?;
        Some(Verify::Sample { n, day })
    });
    sample.unwrap_or(Verify::All)
}

/// The UTC day number, which rotates the sample so it does not verify the same entries forever.
fn utc_day() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() / 86_400)
}

/// The sample selector of a result key on `day`: the first 8 bytes of
/// `SHA-256(result key ‖ day as decimal)`, little-endian.
fn sample_selector(rkey: &[u8; 32], day: u64) -> u64 {
    let mut h = rkey.to_vec();
    h.extend_from_slice(day.to_string().as_bytes());
    let d = sha256(&h);
    u64::from_le_bytes(d[..8].try_into().unwrap_or_default())
}

/// Whether `$CI` names a CI run (set, and not empty, `0` or `false`): the merge queue and PR
/// CI prove every compile cold, so the cache is on there only when asked for by name.
fn in_ci() -> bool {
    std::env::var_os("CI").is_some_and(|v| !v.is_empty() && v != "0" && v != "false")
}

/// Whether this process may look up and store, and which hits are re-checked cold.
/// `Err` carries why not, for the trace.
pub fn mode() -> Result<Verify, String> {
    if cache_off("compile") {
        return Err("VL_NO_CACHE".to_string());
    }
    if std::env::var_os("VL_COMPILE_CACHE").is_none_or(|v| v != "1") && in_ci() {
        return Err("CI".to_string());
    }
    if let Some(k) = std::env::vars_os()
        .map(|(k, _)| k.to_string_lossy().into_owned())
        .find(|k| is_bypass(k))
    {
        return Err(format!("bypass {k}"));
    }
    Ok(verify_mode())
}

pub type Reads = Vec<(String, Option<[u8; 32]>)>;

thread_local! {
    /// The module reads of the action running on this thread, while one is recorded.
    static RECORDING: RefCell<Option<Reads>> = const { RefCell::new(None) };
}

/// The reads of a process-wide action (`Action::process_wide`), from every thread that has
/// no recording of its own: a `vl check` run's pool workers read on threads of their own.
static SHARED: std::sync::Mutex<Option<Reads>> = std::sync::Mutex::new(None);
static SHARED_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The reads the running process-wide action has recorded so far, sorted and deduplicated as
/// its store takes them; `None` while none records (the cache off, or a bypass variable set).
pub fn shared_reads() -> Option<Reads> {
    if !SHARED_ON.load(std::sync::atomic::Ordering::Acquire) {
        return None;
    }
    let mut reads = SHARED.lock().unwrap_or_else(|p| p.into_inner()).as_ref()?.clone();
    reads.sort();
    reads.dedup();
    Some(reads)
}

/// Record one reply to a guest's module request: the key it asked for and the SHA-256 of
/// what it was told, or `None` for absent. A no-op unless this thread, or the process, is
/// recording.
pub fn record_read(key: &str, data: Option<&str>) {
    let row = || (key.to_string(), data.map(|d| sha256(d.as_bytes())));
    let local = RECORDING.with(|r| match r.borrow_mut().as_mut() {
        Some(reads) => {
            reads.push(row());
            true
        }
        None => false,
    });
    if !local && SHARED_ON.load(std::sync::atomic::Ordering::Acquire) {
        if let Some(reads) = SHARED.lock().unwrap_or_else(|p| p.into_inner()).as_mut() {
            reads.push(row());
        }
    }
}

/// One cacheable action, named by its manifest key.
pub struct Action {
    dir: PathBuf,
    mkey: [u8; 32],
    verify: Verify,
    tag: &'static str,
    shared: bool,
}

/// The trace prefix of an action kind: the `-O` chain's lines read `-O hit`, `-O miss`, …, and
/// the command-line parse's `args hit`, …, so a command that runs several actions reports each.
fn tag_of(kind: &str) -> &'static str {
    match kind {
        "opt" => "-O ",
        "args" => "args ",
        _ => "",
    }
}

/// One length-prefixed field of a key, so no two field lists hash alike.
fn feed(h: &mut Vec<u8>, part: &[u8]) {
    h.extend_from_slice(&(part.len() as u64).to_le_bytes());
    h.extend_from_slice(part);
}

fn transcript_text(reads: &Reads) -> String {
    let mut s = format!("T {}\n", reads.len());
    for (key, hash) in reads {
        let h = hash.map_or_else(|| "-".to_string(), |h| hex(&h));
        s.push_str(&format!("{h} {}\n", hex(key.as_bytes())));
    }
    s
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

/// A manifest's transcripts, most recent first. A file that does not parse reads as empty,
/// which is a miss.
fn parse_manifest(text: &str) -> Vec<Reads> {
    let mut lines = text.lines();
    if lines.next() != Some(MANIFEST_MAGIC) {
        return Vec::new();
    }
    let mut out = Vec::new();
    while let Some(head) = lines.next() {
        let Some(n) = head.strip_prefix("T ").and_then(|n| n.parse::<usize>().ok()) else {
            return Vec::new();
        };
        let mut reads = Vec::with_capacity(n);
        for _ in 0..n {
            let Some((h, k)) = lines.next().and_then(|l| l.split_once(' ')) else {
                return Vec::new();
            };
            let hash = match h {
                "-" => None,
                h => match unhex(h).and_then(|b| <[u8; 32]>::try_from(b).ok()) {
                    Some(b) => Some(b),
                    None => return Vec::new(),
                },
            };
            let Some(key) = unhex(k).and_then(|b| String::from_utf8(b).ok()) else {
                return Vec::new();
            };
            reads.push((key, hash));
        }
        out.push(reads);
    }
    out
}

/// Write `bytes` to `path` through a temp file unique to this process and thread, so a
/// concurrent reader sees the whole old file or the whole new one. Best-effort.
fn publish(path: &Path, bytes: &[u8]) {
    static SEQ: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    // The clock as well as the pid: processes in different pid namespaces can share a cache.
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos());
    let tmp = path.with_extension(format!("{}.{nanos}.{n}.tmp", std::process::id()));
    if std::fs::write(&tmp, bytes).is_err() || std::fs::rename(&tmp, path).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
}

impl Action {
    /// The action named by `kind` and the `parts` the host knows before the guest runs (the
    /// seed's SHA-256 first, then what it stages), or `None` (traced) when the cache is off
    /// for this process, has no private directory, or `parts` cannot be computed. `parts` is
    /// called only when the cache is on, so a default run pays for none of it.
    pub fn new(kind: &str, parts: impl FnOnce() -> Option<Vec<Vec<u8>>>) -> Option<Action> {
        let tag = tag_of(kind);
        let verify = match mode() {
            Ok(v) => v,
            Err(why) => {
                trace(&format!("{tag}off ({why})"));
                return None;
            }
        };
        let root = user_cache_root()?;
        // The command-line parse's small entries live apart, so they neither prune nor crowd
        // the compiles' entries.
        let dir = root.join(if kind == "args" { "args" } else { "compile" });
        if private_cache_dir(&root).is_err() || private_cache_dir(&dir).is_err() {
            trace(&format!("{tag}off (unsafe dir)"));
            return None;
        }
        let mut h = Vec::new();
        feed(&mut h, MANIFEST_MAGIC.as_bytes());
        feed(&mut h, kind.as_bytes());
        feed(&mut h, env!("VL_HOST_BUILD_ID").as_bytes());
        for (k, v) in keyed_env() {
            feed(&mut h, k.as_bytes());
            feed(&mut h, v.as_bytes());
        }
        for p in parts()? {
            feed(&mut h, &p);
        }
        Some(Action { dir, mkey: sha256(&h), verify, tag, shared: false })
    }

    /// Record this action's reads from every thread, not only the one that serves it, and
    /// keep its transcript as a sorted SET: the threads interleave in no fixed order, and a
    /// replay compares every read whatever its position.
    pub fn process_wide(mut self) -> Action {
        self.shared = true;
        self
    }

    fn trace(&self, what: &str) {
        trace(&format!("{}{what}", self.tag));
    }

    /// Whether this hit is also compiled cold. A sampled decision is traced with the value
    /// that reproduces it.
    fn verifies(&self, rkey: &[u8; 32]) -> bool {
        match self.verify {
            Verify::Off => false,
            Verify::All => true,
            Verify::Sample { n, day } => {
                let day = day.unwrap_or_else(utc_day);
                let picked = sample_selector(rkey, day) % n == 0;
                let what = if picked { "selects" } else { "skips" };
                self.trace(&format!("verify sample:{n}@{day} {what} result {}", hex(rkey)));
                picked
            }
        }
    }

    fn manifest_path(&self) -> PathBuf {
        self.dir.join(format!("{}.m", hex(&self.mkey)))
    }

    fn result_key(&self, reads: &Reads) -> [u8; 32] {
        let mut h = self.mkey.to_vec();
        h.extend_from_slice(transcript_text(reads).as_bytes());
        sha256(&h)
    }

    fn result_path(&self, rkey: &[u8; 32]) -> PathBuf {
        self.dir.join(format!("{}.r", hex(rkey)))
    }

    /// Replay each stored transcript against the world through `read` — the same reader the
    /// guest's requests are served by — and return the bytes of the first that matches.
    fn lookup(&self, read: &dyn Fn(&str) -> Option<String>) -> Option<(Vec<u8>, [u8; 32])> {
        let mpath = self.manifest_path();
        let manifest = std::fs::read_to_string(&mpath).ok()?;
        let mut seen: std::collections::HashMap<String, Option<[u8; 32]>> =
            std::collections::HashMap::new();
        for reads in parse_manifest(&manifest) {
            let matches = reads.iter().all(|(key, want)| {
                let got = *seen
                    .entry(key.clone())
                    .or_insert_with(|| read(key).map(|d| sha256(d.as_bytes())));
                got == *want
            });
            if !matches {
                continue;
            }
            let rkey = self.result_key(&reads);
            let rpath = self.result_path(&rkey);
            let file = std::fs::read(&rpath).ok()?;
            if file.len() < 40 || &file[..8] != RESULT_MAGIC || file[8..40] != sha256(&file[40..]) {
                // Never served: the action compiles cold and its store overwrites the entry.
                self.trace("rejected (corrupt result)");
                return None;
            }
            touch_lru(&mpath);
            touch_lru(&rpath);
            return Some((file[40..].to_vec(), rkey));
        }
        None
    }

    /// Store `bytes` under this action with `reads` as the transcript a lookup replays, for a
    /// result another action computed: `vl check --codegen` stores the module `vl run` and
    /// `vl build` would emit, under their keys.
    pub fn store_for(&self, reads: Reads, bytes: &[u8]) {
        self.store(reads, bytes);
    }

    fn store(&self, reads: Reads, bytes: &[u8]) {
        let rkey = self.result_key(&reads);
        let rpath = self.result_path(&rkey);
        let mut file = Vec::with_capacity(40 + bytes.len());
        file.extend_from_slice(RESULT_MAGIC);
        file.extend_from_slice(&sha256(bytes));
        file.extend_from_slice(bytes);
        publish(&rpath, &file);
        let mpath = self.manifest_path();
        let old = std::fs::read_to_string(&mpath).map(|t| parse_manifest(&t)).unwrap_or_default();
        let mut text = format!("{MANIFEST_MAGIC}\n{}", transcript_text(&reads));
        for t in old.into_iter().filter(|t| *t != reads).take(MANIFEST_KEEP - 1) {
            text.push_str(&transcript_text(&t));
        }
        publish(&mpath, text.as_bytes());
        prune_user_cache(&rpath);
        self.trace("stored");
    }
}

/// Run one action through the cache. On a hit, `from_hit` turns the stored bytes into the
/// caller's result, a refusal included; under `VL_COMPILE_CACHE_VERIFY=1` the action is ALSO
/// compiled cold and a difference exits with `EXIT_CACHE_MISMATCH`. On a miss, `compile`
/// runs with this thread's module reads recorded, and `stored` says which of its results may
/// be stored and as what (a trap, an invalid module or an I/O failure returns `None`).
pub fn serve<T>(
    action: Option<&Action>,
    read: &dyn Fn(&str) -> Option<String>,
    mut compile: impl FnMut() -> wasmtime::Result<T>,
    stored: impl Fn(&wasmtime::Result<T>) -> Option<Vec<u8>>,
    from_hit: impl FnOnce(Vec<u8>) -> wasmtime::Result<T>,
) -> wasmtime::Result<T> {
    let Some(action) = action else {
        return compile();
    };
    if let Some((bytes, rkey)) = action.lookup(read) {
        action.trace("hit");
        if !action.verifies(&rkey) {
            return from_hit(bytes);
        }
        let cold = compile();
        let fresh = stored(&cold);
        if fresh.as_deref() != Some(&bytes[..]) {
            let at = fresh.as_ref().map_or(0, |f| {
                f.iter().zip(&bytes).position(|(a, b)| a != b).unwrap_or(f.len().min(bytes.len()))
            });
            eprintln!(
                "vl: compile cache MISMATCH — a cached result differs from a cold compile \
                 (manifest {}, result {}, first differing byte at offset {at}; cached {} bytes, \
                 cold {})",
                hex(&action.mkey),
                hex(&rkey),
                bytes.len(),
                fresh.map_or_else(|| "no storable result".to_string(), |f| format!("{} bytes", f.len())),
            );
            action.trace(&format!("MISMATCH result {}", hex(&rkey)));
            std::process::exit(EXIT_CACHE_MISMATCH);
        }
        action.trace("verified");
        return cold;
    }
    action.trace("miss");
    let result;
    let reads = if action.shared {
        *SHARED.lock().unwrap_or_else(|p| p.into_inner()) = Some(Vec::new());
        SHARED_ON.store(true, std::sync::atomic::Ordering::Release);
        result = compile();
        SHARED_ON.store(false, std::sync::atomic::Ordering::Release);
        let mut reads = SHARED.lock().unwrap_or_else(|p| p.into_inner()).take().unwrap_or_default();
        reads.sort();
        reads.dedup();
        reads
    } else {
        RECORDING.with(|r| *r.borrow_mut() = Some(Vec::new()));
        result = compile();
        RECORDING.with(|r| r.borrow_mut().take()).unwrap_or_default()
    };
    if let Some(bytes) = stored(&result) {
        action.store(reads, &bytes);
    }
    result
}

/// A lookup the guest asked for mid-session (`CMD_CACHE_GET`): the stored bytes to serve, or a
/// pending entry that records this thread's module reads until the guest hands over what it
/// computed (`CMD_CACHE_PUT`). A hit that verify mode picks is pending too, holding the bytes the
/// fresh result must equal.
pub enum GuestGet {
    Hit(Vec<u8>),
    Miss(GuestPending),
}

pub struct GuestPending {
    action: Action,
    expect: Option<(Vec<u8>, [u8; 32])>,
}

impl Action {
    pub fn guest_get(self, read: &dyn Fn(&str) -> Option<String>) -> GuestGet {
        let mut expect = None;
        if let Some((bytes, rkey)) = self.lookup(read) {
            self.trace("hit");
            if !self.verifies(&rkey) {
                return GuestGet::Hit(bytes);
            }
            expect = Some((bytes, rkey));
        } else {
            self.trace("miss");
        }
        RECORDING.with(|r| *r.borrow_mut() = Some(Vec::new()));
        GuestGet::Miss(GuestPending { action: self, expect })
    }
}

impl GuestPending {
    /// Stop recording and store `bytes` under the reads made since the lookup, or, for a
    /// verified hit, exit with `EXIT_CACHE_MISMATCH` when they differ from the stored bytes.
    pub fn put(self, bytes: &[u8]) {
        let reads = RECORDING.with(|r| r.borrow_mut().take()).unwrap_or_default();
        match &self.expect {
            Some((want, rkey)) if want.as_slice() != bytes => {
                eprintln!(
                    "vl: compile cache MISMATCH — a cached result differs from a cold compile \
                     (manifest {}, result {}; cached {} bytes, cold {} bytes)",
                    hex(&self.action.mkey),
                    hex(rkey),
                    want.len(),
                    bytes.len(),
                );
                self.action.trace(&format!("MISMATCH result {}", hex(rkey)));
                std::process::exit(EXIT_CACHE_MISMATCH);
            }
            Some(_) => self.action.trace("verified"),
            None => self.action.store(reads, bytes),
        }
    }

    /// Stop recording and store nothing: the guest stopped before it had a result, or did
    /// something since the lookup that a replay cannot re-ask.
    pub fn abandon(self) {}
}

/// Recording ends with the pending entry however it ends: put, abandoned, or dropped on an error.
impl Drop for GuestPending {
    fn drop(&mut self) {
        RECORDING.with(|r| r.borrow_mut().take());
    }
}

/// Whether an error made now carries a captured backtrace in its printed form
/// (`RUST_LIB_BACKTRACE`, else `RUST_BACKTRACE`, not `0`). A refusal's text is then a
/// function of where it was made, so a refusal is not stored.
pub fn backtraces_on() -> bool {
    let on = |v: std::ffi::OsString| !v.is_empty() && v != "0";
    match std::env::var_os("RUST_LIB_BACKTRACE") {
        Some(v) => on(v),
        None => std::env::var_os("RUST_BACKTRACE").is_some_and(on),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn no_cache_scopes() {
        use super::no_cache_names;
        for v in ["1", "all", "compile", "modules,compile", " compile "] {
            assert!(no_cache_names(v, "compile"), "{v}");
        }
        for v in ["", "0", "modules", "compiler"] {
            assert!(!no_cache_names(v, "compile"), "{v}");
        }
        assert!(no_cache_names("modules", "modules"));
    }
}

// ── the user-module compilation cache ───────────────────────────────────────
// `vl run x.wasm`, `vl run x.vl`, `--batch` and `vl test` all hand the engine a
// module to Cranelift-compile, and on a 100 KB–MB module that compile is the whole
// fixed cost of a short run (0.3–0.5 s). The seed has had a cache for that since the
// start; this is the same idea for the modules the seed EMITS, with two differences
// forced by where the files live and how many there are:
//
// * the directory is shared by every module the user ever runs, so it is BOUNDED
//   (`cache_max_bytes`, least-recently-used first, with every other cache); and
// * an entry is wrapped in an ENVELOPE that names the wasm it came from (SHA-256),
//   the engine configuration it was compiled under, and the SHA-256 of the artifact
//   itself, all verified before `Module::deserialize` sees a byte. The seed's sidecar
//   relies on the path alone; a cache dir holding thousands of entries written by
//   interrupted, concurrent and differently-versioned processes earns the check.
//   docs/internals/cli-design.md.

/// The soft size of the whole user cache (`modules/`, `compile/`, `args/` and the seed caches):
/// `$VL_CACHE_MAX_MB` MiB, default 2048. Soft, because a prune pass runs at most once per
/// `CACHE_PRUNE_EVERY`, so a burst of misses can overshoot it until the next pass.
fn cache_max_bytes() -> u64 {
    let mb = |k: &str| std::env::var(k).ok().and_then(|v| v.trim().parse::<u64>().ok());
    mb("VL_CACHE_MAX_MB")
        .or_else(|| mb("VL_COMPILE_CACHE_MAX_MB").inspect(|_| renamed_env("VL_COMPILE_CACHE_MAX_MB", "VL_CACHE_MAX_MB")))
        .unwrap_or(2048)
        .saturating_mul(1 << 20)
}

/// The minimum interval between two prune passes over the user cache. A pass stats every
/// entry, and a corpus run misses thousands of times a minute; once a minute keeps the
/// scan off the per-miss path while still bounding the directory.
const CACHE_PRUNE_EVERY: std::time::Duration = std::time::Duration::from_secs(60);

/// The envelope's first bytes. Bump the digit when the layout changes; an old entry
/// then fails the magic check and is recompiled over.
const MODULE_CACHE_MAGIC: &[u8; 8] = b"VLMODC01";

/// Envelope layout: magic · SHA-256(wasm) · engine tag (16 ASCII hex) ·
/// SHA-256(artifact) · artifact length (u64 LE) · artifact.
const MODULE_CACHE_HEADER: usize = 8 + 32 + 16 + 32 + 8;

/// Whether `$VL_NO_CACHE` turns off the cache `scope` names: `modules` (compiled user modules) or
/// `compile` (whole-compile results). Its value is `1` or `all` for every cache, or a comma list
/// of scopes; empty or `0` is none. The seed's own cache is never off: without it every `vl`
/// invocation would recompile the compiler. `VL_NO_COMPILE_CACHE=1` and `VL_COMPILE_CACHE=0`
/// still mean `compile`, with a warning.
pub(crate) fn cache_off(scope: &str) -> bool {
    let named = std::env::var("VL_NO_CACHE").is_ok_and(|v| no_cache_names(&v, scope));
    if named || scope != "compile" {
        return named;
    }
    if std::env::var_os("VL_NO_COMPILE_CACHE").is_some_and(|v| !v.is_empty() && v != "0") {
        renamed_env("VL_NO_COMPILE_CACHE=1", "VL_NO_CACHE=compile");
        return true;
    }
    if std::env::var_os("VL_COMPILE_CACHE").is_some_and(|v| v == "0") {
        renamed_env("VL_COMPILE_CACHE=0", "VL_NO_CACHE=compile");
        return true;
    }
    false
}

/// Whether a `$VL_NO_CACHE` value names `scope` (`cache_off`).
pub(crate) fn no_cache_names(v: &str, scope: &str) -> bool {
    let v = v.trim();
    !v.is_empty() && v != "0" && (v == "1" || v == "all" || v.split(',').any(|s| s.trim() == scope))
}

/// One stderr line per process for each renamed cache variable still in use.
fn renamed_env(old: &str, new: &str) {
    static SAID: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
    let mut said = SAID.lock().unwrap_or_else(|e| e.into_inner());
    if !said.iter().any(|s| s == old) {
        said.push(old.to_string());
        eprintln!("vl: `{old}` is renamed `{new}`; the old name will be removed");
    }
}

/// `$VL_CACHE_TRACE=1`: one stderr line per user-module lookup — `hit`, `miss`,
/// `rejected (<why>)` or `off` — for tests and for diagnosing a cache that is not
/// paying off, and `vl: seed cache compile: <path>` when this process compiles the seed
/// for its cache (`cached_module`). Silent otherwise.
fn module_cache_trace(what: &str, path: Option<&std::path::Path>) {
    if std::env::var_os("VL_CACHE_TRACE").is_some_and(|v| !v.is_empty() && v != "0") {
        match path {
            Some(p) => eprintln!("vl: module cache {what}: {}", p.display()),
            None => eprintln!("vl: module cache {what}"),
        }
    }
}

pub(crate) fn sha256(bytes: &[u8]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(bytes).into()
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Modules up to this many bytes validate and compile on a one-thread rayon pool of the
/// calling thread's own: wasmtime fans functions out over the global pool, whose woken
/// threads only spin for a module of a few functions. Larger modules keep the fan-out.
/// docs/internals/cli-design.md.
const SERIAL_COMPILE_MAX_BYTES: usize = 64 << 10;

/// Run `f`, a validation or compile of a `len`-byte module, on the pool its size calls for.
/// An explicit `$RAYON_NUM_THREADS` sizes the global pool and is used for every module.
pub(crate) fn by_module_size<R: Send>(len: usize, f: impl FnOnce() -> R + Send) -> R {
    thread_local! {
        static SERIAL: Option<rayon::ThreadPool> =
            rayon::ThreadPoolBuilder::new().num_threads(1).build().ok();
    }
    let explicit = std::env::var_os("RAYON_NUM_THREADS").is_some_and(|v| !v.is_empty());
    if len > SERIAL_COMPILE_MAX_BYTES || explicit {
        return f();
    }
    SERIAL.with(|pool| match pool {
        Some(pool) => pool.install(f),
        None => f(),
    })
}

/// Compile a USER module (`Module::new`), through the on-disk cache when one is
/// available. A module the engine refuses returns `Module::new`'s own error, exactly
/// as uncached; every cache failure is silent and falls back to compiling.
pub(crate) fn user_module(engine: &Engine, bytes: &[u8]) -> wasmtime::Result<Module> {
    cached_user_module(engine, bytes, || Module::new(engine, bytes))
}

/// `user_module`'s cache around `compile`, which builds the module from `bytes`: a
/// `std:wasm` guest passes `Module::from_binary`, which takes no text.
pub(crate) fn cached_user_module(
    engine: &Engine,
    bytes: &[u8],
    compile: impl Fn() -> wasmtime::Result<Module> + Sync,
) -> wasmtime::Result<Module> {
    if cache_off("modules") {
        module_cache_trace("off", None);
        return by_module_size(bytes.len(), || compile());
    }
    let Some(root) = user_cache_root() else {
        return by_module_size(bytes.len(), || compile());
    };
    // Both levels: files live in `modules/`, and whoever controls `root` can swap it.
    let dir = root.join("modules");
    if private_cache_dir(&root).is_err() || private_cache_dir(&dir).is_err() {
        module_cache_trace("rejected (unsafe dir)", Some(&dir));
        return by_module_size(bytes.len(), || compile());
    }
    let wasm_hash = sha256(bytes);
    let tag = engine_cache_tag(engine);
    let path = dir.join(format!("{}-{tag}.cwasm", hex(&wasm_hash)));
    match read_module_cache(engine, &path, &wasm_hash, &tag) {
        Ok(module) => {
            module_cache_trace("hit", Some(&path));
            touch_lru(&path);
            return Ok(module);
        }
        Err(Some(why)) => module_cache_trace(&format!("rejected ({why})"), Some(&path)),
        Err(None) => module_cache_trace("miss", Some(&path)),
    }
    let module = by_module_size(bytes.len(), || compile())?;
    if let Ok(artifact) = module.serialize() {
        write_module_cache(&path, &wasm_hash, &tag, &artifact);
        prune_user_cache(&path);
    }
    Ok(module)
}

/// Load a cache entry, or say why not: `Err(None)` is an ordinary miss (no file),
/// `Err(Some(why))` an entry that exists and failed a check — it is then recompiled
/// and overwritten.
///
/// SAFETY of the `deserialize` below: wasmtime documents that deserializing bytes it
/// did not produce is undefined behaviour, and that its own header check (version,
/// target, engine configuration) is NOT a defence against corruption. Every byte
/// handed to it here has passed an exact SHA-256 comparison against the digest this
/// host stored when it serialized that artifact under this engine tag for this wasm,
/// so what reaches wasmtime is byte-for-byte what `Module::serialize` produced. The
/// digest is not a MAC: a writer that recomputes it can forge an entry. Precondition,
/// checked by the caller (`private_cache_dir`): only this user can write the directory,
/// so such a writer already had the power to replace the `vl` binary.
fn read_module_cache(
    engine: &Engine,
    path: &std::path::Path,
    wasm_hash: &[u8; 32],
    tag: &str,
) -> std::result::Result<Module, Option<&'static str>> {
    let file = std::fs::read(path).map_err(|_| None)?;
    if file.len() < MODULE_CACHE_HEADER || &file[..8] != MODULE_CACHE_MAGIC {
        return Err(Some("bad header"));
    }
    if &file[8..40] != wasm_hash || &file[40..56] != tag.as_bytes() {
        return Err(Some("key mismatch"));
    }
    let len = u64::from_le_bytes(file[88..96].try_into().unwrap());
    let artifact = &file[MODULE_CACHE_HEADER..];
    if len != artifact.len() as u64 {
        return Err(Some("truncated"));
    }
    if file[56..88] != sha256(artifact) {
        return Err(Some("digest mismatch"));
    }
    let module =
        unsafe { Module::deserialize(engine, artifact) }.map_err(|_| Some("incompatible"))?;
    // LRU: a hit makes the entry young again. Throttled to once a minute so a hot
    // entry costs no write per run; best-effort (a read-only dir just ages).
    let stale = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age.as_secs() >= 60);
    if stale {
        if let Ok(f) = std::fs::OpenOptions::new().write(true).open(path) {
            let _ = f.set_modified(std::time::SystemTime::now());
        }
    }
    Ok(module)
}

/// Publish an entry atomically: write a temp file unique to this process AND thread
/// (`vl test` compiles on several), then rename it into place, so a concurrent reader
/// sees the whole old file or the whole new one. Best-effort.
fn write_module_cache(path: &std::path::Path, wasm_hash: &[u8; 32], tag: &str, artifact: &[u8]) {
    static SEQ: AtomicUsize = AtomicUsize::new(0);
    let mut file = Vec::with_capacity(MODULE_CACHE_HEADER + artifact.len());
    file.extend_from_slice(MODULE_CACHE_MAGIC);
    file.extend_from_slice(wasm_hash);
    file.extend_from_slice(tag.as_bytes());
    file.extend_from_slice(&sha256(artifact));
    file.extend_from_slice(&(artifact.len() as u64).to_le_bytes());
    file.extend_from_slice(artifact);
    if file.len() != MODULE_CACHE_HEADER + artifact.len() {
        return; // a tag that is not 16 bytes would misplace every field after it
    }
    let tmp = path.with_extension(format!(
        "{}.{}.tmp",
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    if std::fs::write(&tmp, &file).is_err() || std::fs::rename(&tmp, path).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
}

/// Bring the whole user cache back under `cache_max_bytes` by deleting the least-recently-used
/// entries (`*.cwasm` with a seed sidecar's `*.ok`, `*.m`, `*.r`) across `modules/`, `compile/`, `args/` and the seed caches,
/// oldest mtime first (a hit makes its entry young through `touch_lru`; `ours`, just written, is
/// never a candidate), plus temp files a killed process left more than an hour ago. Called only
/// after a miss wrote an entry, so the warm path never lists a directory, and it passes unless
/// the root's `.last-prune` stamp is missing or older than `CACHE_PRUNE_EVERY`. Two processes
/// pruning at once is harmless.
pub(crate) fn prune_user_cache(ours: &std::path::Path) {
    let Some(root) = user_cache_root() else { return };
    let stamp = root.join(".last-prune");
    let recent = std::fs::metadata(&stamp)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age < CACHE_PRUNE_EVERY);
    if recent || std::fs::write(&stamp, b"").is_err() {
        return;
    }
    let mut dirs = vec![root.clone(), root.join("modules"), root.join("compile"), root.join("args"), root.join("seed")];
    // An explicit `$VL_SEED_CACHE_DIR` outside the root is its owner's to bound (CI's is per job).
    if let Some(d) = seed_cache_dir().filter(|d| d.starts_with(&root) && !dirs.contains(d)) {
        dirs.push(d);
    }
    let mut live: Vec<(std::time::SystemTime, u64, std::path::PathBuf)> = Vec::new();
    for dir in &dirs {
        let Ok(entries) = std::fs::read_dir(dir) else { continue };
        for e in entries.flatten() {
            let path = e.path();
            let Ok(meta) = e.metadata() else { continue };
            let Ok(mtime) = meta.modified() else { continue };
            if !meta.is_file() {
                continue;
            }
            let name = e.file_name();
            let name = name.to_string_lossy();
            if name.ends_with(".tmp") {
                if mtime.elapsed().is_ok_and(|a| a.as_secs() > 3600) {
                    let _ = std::fs::remove_file(&path);
                }
            } else if name.ends_with(".ok") && !path.with_extension("cwasm").exists() {
                let _ = std::fs::remove_file(&path);
            } else if [".cwasm", ".m", ".r"].iter().any(|s| name.ends_with(s)) && path != ours {
                live.push((mtime, meta.len(), path));
            }
        }
    }
    let max = cache_max_bytes();
    let ours_len = std::fs::metadata(ours).map_or(0, |m| m.len());
    let mut total: u64 = ours_len + live.iter().map(|e| e.1).sum::<u64>();
    if total <= max {
        return;
    }
    live.sort_by(|a, b| a.0.cmp(&b.0)); // oldest first
    for (_, len, path) in live {
        if total <= max {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            total -= len;
            let _ = std::fs::remove_file(sidecar_memo(&path));
        }
    }
}

/// Make a cache entry young again for `prune_user_cache`, at most once a minute: an entry in
/// daily use is only read, so without this its mtime would stay its write time.
pub(crate) fn touch_lru(path: &std::path::Path) {
    let stale = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age.as_secs() >= 60);
    if stale {
        if let Ok(f) = std::fs::OpenOptions::new().write(true).open(path) {
            let _ = f.set_modified(std::time::SystemTime::now());
        }
    }
}
