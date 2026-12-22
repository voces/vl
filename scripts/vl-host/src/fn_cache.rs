//! The machine code of the last seed compile, one entry per function, so a rebuilt compiler
//! recompiles only the functions that changed. Cranelift computes each key as a SHA-256 over the
//! function's IR, which holds every engine setting that reaches its code, and the target's name
//! and flags. The file carries this host's build id, which covers the wasmtime version and any
//! patch to it, and a SHA-256 of the whole, so a file another host wrote, cut short or altered
//! holds nothing and its functions are compiled again.

use std::borrow::Cow;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use super::{sha256, write_atomic};

type Key = [u8; 32];

/// The file's first bytes: its format, then this host's build id.
const HEADER: &[u8] = concat!("vlfnc001", env!("VL_HOST_BUILD_ID")).as_bytes();

/// The largest file written. The compiler's functions take about 85 MB, and the user cache's own
/// pruning (`prune_user_cache`) bounds the files together.
const MAX_BYTES: usize = 512 << 20;

/// One engine's store. The file is read at the first lookup, so an engine that finds its module
/// compiled reads nothing.
pub struct FnCache {
    path: PathBuf,
    state: Mutex<Option<State>>,
}

struct State {
    file: Arc<Vec<u8>>,
    kept: HashMap<Key, (usize, usize)>,
    used: HashMap<Key, Entry>,
    misses: usize,
}

enum Entry {
    Kept(usize, usize),
    New(Vec<u8>),
}

impl std::fmt::Debug for FnCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "FnCache({})", self.path.display())
    }
}

/// The entries of a store file, or none when it is absent, cut short or altered.
fn load(path: &Path) -> State {
    let mut s = State { file: Arc::default(), kept: HashMap::new(), used: HashMap::new(), misses: 0 };
    let Ok(file) = std::fs::read(path) else { return s };
    let Some(end) = file.len().checked_sub(32) else { return s };
    if !file.starts_with(HEADER) || sha256(&file[..end])[..] != file[end..] {
        return s;
    }
    let mut at = HEADER.len();
    while at + 36 <= end {
        let key: Key = file[at..at + 32].try_into().unwrap();
        let len = u32::from_le_bytes(file[at + 32..at + 36].try_into().unwrap()) as usize;
        s.kept.insert(key, (at + 36, at + 36 + len));
        at += 36 + len;
    }
    s.file = Arc::new(file);
    s
}

impl FnCache {
    pub fn new(path: PathBuf) -> Arc<FnCache> {
        Arc::new(FnCache { path, state: Mutex::new(None) })
    }

    /// Replaces the file with the entries this compile used, so it holds one compiler's functions
    /// and never grows past them. A compile that missed nothing leaves the file alone.
    pub fn save(&self) {
        let Some(s) = self.state.lock().unwrap().take() else { return };
        if std::env::var_os("VL_CACHE_TRACE").is_some_and(|v| !v.is_empty() && v != "0") {
            let n = s.used.len();
            eprintln!("vl: function cache: {} reused, {} compiled", n.saturating_sub(s.misses), s.misses);
        }
        if s.misses == 0 {
            return;
        }
        let mut out = Vec::with_capacity(s.file.len() + (1 << 20));
        out.extend_from_slice(HEADER);
        for (key, entry) in &s.used {
            let bytes = match entry {
                Entry::Kept(from, to) => &s.file[*from..*to],
                Entry::New(b) => b,
            };
            out.extend_from_slice(key);
            out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(bytes);
        }
        if out.len() > MAX_BYTES {
            return;
        }
        let digest = sha256(&out);
        out.extend_from_slice(&digest);
        write_atomic(&self.path, &out);
    }
}

impl wasmtime::CacheStore for FnCache {
    fn get(&self, key: &[u8]) -> Option<Cow<'_, [u8]>> {
        let key: Key = key.try_into().ok()?;
        let (file, from, to) = {
            let mut guard = self.state.lock().unwrap();
            let s = guard.get_or_insert_with(|| load(&self.path));
            if let Some(Entry::New(b)) = s.used.get(&key) {
                return Some(Cow::Owned(b.clone()));
            }
            let (from, to) = *s.kept.get(&key)?;
            s.used.insert(key, Entry::Kept(from, to));
            (s.file.clone(), from, to)
        };
        Some(Cow::Owned(file[from..to].to_vec()))
    }

    fn insert(&self, key: &[u8], value: Vec<u8>) -> bool {
        let Ok(key) = Key::try_from(key) else { return false };
        let mut guard = self.state.lock().unwrap();
        let s = guard.get_or_insert_with(|| load(&self.path));
        s.misses += 1;
        s.used.insert(key, Entry::New(value));
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wasmtime::CacheStore;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vl-fn-cache-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("functions.bin")
    }

    fn written(name: &str) -> PathBuf {
        let path = scratch(name);
        let c = FnCache::new(path.clone());
        assert!(c.get(&[1; 32]).is_none());
        assert!(c.insert(&[1; 32], b"one".to_vec()));
        assert!(c.insert(&[2; 32], b"two".to_vec()));
        c.save();
        path
    }

    #[test]
    fn a_saved_entry_is_served_and_an_unused_one_is_dropped() {
        let path = written("serve");
        let c = FnCache::new(path.clone());
        assert_eq!(c.get(&[1; 32]).as_deref(), Some(&b"one"[..]));
        assert!(c.insert(&[3; 32], b"three".to_vec()));
        c.save();
        let c = FnCache::new(path);
        assert_eq!(c.get(&[1; 32]).as_deref(), Some(&b"one"[..]));
        assert_eq!(c.get(&[3; 32]).as_deref(), Some(&b"three"[..]));
        assert!(c.get(&[2; 32]).is_none());
    }

    #[test]
    fn a_file_with_any_byte_changed_or_cut_serves_nothing() {
        let path = written("corrupt");
        let good = std::fs::read(&path).unwrap();
        for at in 0..good.len() {
            let mut bad = good.clone();
            bad[at] ^= 1;
            std::fs::write(&path, &bad).unwrap();
            let c = FnCache::new(path.clone());
            assert!(c.get(&[1; 32]).is_none() && c.get(&[2; 32]).is_none(), "byte {at}");
            std::fs::write(&path, &good[..at]).unwrap();
            assert!(FnCache::new(path.clone()).get(&[1; 32]).is_none(), "cut at {at}");
        }
    }

    #[test]
    fn another_hosts_file_serves_nothing() {
        let path = written("other-host");
        let mut file = std::fs::read(&path).unwrap();
        let end = file.len() - 32;
        file[HEADER.len() - 1] ^= 1;
        let digest = sha256(&file[..end]);
        file[end..].copy_from_slice(&digest);
        std::fs::write(&path, &file).unwrap();
        assert!(FnCache::new(path).get(&[1; 32]).is_none());
    }
}
