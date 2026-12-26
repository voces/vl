// What the new core keeps of each module between builds, as files under `<cache dir>/records`: the
// walk of a module's text, what that text alone settles, and the generated code of its functions. The
// compiler says what the bytes mean and whether they still stand (`compiler/core/saved.vl`). A file's name
// is a digest of the compiler, the module's path and, but for code, its text; a file that is not whole
// counts as missing.

use std::collections::HashMap;
use std::path::PathBuf;

use super::{
    compile_cache, hex, private_cache_dir, prune_user_cache, sha256, touch_lru, user_cache_root,
    write_atomic,
};

const MAGIC: &[u8; 8] = b"VLRC0001";
const HEADER: usize = 8 + 32;

/// The kinds of record, as `compiler/core_build.vl:recordTake` numbers them.
pub const WALK: i32 = 1;
pub const CODE: i32 = 2;
/// The paths of the modules a build walked, one a line, for `$VL_WALK_LOG`.
pub const WALKED: i32 = 3;
/// What a module's text alone settles.
pub const TEXT: i32 = 4;

/// One compiler instance's records.
pub struct Records {
    /// Where the files are and the compiler's digest; `None` where nothing is read or kept.
    at: Option<(PathBuf, [u8; 32])>,
    /// Each module read so far, and its text's digest.
    texts: HashMap<String, [u8; 32]>,
    log: Option<PathBuf>,
}

impl Records {
    pub fn new(compiler: Option<[u8; 32]>) -> Records {
        let log = std::env::var_os("VL_WALK_LOG").filter(|p| !p.is_empty()).map(PathBuf::from);
        if let Some(log) = &log {
            static STARTED: std::sync::Once = std::sync::Once::new();
            STARTED.call_once(|| {
                let _ = std::fs::write(log, b"");
            });
        }
        let dir = || {
            let root = user_cache_root()?;
            let dir = root.join("records");
            private_cache_dir(&root).and_then(|()| private_cache_dir(&dir)).ok()?;
            Some(dir)
        };
        let at = compiler.filter(|_| compile_cache::allowed().is_ok()).and_then(|c| Some((dir()?, c)));
        Records { at, texts: HashMap::new(), log }
    }

    pub fn keeps(&self) -> bool {
        self.at.is_some()
    }

    /// The file of module `key`'s record of `kind`.
    fn path(&self, kind: i32, key: &str) -> Option<PathBuf> {
        let (dir, compiler) = self.at.as_ref()?;
        let mut name = compiler.to_vec();
        name.push(kind as u8);
        if kind == WALK || kind == TEXT {
            name.extend(self.texts.get(key)?);
        }
        if !key.starts_with("std:") {
            let cwd = std::env::current_dir().ok()?;
            name.extend(cwd.join(key).to_string_lossy().as_bytes());
        } else {
            name.extend(key.as_bytes());
        }
        Some(dir.join(format!("{}.rec", hex(&sha256(&name)))))
    }

    /// The records of module `key`, whose text was just read, that this instance has not had.
    pub fn of(&mut self, key: &str, text: &str) -> Vec<(i32, Vec<u8>)> {
        if self.at.is_none() {
            return Vec::new();
        }
        let digest = sha256(text.as_bytes());
        let had = self.texts.insert(key.to_string(), digest);
        let kinds: &[i32] = match had {
            None => &[WALK, CODE, TEXT],
            Some(d) if d != digest => &[WALK, TEXT],
            Some(_) => &[],
        };
        kinds.iter().filter_map(|&k| Some((k, read(&self.path(k, key)?)?))).collect()
    }

    /// Keeps `bytes` as module `key`'s record of `kind`. A failure loses the record, never the build.
    pub fn put(&self, kind: i32, key: &str, bytes: &[u8]) {
        if kind == WALKED {
            use std::io::Write;
            let Some(log) = &self.log else { return };
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(log) {
                let _ = f.write_all(bytes);
            }
        } else if let Some(path) = self.path(kind, key) {
            write_atomic(&path, &[MAGIC, &digest(&path, bytes)[..], bytes].concat());
            prune_user_cache(&path);
        }
    }
}

/// The digest of a file's bytes and its name: a whole file under another's name is no record of it.
fn digest(path: &std::path::Path, bytes: &[u8]) -> [u8; 32] {
    let name = path.file_name().map(|n| n.as_encoded_bytes()).unwrap_or_default();
    sha256(&[name, bytes].concat())
}

fn read(path: &std::path::Path) -> Option<Vec<u8>> {
    let mut file = std::fs::read(path).ok()?;
    if file.len() < HEADER || file[..8] != MAGIC[..] || file[8..HEADER] != digest(path, &file[HEADER..]) {
        return None;
    }
    touch_lru(path);
    file.drain(..HEADER);
    Some(file)
}
