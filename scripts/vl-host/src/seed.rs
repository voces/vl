//! Resolving and loading the compiler seed and std: where each comes from, the seed's identity
//! memo, its Cranelift sidecar cache, and `vl seed` / `vl std`.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use wasmtime::*;
use crate::{CommandLine, from_compiler, note_seed_size, ON_SEED_STACK_THREAD, std_embedded, Style};
use crate::compile::read_utf8;
use crate::compile_cache::{hex, prune_user_cache, sha256, touch_lru};
use crate::engine::{
    arm_guest_fuel, arm_seed_store, copying_seed_engine, gc_stats_on, guest_fuel_on,
    guest_profile_path, start_guest_profile,
};
use crate::pump::check_seed_abi;

/// A `std/` directory is VL's own if it holds the modules `std/` is required to
/// have. The marker exists for the DEVELOPMENT-TREE search below, which would
/// otherwise happily adopt any unrelated directory called `std` sitting above the
/// binary (`/usr/include/std`, a vendored C++ tree, …) and then report every
/// `std:` import as a missing module rather than as the wrong directory.
fn is_vl_std(dir: &std::path::Path) -> bool {
    dir.join("array.vl").is_file() && dir.join("test.vl").is_file()
}

/// Whether THIS binary is a DISTRIBUTION artifact.
///
/// `--features embed-seed` bakes the compiler seed in, and a binary carrying its
/// own seed is by definition the shipped one rather than a checkout's build
/// output — so the same flag decides that the filesystem is not consulted for a
/// seed or for std (D1573, D1574). A development build keeps both filesystem
/// rungs, because that is how the repo's own scripts drive a freshly built seed
/// and the tree they are editing.
const DISTRIBUTION: bool = cfg!(feature = "embed-seed");

/// A DEVELOPMENT TREE: a VL checkout, holding both the compiler sources and a real
/// `std/`. Two markers rather than one, because `std/` alone is also what a
/// release layout has beside a pinned binary — and adopting THAT is the silent
/// pairing D1573 is about. This predicate names the tree someone is WORKING in.
fn is_dev_tree(dir: &std::path::Path) -> bool {
    dir.join("compiler").join("entry.vl").is_file() && is_vl_std(&dir.join("std"))
}

/// The development checkout this binary was built in — the nearest ancestor of the
/// EXE that is one — or `None` on a distribution build, which never has one.
///
/// A walk rather than a fixed depth: `../../../..` was a property of one build
/// layout (`scripts/vl-host/target/release/vl`), and a binary copied or symlinked
/// to any other depth silently resolved NO std at all.
fn dev_tree() -> Option<&'static std::path::Path> {
    static TREE: std::sync::OnceLock<Option<std::path::PathBuf>> = std::sync::OnceLock::new();
    TREE.get_or_init(|| {
        if DISTRIBUTION {
            return None;
        }
        let exe = std::env::current_exe().ok()?;
        let dir = exe.parent()?;
        dir.ancestors()
            .find(|a| is_dev_tree(a))
            .map(|p| p.to_path_buf())
    })
    .as_deref()
}

/// Where `std:` sources come from for this process.
pub(crate) enum StdSource {
    Dir(std::path::PathBuf),
    Embedded,
}

/// WHY that source was chosen. `vl --version` and `vl std` name it, so "which std
/// is this binary actually using" is a question with an answer rather than a
/// guess about the machine it is running on.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum StdOrigin {
    Env,      // $VL_STD
    DevTree,  // the checkout the exe sits in
    Embedded, // baked into this binary by `vl run scripts/gen-std.vl`
}

impl StdOrigin {
    pub(crate) fn label(self) -> &'static str {
        match self {
            StdOrigin::Env => "$VL_STD override",
            StdOrigin::DevTree => "development tree",
            StdOrigin::Embedded => "embedded in this binary",
        }
    }
}

/// The resolved std source, decided ONCE per process (the announcement below must
/// print once, and every `std:` import asks this).
///
/// A distribution binary ANNOUNCES an override, because the silence is the defect:
/// a released `vl` reading some other checkout's `std/` compiles a program against
/// sources its seed never saw, and nothing said so. A development build does not
/// announce — it IS the exception, `$VL_STD` is how its own gates pin the tree
/// under test, and `vl --version` reports the answer either way.
pub(crate) fn std_source() -> &'static (StdSource, StdOrigin) {
    static SOURCE: std::sync::OnceLock<(StdSource, StdOrigin)> = std::sync::OnceLock::new();
    SOURCE.get_or_init(|| {
        if let Some(dir) = std::env::var_os("VL_STD") {
            let dir = std::path::PathBuf::from(dir);
            if DISTRIBUTION {
                eprintln!("vl: using std from $VL_STD ({})", dir.display());
            }
            return (StdSource::Dir(dir), StdOrigin::Env);
        }
        if let Some(tree) = dev_tree() {
            return (StdSource::Dir(tree.join("std")), StdOrigin::DevTree);
        }
        note_ignored_sibling_std();
        (StdSource::Embedded, StdOrigin::Embedded)
    })
}

/// A `std/` sitting beside a distribution binary is a PIN FROM THE OLD LAYOUT —
/// two files copied, the binary and its sources. It is no longer read (the binary
/// carries its own), and going silently inert is the same failure mode in reverse,
/// so say it once and name both fixes.
fn note_ignored_sibling_std() {
    let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|p| p.to_path_buf()))
    else {
        return;
    };
    if !dir.join("std").is_dir() {
        return;
    }
    eprintln!(
        "note: ignoring the `std/` beside this binary — this `vl` carries its own std \
         (`vl std --hash`).\n      Delete it, or set $VL_STD to use it deliberately."
    );
}

/// The embedded source of `std:<name>`, or `None` when this binary carries no such
/// module. `STD_MODULES` is generated sorted, so the lookup is a binary search.
fn embedded_std(name: &str) -> Option<&'static str> {
    std_embedded::STD_MODULES
        .binary_search_by_key(&name, |(n, _)| n)
        .ok()
        .map(|i| std_embedded::STD_MODULES[i].1)
}

/// Read the source of `std:<name>`, and on failure explain — ONCE per process —
/// where the host actually looked.
///
/// The guest raises `Cannot resolve import "std:test" (no module std:test)`, which
/// is true but reads as "VL has no such module" when the real cause is "this binary
/// was pointed at a directory that is not VL's std". The host is the only side that
/// knows where it read from, so it is the only side that can name it; the guest
/// diagnostic stays exactly as it is and this rides alongside on stderr.
pub(crate) fn read_std_module(name: &str) -> Option<String> {
    let (source, origin) = std_source();
    let found = match source {
        StdSource::Dir(d) => read_utf8(&d.join(format!("{name}.vl"))),
        StdSource::Embedded => embedded_std(name).map(str::to_string),
    };
    if found.is_none() {
        static EXPLAINED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if !EXPLAINED.swap(true, std::sync::atomic::Ordering::Relaxed) {
            match source {
                StdSource::Dir(d) => {
                    eprintln!(
                        "note: `std:{name}` was not found at {} ({})",
                        d.join(format!("{name}.vl")).display(),
                        origin.label()
                    );
                    if !d.is_dir() {
                        eprintln!("      that directory does not exist");
                    }
                    if *origin == StdOrigin::Env {
                        eprintln!(
                            "      unset $VL_STD to use the std embedded in this binary \
                             (`vl std --list`)"
                        );
                    }
                }
                StdSource::Embedded => eprintln!(
                    "note: this `vl` carries {} std modules and `std:{name}` is not one \
                     — see `vl std --list`",
                    std_embedded::STD_MODULES.len()
                ),
            }
        }
    }
    found
}

/// The identity of a std TREE, as 16 hex digits: FNV-1a 64 over
/// `<name>\0<byte length>\0<source>\0` per module, in sorted name order.
///
/// `stdHash` in scripts/gen-std.vl computes the same digest over the same tree,
/// and tests/vl/std_cmd.test.vl compares the two — so the answer this prints is
/// cross-checked against an independent implementation rather than trusted. The
/// length joins the fields so no rename can forge another tree's digest. Not
/// cryptographic: it answers "is this the std that binary was built with".
pub(crate) fn std_hash<'a>(modules: impl Iterator<Item = (&'a str, &'a [u8])>) -> String {
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let feed = |bytes: &[u8], h: &mut u64| {
        for b in bytes {
            *h = (*h ^ *b as u64).wrapping_mul(PRIME);
        }
    };
    for (name, src) in modules {
        feed(name.as_bytes(), &mut h);
        feed(b"\0", &mut h);
        feed(src.len().to_string().as_bytes(), &mut h);
        feed(b"\0", &mut h);
        feed(src, &mut h);
        feed(b"\0", &mut h);
    }
    format!("{h:016x}")
}

/// The identity of a compiler SEED, as 16 hex digits — `std_hash`'s own fold,
/// applied to the one blob a seed is. A byte COUNT alone cannot tell two seeds
/// apart when they happen to match; this can, without a second hasher.
pub(crate) fn seed_hash(bytes: &[u8]) -> String {
    std_hash(std::iter::once(("seed", bytes)))
}

/// Every `.vl` under `dir` (recursive), as `(std:`-less name, source bytes)` sorted
/// by name — the shape `std_hash` folds, and the same walk `collectStdSources` in
/// scripts/gen-std.vl makes over the tree.
fn read_std_dir(dir: &std::path::Path) -> Vec<(String, Vec<u8>)> {
    fn walk(dir: &std::path::Path, prefix: &str, out: &mut Vec<(String, Vec<u8>)>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = e.path();
            if path.is_dir() {
                walk(&path, &format!("{prefix}{name}/"), out);
            } else if let Some(stem) = name.strip_suffix(".vl") {
                if let Ok(bytes) = std::fs::read(&path) {
                    out.push((format!("{prefix}{stem}"), bytes));
                }
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, "", &mut out);
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// The resolved std as `(name, source bytes)` pairs — a directory read, or this
/// binary's own copy. What `vl --version` and `vl std` count and hash.
pub(crate) fn resolved_std_modules() -> Vec<(String, Vec<u8>)> {
    match &std_source().0 {
        StdSource::Dir(d) => read_std_dir(d),
        StdSource::Embedded => std_embedded::STD_MODULES
            .iter()
            .map(|(n, s)| ((*n).to_string(), s.as_bytes().to_vec()))
            .collect(),
    }
}

/// The digest of this binary's OWN std copy — the one `vl std --list/--hash/--dump`
/// speak for, whatever the resolution above picked.
pub(crate) fn embedded_std_hash() -> String {
    std_hash(
        std_embedded::STD_MODULES
            .iter()
            .map(|(n, s)| (*n, s.as_bytes())),
    )
}

/// Where the compiler seed bytes come from: a path on disk (the dev/CI default,
/// cached via a `.cwasm` sidecar) or bytes baked into THIS binary at build time (a
/// release build with `--features embed-seed`, so the shipped `vl` is a single
/// self-contained file with no out-of-band asset).
#[derive(Clone)]
pub(crate) enum CompilerSource {
    Path(String),
    Embedded(&'static EmbeddedSeed),
}

/// The seed baked into this binary, zstd-compressed; its length and SHA-256 are baked beside it
/// so the cache keys never decompress, and `bytes` decompresses once, on the compile fallback.
pub(crate) struct EmbeddedSeed {
    packed: &'static [u8],
    len: usize,
    sha: &'static str,
    plain: std::sync::OnceLock<Vec<u8>>,
}

impl EmbeddedSeed {
    pub(crate) fn len(&self) -> usize {
        self.len
    }

    pub(crate) fn sha256(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        for (i, o) in out.iter_mut().enumerate() {
            *o = u8::from_str_radix(&self.sha[2 * i..2 * i + 2], 16).unwrap_or(0);
        }
        out
    }

    pub(crate) fn bytes(&self) -> &[u8] {
        self.plain.get_or_init(|| {
            zstd::bulk::decompress(self.packed, self.len).expect("the embedded seed is corrupt")
        })
    }
}

#[cfg(feature = "embed-seed")]
static EMBEDDED_SEED: EmbeddedSeed = EmbeddedSeed {
    packed: include_bytes!(concat!(env!("OUT_DIR"), "/vl-compiler.wasm.zst")),
    len: match usize::from_str_radix(env!("VL_SEED_LEN"), 10) {
        Ok(n) => n,
        Err(_) => panic!("VL_SEED_LEN"),
    },
    sha: env!("VL_SEED_SHA256"),
    plain: std::sync::OnceLock::new(),
};

/// The embedded seed precompiled for this target's baseline CPU (`vl seed --precompile`),
/// empty when the release build carried none. `PRECOMPILED_MAGIC`, the seed's
/// `$VL_SEED_KEY`, then the zstd-compressed `Module::serialize` output.
#[cfg(feature = "embed-seed")]
static EMBEDDED_PRECOMPILED: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/seed-precompiled.bin"));

const PRECOMPILED_MAGIC: &[u8; 8] = b"VLPRE001";

/// The compressed artifact inside `EMBEDDED_PRECOMPILED`, when this binary carries one for
/// the seed it embeds.
fn embedded_precompiled() -> Option<&'static [u8]> {
    #[cfg(feature = "embed-seed")]
    {
        let b = EMBEDDED_PRECOMPILED;
        (b.len() > 24
            && &b[..8] == PRECOMPILED_MAGIC
            && &b[8..24] == env!("VL_SEED_KEY").as_bytes())
        .then(|| &b[24..])
    }
    #[cfg(not(feature = "embed-seed"))]
    {
        None
    }
}

/// Set only by `vl seed --precompile`: the target triple the seed engine compiles for, and
/// the Cranelift preset naming its baseline CPU. `pin_seed_isa` reads it.
pub(crate) static PRECOMPILE_TARGET: std::sync::OnceLock<(String, Option<&'static str>)> =
    std::sync::OnceLock::new();

/// The CPU every shipped binary of an architecture may assume: x86-64-v2 (SSE4.2, POPCNT,
/// CMPXCHG16B, every x86-64 CPU since 2009) and the aarch64 base ISA. A newer CPU still
/// runs the artifact; one older than the preset fails wasmtime's load check and compiles.
fn precompile_baseline(triple: &str) -> Result<Option<&'static str>> {
    match triple.split('-').next() {
        Some("x86_64") => Ok(Some("x86-64-v2")),
        Some("aarch64") => Ok(None),
        _ => bail!("vl seed --precompile: no baseline CPU for `{triple}` (x86_64-* or aarch64-*)"),
    }
}

/// `vl seed --precompile <triple> --out <path>`: compile `seed` for `triple`'s baseline CPU
/// under the engine `vl build` and `vl run` use, and write it in the form `build.rs` embeds
/// (`$VL_EMBED_PRECOMPILED`). A knob that changes that engine is refused, since the artifact
/// would then match no default run.
fn precompile_seed(seed: &[u8], triple: &str, out: &str) -> Result<()> {
    for var in [
        "VL_ISA",
        "VL_COMPILE_GC",
        "VL_COMPILE_GC_HEAP",
        "VL_SEED_STACK",
        "VL_FUEL",
        "VL_PROFILE_GUEST",
    ] {
        if std::env::var_os(var).is_some_and(|v| !v.is_empty()) {
            bail!("vl seed --precompile: unset ${var}; the artifact must match a default run's engine");
        }
    }
    PRECOMPILE_TARGET
        .set((triple.to_string(), precompile_baseline(triple)?))
        .map_err(|_| Error::msg("vl seed --precompile: the target is already set"))?;
    let engine = copying_seed_engine()?;
    // `precompile_module`, not `Module::from_binary`: the target may not be this machine.
    let artifact = engine
        .precompile_module(seed)
        .map_err(|e| e.context("precompiling the compiler seed"))?;
    let mut key: u64 = 0xcbf2_9ce4_8422_2325;
    for b in seed {
        key = (key ^ *b as u64).wrapping_mul(0x0000_0100_0000_01b3);
    }
    let mut file = PRECOMPILED_MAGIC.to_vec();
    file.extend_from_slice(format!("{key:016x}").as_bytes());
    file.extend(zstd::bulk::compress(&artifact, 19)?);
    std::fs::write(out, &file).map_err(|e| Error::from(e).context(format!("writing `{out}`")))?;
    eprintln!(
        "vl: precompiled the seed for {triple}: {} bytes, {} compressed",
        artifact.len(),
        file.len()
    );
    Ok(())
}

/// The compiled-in seed, present only when built with `--features embed-seed`.
fn embedded_seed() -> Option<&'static EmbeddedSeed> {
    #[cfg(feature = "embed-seed")]
    {
        Some(&EMBEDDED_SEED)
    }
    #[cfg(not(feature = "embed-seed"))]
    {
        None
    }
}

/// A short stable token naming the ENGINE CONFIGURATION a compiled module belongs to.
///
/// A serialized module only deserializes into an engine whose config matches the one
/// that compiled it, and this host builds SEVERAL from the same seed: the copying engine
/// that `build`, `run` and the CLI pump share, `run --batch`'s and the self-compile's
/// null-collector one, and a fuel-metered twin of each. The collector is part of the
/// compiled code (it decides the GC barriers Cranelift emits). Every cache path is therefore
/// keyed on this token, so each configuration gets its OWN entry and all of them stay
/// warm — one shared path instead has alternating commands overwrite each other and
/// pay a full Cranelift recompile of the seed per alternation, a fixed cost that
/// dwarfs the work of a small program.
///
/// wasmtime's own compatibility hash is the authority on which engines can share a
/// compiled artifact ("if this Hash matches, binaries from one are guaranteed to
/// deserialize in the other"), so the token tracks exactly what deserialization
/// checks — including the wasmtime version and target — rather than a hand-listed
/// subset that would drift. It is only a cache KEY: a collision or a hash that shifts
/// between builds costs one recompile, never correctness.
pub(crate) fn engine_cache_tag(engine: &Engine) -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    engine.precompile_compatibility_hash().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// A seed's IDENTITY, as 16 hex digits — the on-disk counterpart of `build.rs`'s
/// `$VL_SEED_KEY`, which bakes the same thing for the EMBEDDED seed (where there is
/// no file to read at startup). The two live in different directories and are never
/// compared, so they need not agree, and this one does not: it is FNV-1a over 8-byte
/// WORDS in four independent lanes, because the byte-at-a-time form is one serial
/// multiply chain (measured; `docs/internals/perf-opportunities-2026-09.md` item 4).
/// A warm run does not compute it at all: `seed_identity` reads it from the stat memo.
///
/// It only has to be stable and collision-free across seeds, never cryptographic: a
/// collision costs one wrong-cache deserialize, which `cached_module` already falls
/// through to a recompile.
pub(crate) fn seed_content_key(bytes: &[u8]) -> String {
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    let mut h = [0xcbf2_9ce4_8422_2325u64; 4];
    let mut chunks = bytes.chunks_exact(32);
    for c in &mut chunks {
        for (l, lane) in h.iter_mut().enumerate() {
            let w = u64::from_le_bytes(c[l * 8..l * 8 + 8].try_into().unwrap());
            *lane = (*lane ^ w).wrapping_mul(PRIME);
        }
    }
    // The length joins the lanes, so a truncation cannot land on the same key.
    let mut acc = h[0] ^ h[1].rotate_left(16) ^ h[2].rotate_left(32) ^ h[3].rotate_left(48);
    acc = (acc ^ bytes.len() as u64).wrapping_mul(PRIME);
    for b in chunks.remainder() {
        acc = (acc ^ *b as u64).wrapping_mul(PRIME);
    }
    format!("{acc:016x}")
}

/// The on-disk seed's compilation cache directory: `$VL_SEED_CACHE_DIR`, else `seed/` under
/// the user cache root. Never beside the seed: a checkout the user cloned could ship a
/// sidecar there, and a sidecar is native code. Both levels must pass `private_cache_dir`; a
/// directory that fails runs the seed uncached, with one line saying why. Separate from the
/// root so a test's private `$VL_CACHE_DIR` (the module cache) still shares one warm seed.
pub(crate) fn seed_cache_dir() -> Option<std::path::PathBuf> {
    let var = std::env::var_os("VL_SEED_CACHE_DIR").filter(|v| !v.is_empty());
    let (dirs, dir) = match var {
        Some(d) => {
            let d = std::path::PathBuf::from(d);
            (vec![d.clone()], d)
        }
        None => {
            let root = user_cache_root()?;
            let d = root.join("seed");
            (vec![root, d.clone()], d)
        }
    };
    for d in &dirs {
        if let Err(why) = private_cache_dir(d) {
            eprintln!("vl: not caching the compiler in `{}`: {why}", d.display());
            return None;
        }
    }
    Some(dir)
}

/// Where the EMBEDDED seed's compilation cache lives — the sidecar's counterpart for
/// bytes that have no path of their own. A distributed `vl` has no `build/` next to
/// it, so without this every invocation re-runs Cranelift over the whole ~1 MB seed
/// (seconds, not milliseconds); with it, that cost is paid once per machine.
///
/// The file is CONTENT-KEYED on `$VL_SEED_KEY` (baked by `build.rs`) and on `tag` (the
/// engine configuration), so two `vl` binaries carrying different seeds never collide,
/// an upgraded binary simply misses instead of loading something stale, and the
/// engine configurations do not evict each other.
///
/// Directory, first hit wins: `$VL_CACHE_DIR` · `$XDG_CACHE_HOME/vl` ·
/// `$HOME/.cache/vl` · `%LOCALAPPDATA%\vl`. `None` (no home, no XDG) means "run
/// uncached" — correct, just slow, which is the right failure for a cache.
fn seed_cache_path(tag: &str) -> Option<std::path::PathBuf> {
    #[cfg(not(feature = "embed-seed"))]
    {
        // No baked seed, so no `$VL_SEED_KEY` to name a cache with. The on-disk
        // seed's own `.cwasm` sidecar covers this build, and carries `tag` itself.
        let _ = tag;
        None
    }
    #[cfg(feature = "embed-seed")]
    {
        seed_cache_path_impl(tag)
    }
}

#[cfg(feature = "embed-seed")]
fn seed_cache_path_impl(tag: &str) -> Option<std::path::PathBuf> {
    let dir = user_cache_root()?;
    if let Err(why) = private_cache_dir(&dir) {
        // Loud, unlike the module cache: without this entry every invocation recompiles
        // the whole seed, a slowdown of seconds nobody would otherwise explain.
        eprintln!("vl: not caching the compiler in `{}`: {why}", dir.display());
        return None;
    }
    let ours = dir.join(format!("seed-{}-{tag}.cwasm", env!("VL_SEED_KEY")));
    prune_user_cache(&ours);
    Some(ours)
}

/// The user cache directory, first hit wins: `$VL_CACHE_DIR` · `$XDG_CACHE_HOME/vl` ·
/// `$HOME/.cache/vl` · `%LOCALAPPDATA%\vl`. Shared by the embedded seed's cache and the
/// user-module cache (`modules/` under it). Not created here.
pub(crate) fn user_cache_root() -> Option<std::path::PathBuf> {
    let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty());
    Some(if let Some(d) = var("VL_CACHE_DIR") {
        std::path::PathBuf::from(d)
    } else if let Some(d) = var("XDG_CACHE_HOME") {
        std::path::PathBuf::from(d).join("vl")
    } else if let Some(h) = var("HOME") {
        std::path::PathBuf::from(h).join(".cache/vl")
    } else if let Some(d) = var("LOCALAPPDATA") {
        std::path::PathBuf::from(d).join("vl")
    } else {
        return None;
    })
}

/// Create `dir` if missing (mode 0700 on Unix) and say whether files in it may be
/// trusted by `deserialize`: `Ok` only when it is a directory owned by this process's
/// effective user and not writable by group or others. A cache dir someone else made
/// first (a shared `$VL_CACHE_DIR` under /tmp) could hold forged entries, and a forged
/// entry is code execution. On Windows the default `%LOCALAPPDATA%` is per-user and no
/// check is made.
pub(crate) fn private_cache_dir(dir: &std::path::Path) -> std::result::Result<(), &'static str> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, MetadataExt};
        if !dir.is_dir() {
            let _ = std::fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(dir);
        }
        let meta = std::fs::metadata(dir).map_err(|_| "cannot create it")?;
        if !meta.is_dir() {
            return Err("not a directory");
        }
        // SAFETY: geteuid has no preconditions and cannot fail.
        if meta.uid() != unsafe { libc::geteuid() } {
            return Err("owned by another user");
        }
        if meta.mode() & 0o022 != 0 {
            return Err("writable by group or others (`chmod go-w` it, or remove it)");
        }
        Ok(())
    }
    #[cfg(not(unix))]
    {
        std::fs::create_dir_all(dir).map_err(|_| "cannot create it")
    }
}

/// WHY a seed was chosen — the seed half of `StdOrigin`, named by `vl --version`
/// and `vl seed --path`.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum SeedOrigin {
    Flag,     // --compiler <path>
    Env,      // $VL_COMPILER_WASM
    Cwd,      // ./build/vl-compiler.wasm, in a development tree
    DevTree,  // the checkout the exe sits in
    Embedded, // baked into this binary by build.rs
    Missing,  // nothing resolved; the loader will say how to build one
}

impl SeedOrigin {
    pub(crate) fn label(self) -> &'static str {
        match self {
            SeedOrigin::Flag => "--compiler",
            SeedOrigin::Env => "$VL_COMPILER_WASM override",
            SeedOrigin::Cwd => "development tree (current directory)",
            SeedOrigin::DevTree => "development tree",
            SeedOrigin::Embedded => "embedded in this binary",
            SeedOrigin::Missing => "not found",
        }
    }
}

/// Resolve which compiler seed to load, first hit wins:
///   --compiler <path> → $VL_COMPILER_WASM → a DEVELOPMENT tree's
///   build/vl-compiler.wasm → the copy embedded in this binary
/// An EXPLICIT request (flag or env) is honoured strictly — a missing file is an
/// error, never a silent fall-through to the embedded copy. A DISTRIBUTION build
/// skips both development rungs, so the current directory cannot decide which
/// compiler a released `vl` is (D1574: the same binary was two compilers depending
/// on where it was run). With nothing resolved at all, return the default path so
/// the loader emits its build-the-seed hint.
pub(crate) fn resolve_compiler(explicit: Option<String>) -> CompilerSource {
    let (mut source, origin) = resolve_compiler_with_origin(explicit);
    // A development tree's working seed compiles through its native form when one stands for it
    // (`refresh-compiler.sh --native`); an explicit seed is honoured as given.
    if matches!(origin, SeedOrigin::Cwd | SeedOrigin::DevTree) {
        if let CompilerSource::Path(p) = &source {
            if let Some(n) = native_seed_for(p) {
                source = CompilerSource::Path(n);
            }
        }
    }
    if let Ok(mut g) = RESOLVED_SEED.lock() {
        *g = Some(source.clone());
    }
    // Sized HERE, on the one path every subcommand takes, so a compiler-trap
    // banner names the seed that crashed whichever command was running.
    note_seed_size(match &source {
        CompilerSource::Path(p) => std::fs::metadata(p).map(|m| m.len() as usize).unwrap_or(0),
        CompilerSource::Embedded(b) => b.len(),
    });
    source
}

/// The native form of working seed `path` (`<stem>.native.<sha>.wasm`, binaryen `-O3` with
/// inlining, named by the SHA-256 of the seed it was derived from), when the seed's stat memo
/// records that SHA-256, so no call hashes the seed. It runs only on the large seed stack, whose
/// depth its larger frames need, and never in a metered run, whose readings are graded against
/// the plain seed's; `$VL_NATIVE_SEED=0` turns it off. `vl seed`, whose bytes go to V8, never
/// takes it.
pub(crate) fn native_seed_for(path: &str) -> Option<String> {
    if std::env::var("VL_NATIVE_SEED").ok().as_deref() == Some("0")
        || !ON_SEED_STACK_THREAD.load(Ordering::Relaxed)
        || guest_fuel_on()
        || guest_profile_path().is_some()
        || gc_stats_on()
    {
        return None;
    }
    let sha = read_seed_memo(path)?.sha?;
    let p = std::path::Path::new(path);
    let stem = p.file_stem()?.to_str()?;
    let native = p.with_file_name(format!("{stem}.native.{}.wasm", hex(&sha)));
    native.is_file().then(|| native.to_string_lossy().into_owned())
}

/// The seed this command resolved last, so a report rendered after the compile (a trap, an
/// engine-refused module) asks the seed that compiled, `--compiler` included.
pub(crate) static RESOLVED_SEED: Mutex<Option<CompilerSource>> = Mutex::new(None);

/// The seed a report renders with: the one this command resolved, else the default. The argv
/// parse resolves the default first, so this relies on the command's own resolve running later.
pub(crate) fn report_seed() -> CompilerSource {
    RESOLVED_SEED.lock().ok().and_then(|g| g.clone()).unwrap_or_else(|| resolve_compiler(None))
}

pub(crate) fn resolve_compiler_with_origin(explicit: Option<String>) -> (CompilerSource, SeedOrigin) {
    if let Some(p) = explicit {
        return (CompilerSource::Path(p), SeedOrigin::Flag);
    }
    if let Ok(p) = std::env::var("VL_COMPILER_WASM") {
        // Announced for the same reason `$VL_STD` is, and only on the same builds:
        // on a distribution binary an on-disk seed is the exception, and a seed
        // that does not match the std beside it miscompiles at exit 0.
        if DISTRIBUTION {
            static SAID: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
            if !SAID.swap(true, std::sync::atomic::Ordering::Relaxed) {
                eprintln!("vl: using the compiler seed from $VL_COMPILER_WASM ({p})");
            }
        }
        return (CompilerSource::Path(p), SeedOrigin::Env);
    }
    const DEFAULT: &str = "build/vl-compiler.wasm";
    if !DISTRIBUTION {
        if std::path::Path::new(DEFAULT).exists() {
            return (CompilerSource::Path(DEFAULT.to_string()), SeedOrigin::Cwd);
        }
        if let Some(p) = dev_tree().map(|t| t.join(DEFAULT)).filter(|p| p.exists()) {
            return (
                CompilerSource::Path(p.to_string_lossy().into_owned()),
                SeedOrigin::DevTree,
            );
        }
    }
    if let Some(bytes) = embedded_seed() {
        return (CompilerSource::Embedded(bytes), SeedOrigin::Embedded);
    }
    (
        CompilerSource::Path(DEFAULT.to_string()),
        SeedOrigin::Missing,
    )
}

/// `vl seed` — write a development tree's resolved seed to stdout (or `--out`), for a tool that
/// bundles it for V8, or print where it came from with `--path`. An embedded seed is not
/// written: a release binary embeds the native form, which V8 cannot run, so V8 consumers take
/// the published plain seed (docs/architecture/README.md §6). `--precompile`, `--cache-dir` and
/// `--cache-files` serve the native host and answer for any source.
pub(crate) fn seed_cmd(cl: &CommandLine) -> Result<()> {
    // Not `resolve_compiler`: the bytes go to the editor's V8, which the native form's inlining
    // would overflow (`native_seed_for`).
    let source = resolve_compiler_with_origin(cl.owned("compiler")).0;
    let mode = cl.get("mode").unwrap_or_default();
    if mode == "precompile" {
        let triple = cl.get("triple").unwrap_or_default();
        let out = cl.get("out").unwrap_or_default();
        let bytes: Vec<u8> = match &source {
            CompilerSource::Path(p) => std::fs::read(p)
                .map_err(|e| Error::from(e).context(format!("reading seed `{p}`")))?,
            CompilerSource::Embedded(b) => b.bytes().to_vec(),
        };
        return precompile_seed(&bytes, triple, out);
    }
    if mode == "cache-files" {
        // This seed's compiled forms, one per engine configuration, for a script to pack.
        let (Some(dir), CompilerSource::Path(p)) = (seed_cache_dir(), &source) else {
            return Ok(());
        };
        let key = seed_identity(p)
            .map_err(|e| Error::from(e).context(format!("reading seed `{p}`")))?
            .key;
        let prefix = format!("seed-{key}-");
        let mut files: Vec<String> = std::fs::read_dir(&dir)
            .map(|rd| {
                rd.flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .filter(|n| n.starts_with(&prefix) && n.ends_with(".cwasm"))
                    .collect()
            })
            .unwrap_or_default();
        files.sort();
        for f in files {
            println!("{}", dir.join(f).display());
        }
        return Ok(());
    }
    if mode == "cache-dir" {
        match seed_cache_dir() {
            Some(d) => println!("{}", d.display()),
            None => bail!("no usable seed cache directory (set $VL_SEED_CACHE_DIR, or $HOME)"),
        }
        return Ok(());
    }
    if mode == "path" {
        match &source {
            CompilerSource::Path(p) => println!("{p}"),
            CompilerSource::Embedded(_) => println!("embedded"),
        }
        return Ok(());
    }
    // A release binary embeds the native form, which overflows V8's stack on deep nesting, and
    // these bytes go to V8 (docs/architecture/README.md §6).
    let bytes: Vec<u8> = match &source {
        CompilerSource::Path(p) => {
            std::fs::read(p).map_err(|e| Error::from(e).context(format!("reading seed `{p}`")))?
        }
        CompilerSource::Embedded(_) => bail!(
            "this vl writes no seed: the one it embeds is for its own native engine, and a \
             JavaScript engine takes the published seed `vl-compiler.wasm` from \
             https://github.com/voces/vl/releases/tag/seed-latest"
        ),
    };
    // `--out` exists so a build step needs no shell redirect: `deno task` refuses
    // `> file 2>/dev/null`, and a task that silently half-works is worse than a flag.
    if let Some(out) = cl.get("out") {
        if let Some(dir) = std::path::Path::new(out).parent() {
            if !dir.as_os_str().is_empty() {
                std::fs::create_dir_all(dir)?;
            }
        }
        std::fs::write(out, &bytes)
            .map_err(|e| Error::from(e).context(format!("writing seed `{out}`")))?;
        return Ok(());
    }
    // REFUSE TO PAINT A TERMINAL WITH 1.6 MiB OF WASM. Writing binary to a tty is
    // never what anyone meant, and the damage (a wedged terminal) lands before the
    // user can react — so this is an error with the two fixes in it, not a warning
    // after the fact. A pipe or a redirect is not a tty and passes straight through.
    use std::io::{IsTerminal, Write};
    if std::io::stdout().is_terminal() {
        bail!(
            "vl seed writes {} bytes of wasm to stdout, and stdout is a terminal.\n\
             Redirect it, or name a file:\n\
             \x20 vl seed --out vl-compiler.wasm\n\
             \x20 vl seed > vl-compiler.wasm\n\
             Use `vl seed --path` to print where the seed came from instead.",
            bytes.len()
        );
    }
    std::io::stdout().write_all(&bytes)?;
    std::io::stdout().flush()?;
    Ok(())
}

/// `vl std` — the sibling of `vl seed`, for the std this binary carries.
///
/// A pin is one file (D1573), so the sources that used to be copied beside the
/// binary have to be readable OUT of it: `--dump <dir>` writes them, `--list` and
/// `--hash` say what is in there. Those three speak for the EMBEDDED copy, always
/// — a bare `vl std` is the one that answers "and which std will this run use",
/// naming the override when there is one.
pub(crate) fn std_cmd(cl: &CommandLine) -> Result<()> {
    let mode = cl.get("mode").unwrap_or_default();
    if let Some(dir) = cl.get("dir") {
        let root = std::path::Path::new(dir);
        for (name, src) in std_embedded::STD_MODULES {
            let path = root.join(format!("{name}.vl"));
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(&path, src)
                .map_err(|e| Error::from(e).context(format!("writing `{}`", path.display())))?;
        }
        println!(
            "wrote {} std modules to {dir}",
            std_embedded::STD_MODULES.len()
        );
        return Ok(());
    }
    if mode == "hash" {
        println!("{}", embedded_std_hash());
        return Ok(());
    }
    if mode == "list" {
        for (name, src) in std_embedded::STD_MODULES {
            println!("std:{name}\t{} bytes", src.len());
        }
        return Ok(());
    }
    let s = Style::stdout();
    let (d, r) = (s.dim, s.reset);
    let (source, origin) = std_source();
    let modules = resolved_std_modules();
    let hash = std_hash(modules.iter().map(|(n, s)| (n.as_str(), s.as_slice())));
    match source {
        StdSource::Dir(p) => println!("std: {} ({})", p.display(), origin.label()),
        StdSource::Embedded => println!("std: embedded in this binary"),
    }
    println!("     {} modules, {hash}", modules.len());
    let embedded = embedded_std_hash();
    if *origin != StdOrigin::Embedded {
        println!(
            "     embedded: {} modules, {embedded}{}",
            std_embedded::STD_MODULES.len(),
            if embedded == hash {
                " (identical)"
            } else {
                " (DIFFERENT)"
            }
        );
    }
    println!("{d}     vl std --list · vl std --hash · vl std --dump <dir>{r}");
    Ok(())
}

/// Drive the self-hosted compiler module: feed `source` in, call `entry`
/// (`compileSrc` for the full pipeline, `checkSrc` for parse + typecheck only),
/// optionally enabling the `name` custom section (`emit_names`), and return the
/// emitted wasm bytes (empty for a check), or the compiler's own diagnostics as
/// the error (`vl check`'s report, `diag_report`).
/// Load + instantiate the self-hosted compiler module, reusing a `.cwasm` SIDECAR
/// that caches the Cranelift compilation (the dominant fixed cost of every
/// invocation), keyed by the seed's CONTENT and by engine configuration (a separate
/// sidecar per one). Shared by every subcommand that
/// drives the seed (`compile_vl_located`, the pump). `deserialize_file` runs the file as
/// native code; what stands between it and a forged file is `cached_module`'s SAFETY note.
///
/// Under `$VL_PROFILE_GUEST` this is also where the sampler starts and where the store
/// is armed — before instantiation, since the module's start function is guest code an
/// unarmed epoch-interrupting store would trap in.
pub(crate) fn load_compiler(engine: &Engine, source: &CompilerSource) -> Result<(Store<()>, Instance)> {
    Ok(load_compiler_keep(engine, source)?.0)
}

/// `load_compiler`, also handing back the `Module` so a caller can instantiate it again
/// (`vl test`'s compile pool) without a second sidecar load.
pub(crate) fn load_compiler_keep(
    engine: &Engine,
    source: &CompilerSource,
) -> Result<((Store<()>, Instance), Module)> {
    let module = seed_module(engine, source)?;
    start_guest_profile(engine, &module)?;
    let pair = instantiate_compiler(engine, &module, source)?;
    Ok((pair, module))
}

/// One fresh compiler instance in its own store: armed, instantiated, ABI-checked.
pub(crate) fn instantiate_compiler(
    engine: &Engine,
    module: &Module,
    source: &CompilerSource,
) -> Result<(Store<()>, Instance)> {
    let mut store = Store::new(engine, ());
    arm_seed_store(&mut store);
    arm_guest_fuel(&mut store)?;
    let linker = Linker::new(engine);
    let inst = from_compiler(linker.instantiate(&mut store, module))?;
    check_seed_abi(&mut store, &inst, source)?;
    // `$VL_TEST_COMPILER_TRAP=1`: the compiler traps at the first record type it collects (tests
    // only), so a test can read a compiler trap's report. A seed without the export ignores it.
    if std::env::var("VL_TEST_COMPILER_TRAP").is_ok_and(|v| v == "1") {
        if let Ok(set) = inst.get_typed_func::<i32, i32>(&mut store, "setTestCompilerTrap") {
            set.call(&mut store, 1)?;
        }
    }
    Ok((store, inst))
}

/// The module-loading half of `load_compiler` (the `.cwasm` sidecar dance), split
/// out so `vl run --batch` can load + Cranelift-cache the compiler ONCE and then
/// instantiate it freshly per case (a fresh Store per case keeps cases isolated;
/// the Module — the expensive half — is engine-level and shareable).
/// The seed's module for `engine`, loaded once per process: the command-line parse loads it
/// first, and the command it starts compiles with the same one.
pub(crate) fn seed_module(engine: &Engine, source: &CompilerSource) -> Result<Module> {
    static LOADED: Mutex<Vec<(Engine, String, Module)>> = Mutex::new(Vec::new());
    let id = match source {
        CompilerSource::Path(p) => p.clone(),
        CompilerSource::Embedded(_) => "\0embedded".to_string(),
    };
    let loaded = LOADED.lock().unwrap().iter()
        .find(|(e, k, _)| Engine::same(e, engine) && *k == id)
        .map(|(_, _, m)| m.clone());
    if let Some(module) = loaded {
        return Ok(module);
    }
    let module = load_compiler_module(engine, source)?;
    LOADED.lock().unwrap().push((engine.clone(), id, module.clone()));
    Ok(module)
}

fn load_compiler_module(engine: &Engine, source: &CompilerSource) -> Result<Module> {
    // Both cache paths carry the engine configuration, since a module compiled under
    // one only deserializes under a matching one (see `engine_cache_tag`).
    let tag = engine_cache_tag(engine);
    let module = match source {
        // Embedded seed (a `--features embed-seed` release binary). Its cache lives in
        // the user cache dir rather than beside the module, since a distributed `vl`
        // has no `build/` of its own — and it is CONTENT-KEYED, so there is no
        // freshness question to ask (different bytes ⇒ different file).
        CompilerSource::Embedded(bytes) => {
            let cache = seed_cache_path(&tag);
            // A cache miss costs seconds of silence (DV-006), so say what the wait is before it
            // starts. Engine configurations cache apart, so a miss is per configuration, not
            // per `vl` version, and with no cache directory it is every run. `cached_module`
            // prints the cached form's line only when this process is the one compiling.
            if cache.is_none() {
                eprintln!(
                    "vl: compiling the compiler for this machine; this takes from seconds to a minute, and with no usable cache directory every run does it"
                );
            }
            let announce = "vl: compiling the compiler for this machine; this takes from seconds to a minute, and the result is cached for later runs";
            cached_module(
                engine,
                cache.as_deref(),
                true,
                Some(announce),
                embedded_precompiled(),
                || {
                    Module::from_binary(engine, bytes.bytes())
                        .map_err(|e| e.context("loading the embedded compiler seed"))
                },
            )?
        }
        // On-disk seed: CONTENT-KEYED like the embedded one, `seed-<seed key>-<engine
        // tag>.cwasm` in `seed_cache_dir`, so a copy of the seed anywhere hits and two seeds
        // alternate without evicting each other. The key comes from `seed_identity`, so a
        // warm run reads the seed's stat memo instead of the seed.
        CompilerSource::Path(compiler_path) => {
            let loading = || {
                format!(
                    "loading compiler module `{compiler_path}` (build it with: scripts/refresh-compiler.sh)"
                )
            };
            let ids =
                seed_identity(compiler_path).map_err(|e| Error::from(e).context(loading()))?;
            let dir = seed_cache_dir();
            let sidecar = dir
                .as_ref()
                .map(|d| d.join(format!("seed-{}-{tag}.cwasm", ids.key)));
            let hit = sidecar.as_ref().is_some_and(|p| p.exists());
            let cache = sidecar.as_deref();
            let module = cached_module(engine, cache, hit, None, None, || {
                let bytes =
                    seed_bytes(compiler_path).map_err(|e| Error::from(e).context(loading()))?;
                // The memo vouched for the file as it was when it was stat'ed; bytes that
                // hash differently were written since, and `compiler_hash` may already
                // have answered for the old ones. Dropping the memo lets the next run
                // resolve the identity from the bytes.
                if seed_content_key(&bytes) != ids.key {
                    let _ = std::fs::remove_file(format!("{compiler_path}.key"));
                    bail!("the compiler seed `{compiler_path}` changed while this run was loading it; run it again");
                }
                Module::from_binary(engine, &bytes).map_err(|e| {
                    e.context(format!(
                        "loading compiler module `{compiler_path}` (build it with: scripts/refresh-compiler.sh)"
                    ))
                })
            })?;
            // Only after a MISS — the one invocation that just published a new key, and
            // so the only one that can have orphaned an old seed's entries. Keeping it
            // off the hit path keeps the warm case at zero directory reads.
            if let (Some(p), false) = (sidecar.as_ref(), hit) {
                prune_user_cache(p);
            }
            module
        }
    };
    Ok(module)
}

/// Load a compiler module through a Cranelift-compilation cache: deserialize `cache`
/// when it exists and `usable` says it is not superseded, else `compile` and publish
/// the result there. Compiling the ~1 MB seed takes SECONDS and deserializing takes
/// milliseconds, so this is the difference between a usable CLI and an unusable one.
///
/// `cache: None` means "no cache available" (no home dir, or a non-embed build) —
/// every call compiles, correct but slow.
///
/// Publishing is best-effort in every direction: a read-only or full cache dir is
/// non-fatal, and a cache entry that fails to deserialize falls through to a recompile
/// that REWRITES it, so the miss costs one invocation instead of every later one. That
/// fall-through is the LAST line of defence, not the routine one — the path itself
/// carries the engine configuration and the wasmtime build (`engine_cache_tag`), so an
/// incompatible artifact normally lands at a different path rather than colliding
/// here. What still reaches it is a file at our path that is truncated, foreign, or
/// otherwise unreadable.
///
/// A miss first tries `precompiled` (the release binary's own artifact). Failing that, it
/// compiles under `seed_compile_lock`, so concurrent cold runs compile the seed once: whoever takes the lock second finds the first one's file and
/// deserializes it. `announce` is printed only by the process that goes on to compile.
///
/// Every `cache` a caller passes is a file this binary wrote in a directory `private_cache_dir`
/// vouched for (`seed_cache_dir`, the embedded seed's cache root), never a path inside a
/// checkout, so no repository can ship one (docs/internals/cli-design.md). `load_sidecar`
/// checks its digest before wasmtime sees it.
pub(crate) fn cached_module(
    engine: &Engine,
    cache: Option<&std::path::Path>,
    usable: bool,
    announce: Option<&str>,
    precompiled: Option<&[u8]>,
    compile: impl Fn() -> Result<Module>,
) -> Result<Module> {
    let load = |path: &std::path::Path| load_sidecar(engine, path);
    if let (Some(path), true) = (cache, usable) {
        if let Some(m) = load(path) {
            touch_lru(path);
            return Ok(m);
        }
    }
    // The binary's own precompiled seed costs a decompress, not a compile, so it is taken
    // before the lock: concurrent first runs each load it rather than queue behind one.
    if let Some(m) = precompiled.and_then(|z| load_precompiled(engine, cache, z)) {
        return Ok(m);
    }
    // A miss (or an unreadable entry, which is recompiled over). Another process may be
    // compiling the same seed now; once it publishes, its file is what this one wants.
    let _lock = cache.and_then(seed_compile_lock);
    if let (Some(path), Some(_)) = (cache, _lock.as_ref()) {
        if let Some(m) = path.exists().then(|| load(path)).flatten() {
            return Ok(m);
        }
    }
    if let Some(line) = announce {
        eprintln!("{line}");
    }
    if let Some(path) = cache {
        if std::env::var_os("VL_CACHE_TRACE").is_some_and(|v| !v.is_empty() && v != "0") {
            eprintln!("vl: seed cache compile: {}", path.display());
        }
    }
    let compile_and_cache = || -> Result<Module> {
        let m = compile()?;
        if let (Some(path), Ok(bytes)) = (cache, m.serialize()) {
            publish_sidecar(path, &bytes);
        }
        Ok(m)
    };
    compile_and_cache()
}

/// The trailer `publish_sidecar` appends to a seed sidecar: this magic, then the SHA-256 of the
/// `Module::serialize` bytes before it. wasmtime reads only the extents the artifact's ELF headers
/// name, so `deserialize_file` maps the trailer without reading it.
const SIDECAR_MAGIC: &[u8; 8] = b"vlseedc1";
const SIDECAR_TRAILER: usize = 40;

/// The memo beside a seed sidecar: its stamp (`render_seed_stamp`) when a run last hashed it and
/// found its trailer's digest.
pub(crate) fn sidecar_memo(path: &std::path::Path) -> std::path::PathBuf {
    path.with_extension("ok")
}

/// Write `bytes` to `path` through a temp file unique to this process and a rename, so a
/// concurrent reader sees the whole old file or the whole new one, and an existing mmap keeps
/// the old inode. Best-effort.
fn write_atomic(path: &std::path::Path, bytes: &[u8]) {
    let tmp = std::path::PathBuf::from(format!("{}.{}.tmp", path.display(), std::process::id()));
    if std::fs::write(&tmp, bytes).is_err() || std::fs::rename(&tmp, path).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
}

/// Publish a `Module::serialize` output as the seed sidecar `path`, with its digest trailer.
fn publish_sidecar(path: &std::path::Path, bytes: &[u8]) {
    let mut file = Vec::with_capacity(bytes.len() + SIDECAR_TRAILER);
    file.extend_from_slice(bytes);
    file.extend_from_slice(SIDECAR_MAGIC);
    file.extend_from_slice(&sha256(bytes));
    write_atomic(path, &file);
}

/// Deserialize the seed sidecar `path` only when its bytes have the digest its trailer names,
/// else `None`, which the caller rebuilds and republishes. A memo equal to the sidecar's stamp now
/// vouches without a read: the run that wrote it hashed these bytes, and any write since moves
/// ctime. Otherwise the sidecar is read and hashed, deserialized from those bytes, and the memo
/// written under `stamp_unchanged`'s rule. `$VL_CACHE_TRACE=1` names a rejection.
///
/// SAFETY of `deserialize_file` and `deserialize`: wasmtime's header check is no defence against
/// a corrupt artifact, so what reaches it matched the SHA-256 this host recorded when it
/// serialized it. The digest is not a MAC; `private_cache_dir` makes the directory writable only
/// by this user, who could replace the `vl` binary as well.
fn load_sidecar(engine: &Engine, path: &std::path::Path) -> Option<Module> {
    let before = seed_stamp(path);
    let memo = std::fs::read_to_string(sidecar_memo(path)).ok();
    if before.is_some_and(|s| memo.as_deref() == Some(&render_seed_stamp(&s))) {
        return unsafe { Module::deserialize_file(engine, path) }.ok();
    }
    let at = std::time::SystemTime::now();
    let file = std::fs::read(path).ok()?;
    let (artifact, trailer) = file.split_at(file.len().saturating_sub(SIDECAR_TRAILER));
    if trailer.len() != SIDECAR_TRAILER || trailer[..8] != SIDECAR_MAGIC[..] || trailer[8..] != sha256(artifact) {
        if std::env::var_os("VL_CACHE_TRACE").is_some_and(|v| !v.is_empty() && v != "0") {
            eprintln!("vl: seed cache rejected (digest mismatch): {}", path.display());
        }
        return None;
    }
    let module = unsafe { Module::deserialize(engine, artifact) }.ok()?;
    if let Some(stamp) = stamp_unchanged(path, before, at) {
        write_atomic(&sidecar_memo(path), render_seed_stamp(&stamp).as_bytes());
    }
    Some(module)
}

/// Load the seed precompiled into this binary (`embedded_precompiled`) and publish it to
/// `cache`, so later runs map the file instead of decompressing. `None` when `engine` is not
/// the configuration it was compiled for (another collector, fuel) or the CPU lacks its
/// baseline; the caller then compiles. `$VL_CACHE_TRACE=1` names the outcome.
///
/// SAFETY of `deserialize`: the bytes are part of this executable, written by `vl seed
/// --precompile` at release build time and checked by `build.rs` against the embedded seed,
/// so they are as trusted as the code running this function.
fn load_precompiled(
    engine: &Engine,
    cache: Option<&std::path::Path>,
    compressed: &[u8],
) -> Option<Module> {
    let trace = std::env::var_os("VL_CACHE_TRACE").is_some_and(|v| !v.is_empty() && v != "0");
    let loaded = zstd::stream::decode_all(compressed)
        .map_err(Error::from)
        .and_then(|bytes| unsafe { Module::deserialize(engine, &bytes) }.map(|m| (m, bytes)));
    match loaded {
        Ok((m, bytes)) => {
            if trace {
                eprintln!("vl: seed cache precompiled: loaded");
            }
            if let Some(path) = cache {
                publish_sidecar(path, &bytes);
            }
            Some(m)
        }
        Err(e) => {
            if trace {
                eprintln!("vl: seed cache precompiled: rejected ({e:#})");
            }
            None
        }
    }
}

/// Take the seed cache directory's compile lock (`seed-compile.lock` beside `cache`), blocking
/// behind another `vl` that holds it after one line saying so. One lock per directory rather
/// than per entry, so concurrent cold runs of different engine configurations also compile one
/// at a time: each compile peaks near a gigabyte. `None` (a lock file that cannot be created or
/// locked, as in a read-only directory) compiles unlocked, as every run did before the lock.
/// The lock is released when the returned file is dropped, or when the process dies.
fn seed_compile_lock(cache: &std::path::Path) -> Option<std::fs::File> {
    let path = cache.parent()?.join("seed-compile.lock");
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path)
        .ok()?;
    match file.try_lock() {
        Ok(()) => Some(file),
        Err(std::fs::TryLockError::WouldBlock) => {
            eprintln!("vl: waiting for another vl to finish compiling the compiler");
            file.lock().ok().map(|()| file)
        }
        Err(std::fs::TryLockError::Error(_)) => None,
    }
}

/// One read of the seed file: its bytes, plus the stat and the clock taken just BEFORE the
/// read, which are what `write_seed_memo` needs to prove the bytes belong to that stat.
#[derive(Clone)]
struct SeedRead {
    bytes: Arc<Vec<u8>>,
    stamp: Option<SeedStamp>,
    at: std::time::SystemTime,
}

/// The seed file's bytes, read ONCE per process and path: `load_compiler_module` compiles
/// these and `compiler_hash` hashes these, so a seed replaced on disk mid-run (another
/// shell's `refresh-compiler.sh`) cannot file one seed's output under the other's key.
fn seed_read(path: &str) -> std::io::Result<SeedRead> {
    static SEED: Mutex<Option<(String, SeedRead)>> = Mutex::new(None);
    let mut slot = SEED.lock().unwrap_or_else(|p| p.into_inner());
    if let Some((p, read)) = slot.as_ref() {
        if p == path {
            return Ok(read.clone());
        }
    }
    let at = std::time::SystemTime::now();
    let stamp = seed_stamp(path);
    let read = SeedRead {
        bytes: Arc::new(std::fs::read(path)?),
        stamp,
        at,
    };
    *slot = Some((path.to_string(), read.clone()));
    Ok(read)
}

fn seed_bytes(path: &str) -> std::io::Result<Arc<Vec<u8>>> {
    seed_read(path).map(|r| r.bytes)
}

/// What a seed IS to the two caches keyed on it: `key` names its `.cwasm` sidecar
/// (`seed_content_key`), and `sha`, when already known, is `compiler_hash`'s answer.
#[derive(Clone)]
struct SeedIds {
    key: String,
    sha: Option<[u8; 32]>,
}

/// The seed's identity, resolved ONCE per process and path. A valid `<seed>.key` memo
/// answers it without reading the seed; otherwise the seed is read and hashed, and the
/// memo is rewritten for the next process (docs/internals/cli-design.md).
fn seed_identity(path: &str) -> std::io::Result<SeedIds> {
    static IDS: Mutex<Option<(String, SeedIds)>> = Mutex::new(None);
    let mut slot = IDS.lock().unwrap_or_else(|p| p.into_inner());
    if let Some((p, ids)) = slot.as_ref() {
        if p == path {
            return Ok(ids.clone());
        }
    }
    let ids = match read_seed_memo(path) {
        Some(ids) => ids,
        None => {
            let read = seed_read(path)?;
            let key = seed_content_key(&read.bytes);
            let sha = write_seed_memo(path, &read, &key);
            SeedIds { key, sha }
        }
    };
    *slot = Some((path.to_string(), ids.clone()));
    Ok(ids)
}

/// The SHA-256 of the seed bytes this process compiles with — the compile cache's compiler
/// identity. `None` when the seed cannot be read (the compile then fails on its own).
pub(crate) fn compiler_hash(source: &CompilerSource) -> Option<[u8; 32]> {
    // Memoised per seed: the command-line parse hashes the default seed, and the command it
    // starts may compile with another (`--compiler`).
    static HASHES: Mutex<Vec<(String, Option<[u8; 32]>)>> = Mutex::new(Vec::new());
    let id = match source {
        CompilerSource::Path(p) => p.clone(),
        CompilerSource::Embedded(_) => "\0embedded".to_string(),
    };
    if let Some((_, h)) = HASHES.lock().unwrap().iter().find(|(k, _)| *k == id) {
        return *h;
    }
    let h = match source {
        CompilerSource::Embedded(bytes) => Some(bytes.sha256()),
        CompilerSource::Path(p) => seed_identity(p).ok().and_then(|ids| match ids.sha {
            Some(sha) => Some(sha),
            None => seed_bytes(p).ok().map(|b| sha256(&b)),
        }),
    };
    HASHES.lock().unwrap().push((id, h));
    h
}

/// Everything about the seed file that a rewrite of its content changes: a write moves
/// ctime (which no caller can set), a replacement moves the inode, a copy the inode or
/// device. Unix only; elsewhere there is no stamp, so no memo is read or written.
#[derive(Clone, Copy, PartialEq, Eq)]
struct SeedStamp {
    dev: u64,
    ino: u64,
    size: u64,
    mtime: (i64, i64),
    ctime: (i64, i64),
}

#[cfg(unix)]
fn seed_stamp(path: impl AsRef<std::path::Path>) -> Option<SeedStamp> {
    use std::os::unix::fs::MetadataExt;
    let m = std::fs::metadata(path).ok()?;
    if !m.is_file() || m.ctime() <= 0 {
        return None;
    }
    Some(SeedStamp {
        dev: m.dev(),
        ino: m.ino(),
        size: m.size(),
        mtime: (m.mtime(), m.mtime_nsec()),
        ctime: (m.ctime(), m.ctime_nsec()),
    })
}

#[cfg(not(unix))]
fn seed_stamp(_path: impl AsRef<std::path::Path>) -> Option<SeedStamp> {
    None
}

const SEED_MEMO_FORMAT: &str = "vlseedkey1";

/// A memo line's stamp fields, in the order `read_seed_memo` compares them.
fn render_seed_stamp(s: &SeedStamp) -> String {
    format!(
        "{} {} {} {} {} {} {}",
        s.dev, s.ino, s.size, s.mtime.0, s.mtime.1, s.ctime.0, s.ctime.1
    )
}

/// The memo's identity when every stamp field matches the seed's stat NOW, else `None`:
/// a missing, malformed or foreign-format memo, or one taken against other bytes.
fn read_seed_memo(path: &str) -> Option<SeedIds> {
    let stamp = seed_stamp(path)?;
    let text = std::fs::read_to_string(format!("{path}.key")).ok()?;
    let fields: Vec<&str> = text.strip_suffix('\n')?.split(' ').collect();
    let [format, stamp_fields @ .., key, sha] = fields.as_slice() else {
        return None;
    };
    let is_hex = |s: &str, n: usize| {
        s.len() == n && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    };
    if *format != SEED_MEMO_FORMAT
        || stamp_fields.join(" ") != render_seed_stamp(&stamp)
        || !is_hex(key, 16)
        || !is_hex(sha, 64)
    {
        return None;
    }
    let mut digest = [0u8; 32];
    for (i, b) in digest.iter_mut().enumerate() {
        *b = u8::from_str_radix(&sha[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(SeedIds {
        key: key.to_string(),
        sha: Some(digest),
    })
}

/// `before`, the stamp taken at `at` before a read, when the file's stat is unchanged after the
/// read and the read began at least two seconds after the file's last change, so no write can have landed inside
/// the same timestamp tick unseen.
fn stamp_unchanged(
    path: impl AsRef<std::path::Path>,
    before: Option<SeedStamp>,
    at: std::time::SystemTime,
) -> Option<SeedStamp> {
    let before = before?;
    if seed_stamp(path)? != before {
        return None;
    }
    let began = at.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs() as i64;
    (began >= before.ctime.0 + 2).then_some(before)
}

/// Record `key` and the bytes' SHA-256 against the stamp taken before `read`, and return that
/// SHA-256, when `stamp_unchanged` vouches for the read. Otherwise `None` and no memo.
fn write_seed_memo(path: &str, read: &SeedRead, key: &str) -> Option<[u8; 32]> {
    let before = stamp_unchanged(path, read.stamp, read.at)?;
    let sha = sha256(&read.bytes);
    let line = format!("{SEED_MEMO_FORMAT} {} {key} {}\n", render_seed_stamp(&before), hex(&sha));
    write_atomic(std::path::Path::new(&format!("{path}.key")), line.as_bytes());
    Some(sha)
}
