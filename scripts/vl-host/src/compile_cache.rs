// The whole-compile file cache, stage S1 of docs/internals/incremental-compilation-design.md
// (§4.1, §4.2). On by default outside CI: `VL_COMPILE_CACHE=0` or `VL_NO_COMPILE_CACHE=1` turns
// it off, `$CI` set turns it off unless `VL_COMPILE_CACHE=1`.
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
use std::path::{Path, PathBuf};

use super::{hex, private_cache_dir, prune_cache_dir, sha256, user_cache_root};

/// The exit code of a `VL_COMPILE_CACHE_VERIFY=1` mismatch: a cache defect, not a compiler
/// crash (70), so the two stay separable in a report.
pub const EXIT_CACHE_MISMATCH: i32 = 71;

/// The default `$VL_COMPILE_CACHE_MAX_MB`: one large project's test run stores ~290 MiB, so a
/// smaller bound had dev, release and test builds evicting each other.
const DEFAULT_MAX_MB: u64 = 4096;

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
/// `VL_INST_KEYS` the instance-key shadow (STORE A0), `VL_PLACE_SIG` the place-class audit,
/// `VL_TY_CENSUS` the substitution census
/// (INST P4), `VL_TOUCH_SET` each function's touch set, and
/// `VL_ID_SHADOW` prints the identity shadow's rows (its mode 2 also moves the output),
/// `VL_CHECK_COST` the checker's passes and arena size,
/// `VL_CLS_CENSUS` prints the classifier phase census, `VL_IR_SHADOW` the IR shadow's rows, and
/// `VL_IR_GRAPH` adds the IR analyses' rows to them, as `VL_FNREP_SHADOW` adds FNREP R1's and
/// `VL_INST_SHADOW` INST B0's (which also moves the output).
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
            | "VL_PLACE_SIG"
            | "VL_TY_CENSUS"
            | "VL_TOUCH_SET"
            | "VL_ID_SHADOW"
            | "VL_CLS_CENSUS"
            | "VL_IR_SHADOW"
            | "VL_IR_GRAPH"
            | "VL_INST_SHADOW"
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
    match std::env::var_os("VL_COMPILE_CACHE") {
        Some(v) if v == "0" => return Err("VL_COMPILE_CACHE=0".to_string()),
        Some(v) if v == "1" => {}
        _ if in_ci() => return Err("CI".to_string()),
        _ => {}
    }
    if env_on("VL_NO_COMPILE_CACHE") {
        return Err("VL_NO_COMPILE_CACHE".to_string());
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

/// Make an entry young again for the LRU prune, at most once a minute.
fn touch(path: &Path) {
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

/// The soft size `<cache>/compile/` is pruned back to: `$VL_COMPILE_CACHE_MAX_MB` MiB,
/// default 4096.
fn max_bytes() -> u64 {
    std::env::var("VL_COMPILE_CACHE_MAX_MB")
        .ok()
        .and_then(|v| v.trim().parse::<u64>().ok())
        .unwrap_or(DEFAULT_MAX_MB)
        .saturating_mul(1 << 20)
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
            touch(&mpath);
            touch(&rpath);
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
        prune_cache_dir(&self.dir, &rpath, &[".m", ".r"], max_bytes());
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
    use super::*;

    #[test]
    fn default_limit_is_4096_mib() {
        assert_eq!(DEFAULT_MAX_MB, 4096);
    }
}
