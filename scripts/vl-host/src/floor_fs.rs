//! The host floor's filesystem half (`std:fs`): errno mapping, OS paths, and each `fs_*` floor
//! function.

use wasmtime::*;
use crate::floor::{Floor, read_u8_list};

/// The WASI preview1 errnos this host can answer, and the only place it states their
/// numbers: every handler below names one of these, never a literal.
/// `tests/vl/host_agreement.test.vl` holds this block, `std/fs.vl` and the WASI
/// numbering in agreement, so a code added here or there without the other fails there.
pub(crate) mod wasi {
    pub const EACCES: i32 = 2;
    pub const EAGAIN: i32 = 6;
    pub const EBADF: i32 = 8;
    pub const EBUSY: i32 = 10;
    pub const EDQUOT: i32 = 19;
    pub const EEXIST: i32 = 20;
    pub const EFAULT: i32 = 21;
    pub const EFBIG: i32 = 22;
    pub const EILSEQ: i32 = 25;
    pub const EINTR: i32 = 27;
    pub const EINVAL: i32 = 28;
    pub const EIO: i32 = 29;
    pub const EISDIR: i32 = 31;
    pub const ELOOP: i32 = 32;
    pub const EMFILE: i32 = 33;
    pub const EMLINK: i32 = 34;
    pub const ENAMETOOLONG: i32 = 37;
    pub const ENFILE: i32 = 41;
    pub const ENOENT: i32 = 44;
    pub const ENOMEM: i32 = 48;
    pub const ENOSPC: i32 = 51;
    pub const ENOSYS: i32 = 52;
    pub const ENOTDIR: i32 = 54;
    pub const ENOTEMPTY: i32 = 55;
    pub const ENOTSUP: i32 = 58;
    pub const EPERM: i32 = 63;
    pub const EROFS: i32 = 69;
    pub const ESPIPE: i32 = 70;
    pub const EXDEV: i32 = 75;
}

/// `wasi_errno` for a failed open of `p`. Windows answers "access denied" for a directory
/// opened as a file, where Linux answers EISDIR; asked only after the open has failed.
fn wasi_errno_at(e: &std::io::Error, p: &std::path::Path) -> i32 {
    if cfg!(windows) && e.kind() == std::io::ErrorKind::PermissionDenied && p.is_dir() {
        return wasi::EISDIR;
    }
    wasi_errno(e)
}

/// WASI preview1 errno for a `std::io::Error`.
///
/// **The numbering is WASI's, not the host platform's**, and the two disagree on almost
/// every value that matters: WASI's `ENOENT` is 44 where POSIX's is 2, and WASI's 2 is
/// `EACCES`. `std/fs.vl` hardcodes the WASI constants, so this function is the contract
/// boundary — a raw `errno` leaking through would make `e.code == ENOENT` silently
/// false for every missing file.
///
/// `ErrorKind` FIRST, raw errno second. The kind is portable and stable, so the common
/// filesystem outcomes map identically on every OS; the raw table below it is Linux
/// numbering and only catches what no kind names. The one kind that needs the raw errno
/// as well is `PermissionDenied`, which `permission_errno` splits. Anything unrecognized
/// becomes `EIO` rather than passing through as a number `std:fs` cannot interpret — an
/// unmatchable code reaches the caller as an error that looks like none of them.
pub(crate) fn wasi_errno(e: &std::io::Error) -> i32 {
    use std::io::ErrorKind;
    match e.kind() {
        ErrorKind::NotFound => return wasi::ENOENT,
        ErrorKind::PermissionDenied => return permission_errno(e),
        ErrorKind::AlreadyExists => return wasi::EEXIST,
        ErrorKind::IsADirectory => return wasi::EISDIR,
        ErrorKind::NotADirectory => return wasi::ENOTDIR,
        ErrorKind::DirectoryNotEmpty => return wasi::ENOTEMPTY,
        ErrorKind::ReadOnlyFilesystem => return wasi::EROFS,
        ErrorKind::StorageFull => return wasi::ENOSPC,
        ErrorKind::QuotaExceeded => return wasi::EDQUOT,
        ErrorKind::FileTooLarge => return wasi::EFBIG,
        ErrorKind::TooManyLinks => return wasi::EMLINK,
        ErrorKind::InvalidFilename => return wasi::ENAMETOOLONG,
        ErrorKind::CrossesDevices => return wasi::EXDEV,
        ErrorKind::ResourceBusy | ErrorKind::ExecutableFileBusy => return wasi::EBUSY,
        ErrorKind::OutOfMemory => return wasi::ENOMEM,
        ErrorKind::Interrupted => return wasi::EINTR,
        ErrorKind::WouldBlock => return wasi::EAGAIN,
        ErrorKind::Unsupported => return wasi::ENOTSUP,
        ErrorKind::InvalidInput | ErrorKind::InvalidData => return wasi::EINVAL,
        _ => {}
    }
    // The keys are Linux's own numbers; the answers are WASI's.
    match e.raw_os_error() {
        Some(9) => wasi::EBADF,
        Some(14) => wasi::EFAULT,
        Some(23) => wasi::ENFILE,
        Some(24) => wasi::EMFILE,
        Some(29) => wasi::ESPIPE,
        Some(38) => wasi::ENOSYS,
        Some(40) => wasi::ELOOP,
        Some(84) => wasi::EILSEQ,
        _ => wasi::EIO, // the honest "something went wrong" of the set
    }
}

/// `EPERM` or `EACCES` for a `PermissionDenied` error. Rust folds both POSIX errnos into
/// that one kind; the raw errno tells them apart, and anything else (every Windows
/// "access denied" among it) is `EACCES`.
fn permission_errno(e: &std::io::Error) -> i32 {
    #[cfg(unix)]
    if e.raw_os_error() == Some(libc::EPERM) {
        return wasi::EPERM;
    }
    let _ = e;
    wasi::EACCES
}

#[cfg(all(test, unix))]
mod errno_tests {
    use super::{wasi, wasi_errno};

    #[test]
    fn posix_eperm_and_eacces_stay_distinct() {
        let eperm = std::io::Error::from_raw_os_error(libc::EPERM);
        let eacces = std::io::Error::from_raw_os_error(libc::EACCES);
        assert_eq!(eperm.kind(), std::io::ErrorKind::PermissionDenied);
        assert_eq!(eacces.kind(), std::io::ErrorKind::PermissionDenied);
        assert_eq!(wasi_errno(&eperm), wasi::EPERM);
        assert_eq!(wasi_errno(&eacces), wasi::EACCES);
    }

    #[test]
    fn a_kind_without_a_raw_errno_is_eacces() {
        let bare = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        assert_eq!(wasi_errno(&bare), wasi::EACCES);
    }
}

/// A path from guest bytes. UTF-8 on Unix is not required — `OsString` is built from
/// the raw bytes, so a path no encoder would produce still round-trips. On a
/// non-Unix host the bytes must be UTF-8 (Windows paths are UTF-16 underneath and
/// there is no lossless byte view), and a non-UTF-8 path there is `EILSEQ`.
#[cfg(unix)]
pub(crate) fn os_path(bytes: &[u8]) -> Result<std::path::PathBuf, i32> {
    use std::os::unix::ffi::OsStrExt;
    Ok(std::path::PathBuf::from(std::ffi::OsStr::from_bytes(bytes)))
}
#[cfg(not(unix))]
pub(crate) fn os_path(bytes: &[u8]) -> Result<std::path::PathBuf, i32> {
    match std::str::from_utf8(bytes) {
        Ok(s) => Ok(std::path::PathBuf::from(s)),
        Err(_) => Err(wasi::EILSEQ),
    }
}

/// The raw bytes of an OS string — a directory entry's name, an environment value.
/// Unix hands them over as they are; elsewhere the string must be UTF-8 for the same
/// reason `os_path` requires it, and `None` is the caller's `EILSEQ`.
#[cfg(unix)]
pub(crate) fn os_str_bytes(s: &std::ffi::OsStr) -> Option<Vec<u8>> {
    use std::os::unix::ffi::OsStrExt;
    Some(s.as_bytes().to_vec())
}
#[cfg(not(unix))]
pub(crate) fn os_str_bytes(s: &std::ffi::OsStr) -> Option<Vec<u8>> {
    s.to_str().map(|t| t.as_bytes().to_vec())
}

/// An OS string from guest bytes — a command name, one of its arguments, an environment
/// variable's name. The Unix / non-Unix split is `os_path`'s and for the same reason: a
/// Unix argv element is bytes, and where it is not, a non-UTF-8 one is `EILSEQ`.
#[cfg(unix)]
pub(crate) fn os_string(bytes: &[u8]) -> Result<std::ffi::OsString, i32> {
    use std::os::unix::ffi::OsStringExt;
    Ok(std::ffi::OsString::from_vec(bytes.to_vec()))
}
#[cfg(not(unix))]
pub(crate) fn os_string(bytes: &[u8]) -> Result<std::ffi::OsString, i32> {
    match std::str::from_utf8(bytes) {
        Ok(s) => Ok(std::ffi::OsString::from(s)),
        Err(_) => Err(wasi::EILSEQ),
    }
}

/// The write behind `__fs_write_at__` and `__fs_write_from__`: 0, or a POSITIVE WASI errno.
///
/// `mode` 0 replaces the file (`O_TRUNC`, `off` ignored), 1 writes at `off` without
/// truncating, 2 appends (`O_APPEND`, `off` ignored). Every mode creates a missing file
/// except mode 1 at a non-zero offset, which is past the end of an empty file: `EINVAL`,
/// and nothing is created. Mode 1 checks `off` against the size of the descriptor it
/// OPENED, not a separate stat, so the check and the write see the same file; an offset
/// past the end is `EINVAL`, because writes are contiguous and a gap is never zero-filled.
/// `write_all` loops, so a short count is never reported as success.
fn fs_write_mode(p: &std::path::Path, off: i64, data: &[u8], mode: i32) -> i32 {
    use std::io::{Seek, SeekFrom, Write};
    if off < 0 {
        return wasi::EINVAL;
    }
    let mut o = std::fs::OpenOptions::new();
    match mode {
        0 => o.write(true).create(true).truncate(true),
        1 => o.write(true).create(off == 0),
        2 => o.append(true).create(true),
        _ => return wasi::EINVAL,
    };
    let mut f = match o.open(p) {
        Ok(f) => f,
        Err(err) if mode == 1 && off > 0 && err.kind() == std::io::ErrorKind::NotFound => {
            return wasi::EINVAL; // past the end of a file that has no bytes
        }
        Err(err) => return wasi_errno_at(&err, p),
    };
    if mode == 1 {
        match f.metadata() {
            Ok(m) if (off as u64) > m.len() => return wasi::EINVAL,
            Ok(_) => {}
            Err(err) => return wasi_errno(&err),
        }
        if let Err(err) = f.seek(SeekFrom::Start(off as u64)) {
            return wasi_errno(&err);
        }
    }
    match f.write_all(data) {
        Ok(()) => 0,
        Err(err) => wasi_errno(&err),
    }
}

/// `__fs_errno__()` — the out-of-band reason for the last failed call. Reads only.
pub(crate) fn floor_fs_errno(
    f: &Floor,
    _c: &mut Caller<'_, ()>,
    _a: &[Val],
    results: &mut [Val],
) -> Result<()> {
    results[0] = Val::I32(*f.errno.lock().unwrap());
    Ok(())
}

/// `__fs_stat__(path)` — 0 = file, 1 = dir, negative = -errno. Follows symlinks
/// (`metadata`, not `symlink_metadata`), so a link to a directory answers `dir`.
/// Anything that is neither a directory nor a regular file — a fifo, a socket, a
/// device — answers `file`, which is what `is_dir()` being false means and is the
/// honest answer for a floor with a two-valued `FileKind` above it.
pub(crate) fn floor_fs_stat(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let p = match os_path(&path) {
        Ok(p) => p,
        Err(code) => {
            f.set_errno(code);
            results[0] = Val::I32(-code);
            return Ok(());
        }
    };
    match std::fs::metadata(&p) {
        Ok(m) => {
            f.set_errno(0);
            results[0] = Val::I32(if m.is_dir() { 1 } else { 0 });
        }
        Err(err) => {
            let code = wasi_errno(&err);
            f.set_errno(code);
            results[0] = Val::I32(-code);
        }
    }
    Ok(())
}

/// `__fs_meta__(path)` — the path's metadata, following links as `__fs_stat__` does: 40 bytes,
/// little-endian: kind (i32, 0 file, 1 dir), permission bits (i32, `mode & 0o7777`), size,
/// modified and changed times in nanoseconds since the Unix epoch, and the inode (each i64).
/// EMPTY with `errno` set on failure. One `metadata` call, so the fields describe one moment.
/// Off unix: the inode reads 0, the change time `modified`, and the mode is synthesized from the
/// read-only bit.
pub(crate) fn floor_fs_meta(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let out = match os_path(&path)
        .and_then(|p| std::fs::metadata(&p).map_err(|err| wasi_errno_at(&err, &p)))
    {
        Ok(m) => {
            f.set_errno(0);
            meta_bytes(&m)
        }
        Err(code) => {
            f.set_errno(code);
            Vec::new()
        }
    };
    results[0] = f.u8_list(c, &out)?;
    Ok(())
}

/// Nanoseconds since the Unix epoch, saturating at the ends of i64.
fn epoch_nanos(t: std::io::Result<std::time::SystemTime>) -> i64 {
    match t {
        Ok(t) => match t.duration_since(std::time::UNIX_EPOCH) {
            Ok(d) => i64::try_from(d.as_nanos()).unwrap_or(i64::MAX),
            Err(e) => i64::try_from(e.duration().as_nanos()).map_or(i64::MIN, |n| -n),
        },
        Err(_) => 0,
    }
}

/// The 40-byte record `__fs_meta__` answers.
fn meta_bytes(m: &std::fs::Metadata) -> Vec<u8> {
    let kind: i32 = if m.is_dir() { 1 } else { 0 };
    let size = i64::try_from(m.len()).unwrap_or(i64::MAX);
    let modified = epoch_nanos(m.modified());
    #[cfg(unix)]
    let (mode, changed, ino) = {
        use std::os::unix::fs::MetadataExt;
        let ch = m.ctime().saturating_mul(1_000_000_000).saturating_add(m.ctime_nsec());
        ((m.mode() & 0o7777) as i32, ch, m.ino() as i64)
    };
    // Off unix the mode is synthesized from the read-only bit, as Go and Node do.
    #[cfg(not(unix))]
    let (mode, changed, ino) = {
        let rw: i32 = if m.permissions().readonly() { 0o444 } else { 0o666 };
        (if m.is_dir() { rw | 0o111 } else { rw }, modified, 0i64)
    };
    let mut out = Vec::with_capacity(40);
    out.extend_from_slice(&kind.to_le_bytes());
    out.extend_from_slice(&mode.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out.extend_from_slice(&modified.to_le_bytes());
    out.extend_from_slice(&changed.to_le_bytes());
    out.extend_from_slice(&ino.to_le_bytes());
    out
}

/// `__fs_size__(path)` — the file's size in bytes, negative = -errno. A size is never
/// negative, so one i64 carries both answers unambiguously; the errno cell is written
/// too, so a caller may read the reason the same way every other slot reports it.
///
/// A DIRECTORY IS `-EISDIR` rather than the dirent's own byte count, which is a block
/// figure no caller can act on. Decided here rather than above, because the alternative
/// is a second syscall and a TOCTOU window — the same reason `__fs_read__` does not
/// pre-stat. A size past `i64::MAX` is `-EFBIG` rather than a silent clamp.
pub(crate) fn floor_fs_size(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let p = match os_path(&path) {
        Ok(p) => p,
        Err(code) => {
            f.set_errno(code);
            results[0] = Val::I64(-i64::from(code));
            return Ok(());
        }
    };
    let code = match std::fs::metadata(&p) {
        Ok(m) if m.is_dir() => wasi::EISDIR,
        Ok(m) => match i64::try_from(m.len()) {
            Ok(n) => {
                f.set_errno(0);
                results[0] = Val::I64(n);
                return Ok(());
            }
            Err(_) => wasi::EFBIG,
        },
        Err(err) => wasi_errno(&err),
    };
    f.set_errno(code);
    results[0] = Val::I64(-i64::from(code));
    Ok(())
}

/// `__fs_write__(path, data)` — 0 = ok, negative = -errno. Whole-file, truncating,
/// creating when absent: `std::fs::write`'s own semantics, which are `O_WRONLY |
/// O_CREAT | O_TRUNC`. No parent directories are created — a missing parent is
/// `ENOENT`, which is what the syscall says and not something to paper over here.
pub(crate) fn floor_fs_write(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let data = read_u8_list(c, &args[1])?;
    let p = match os_path(&path) {
        Ok(p) => p,
        Err(code) => {
            f.set_errno(code);
            results[0] = Val::I32(-code);
            return Ok(());
        }
    };
    match std::fs::write(&p, &data) {
        Ok(()) => {
            f.set_errno(0);
            results[0] = Val::I32(0);
        }
        Err(err) => {
            let code = wasi_errno(&err);
            f.set_errno(code);
            results[0] = Val::I32(-code);
        }
    }
    Ok(())
}

/// `__fs_write_at__(path, offset, data, mode)` — `data` written by `fs_write_mode`'s
/// `mode`: 0 = ok, negative = -errno. The `u8[]` source of `writeFileRange` and
/// `appendFile`; `writeFile`'s stays on `__fs_write__`.
pub(crate) fn floor_fs_write_at(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let Val::I64(off) = args[1] else {
        bail!("fs intrinsic: __fs_write_at__ expected an i64 offset");
    };
    let data = read_u8_list(c, &args[2])?;
    let Val::I32(mode) = args[3] else {
        bail!("fs intrinsic: __fs_write_at__ expected an i32 mode");
    };
    let code = match os_path(&path) {
        Err(bad) => bad,
        Ok(p) => fs_write_mode(&p, off, &data, mode),
    };
    f.set_errno(code);
    results[0] = Val::I32(-code);
    Ok(())
}

/// `__fs_write_from__(path, offset, addr, len, mode)` — the same write, its bytes read
/// IN PLACE from the module's exported linear memory at `[addr, addr + len)`, so a `Buf`
/// reaches `write(2)` with no copy. A source outside the memory is `-EFAULT`, the
/// mirror of `__fs_read_into__`'s destination. A zero-length source still opens the
/// file, so a replace truncates and a missing file is created.
pub(crate) fn floor_fs_write_from(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let Val::I64(off) = args[1] else {
        bail!("fs intrinsic: __fs_write_from__ expected an i64 offset");
    };
    let Val::I32(addr) = args[2] else {
        bail!("fs intrinsic: __fs_write_from__ expected an i32 address");
    };
    let Val::I32(len) = args[3] else {
        bail!("fs intrinsic: __fs_write_from__ expected an i32 length");
    };
    let Val::I32(mode) = args[4] else {
        bail!("fs intrinsic: __fs_write_from__ expected an i32 mode");
    };
    let code = if addr < 0 || len < 0 {
        wasi::EINVAL
    } else {
        match os_path(&path) {
            Err(bad) => bad,
            Ok(p) if len == 0 => fs_write_mode(&p, off, &[], mode),
            Ok(p) => {
                // The emitter forces the memory to exist and to be exported
                // whenever this slot is used, so a miss is a drift between
                // the two halves, not something a program can spell.
                let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                    bail!(
                        "fs intrinsic: __fs_write_from__ needs the module's \
                         exported `memory`, which this module does not have"
                    );
                };
                let (a, n) = (addr as usize, len as usize);
                match mem.data(&*c).get(a..).and_then(|t| t.get(..n)) {
                    None => wasi::EFAULT,
                    Some(src) => fs_write_mode(&p, off, src, mode),
                }
            }
        }
    };
    f.set_errno(code);
    results[0] = Val::I32(-code);
    Ok(())
}

/// `__fs_read__(path)` — the whole file, or EMPTY with `errno` set.
///
/// READING A DIRECTORY IS `-EISDIR`, and it arrives here as the OS's own answer
/// rather than as a pre-flight check: `std:fs` deliberately does not stat before
/// reading (a syscall per read, plus a TOCTOU window where the thing stat'd is not
/// the thing opened), so the host must let `read` fail and report why. On Linux the
/// open succeeds and the `read` returns EISDIR; `wasi_errno` maps
/// `ErrorKind::IsADirectory` to 31 on every platform that names it.
pub(crate) fn floor_fs_read(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let out = match os_path(&path)
        .and_then(|p| std::fs::read(&p).map_err(|err| wasi_errno_at(&err, &p)))
    {
        Ok(bytes) => {
            f.set_errno(0);
            bytes
        }
        Err(code) => {
            f.set_errno(code);
            Vec::new()
        }
    };
    results[0] = f.u8_list(c, &out)?;
    Ok(())
}

/// `__fs_read_range__(path, offset, length)` — at most `length` bytes starting at byte
/// `offset`, or EMPTY with `errno` set. Fewer than `length` near the end of the file and
/// EMPTY at or past it, neither of which is an error: a scan walks a file by advancing
/// the offset until the answer is empty with `errno == 0`. A negative offset or length is
/// `EINVAL`, matching the check `std:fs` makes before the call.
///
/// `take(length).read_to_end` rather than a `length`-sized zeroed buffer, because the
/// length is the caller's WINDOW and not the file's: eagerly allocating it would cost a
/// gigabyte to read ten bytes from a short file. Reading a directory is `-EISDIR` from
/// the OS's own failed read, exactly as `__fs_read__` above.
pub(crate) fn floor_fs_read_range(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    use std::io::{Read, Seek, SeekFrom};
    let path = read_u8_list(c, &args[0])?;
    let Val::I64(off) = args[1] else {
        bail!("fs intrinsic: __fs_read_range__ expected an i64 offset");
    };
    let Val::I32(len) = args[2] else {
        bail!("fs intrinsic: __fs_read_range__ expected an i32 length");
    };
    let mut out: Vec<u8> = Vec::new();
    let mut code = 0i32;
    if off < 0 || len < 0 {
        code = wasi::EINVAL;
    } else {
        match os_path(&path) {
            Err(bad) => code = bad,
            Ok(p) => match std::fs::File::open(&p) {
                Err(err) => code = wasi_errno_at(&err, &p),
                Ok(mut fh) => match fh.seek(SeekFrom::Start(off as u64)) {
                    Err(err) => code = wasi_errno(&err),
                    Ok(_) => {
                        if let Err(err) = fh.take(u64::from(len as u32)).read_to_end(&mut out) {
                            code = wasi_errno(&err);
                        }
                    }
                },
            },
        }
    }
    if code != 0 {
        out.clear();
    }
    f.set_errno(code);
    results[0] = f.u8_list(c, &out)?;
    Ok(())
}

/// `__fs_read_into__(path, offset, addr, cap)` — at most `cap` bytes from byte `offset`
/// of the file, written STRAIGHT INTO the module's exported linear memory at byte
/// `addr`. Answers the number of bytes written, or negative `-errno`; `errno` is set on
/// every path so a caller may read the reason the same way every other slot reports it.
///
/// The whole point is that no GC array is allocated and no byte is copied twice: the
/// `read(2)` lands in the guest's own pages. The read LOOPS until the window is full or
/// the file ends, so a short answer means end of file rather than a short syscall — that
/// is what makes the count a stop condition a scan can use. Offset at or past the end is
/// 0 bytes and not an error, exactly as `__fs_read_range__` answers empty, and a window
/// of 0 bytes still opens the file so the two agree about a missing one.
///
/// A destination outside the memory is `-EFAULT`: it cannot arise from a `Buf` that
/// `std:buffer`'s allocator handed out, since that grows the memory to cover it, so this
/// is the floor refusing a hand-built address rather than a case a caller reaches.
pub(crate) fn floor_fs_read_into(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    use std::io::{Read, Seek, SeekFrom};
    let path = read_u8_list(c, &args[0])?;
    let Val::I64(off) = args[1] else {
        bail!("fs intrinsic: __fs_read_into__ expected an i64 offset");
    };
    let Val::I32(addr) = args[2] else {
        bail!("fs intrinsic: __fs_read_into__ expected an i32 address");
    };
    let Val::I32(cap) = args[3] else {
        bail!("fs intrinsic: __fs_read_into__ expected an i32 capacity");
    };
    let mut code = 0i32;
    let mut wrote = 0i32;
    if off < 0 || addr < 0 || cap < 0 {
        code = wasi::EINVAL;
    } else {
        // OPENED EVEN FOR A ZERO-BYTE WINDOW, so a missing file is `ENOENT`
        // here exactly as it is for `__fs_read_range__` with length 0. A
        // buffer with no room left is not a reason to stop answering the
        // question the caller asked about the FILE.
        match os_path(&path) {
            Err(bad) => code = bad,
            Ok(p) => match std::fs::File::open(&p) {
                Err(err) => code = wasi_errno_at(&err, &p),
                Ok(mut fh) => match fh.seek(SeekFrom::Start(off as u64)) {
                    Err(err) => code = wasi_errno(&err),
                    Ok(_) if cap == 0 => {}
                    Ok(_) => {
                        // The emitter forces the memory to exist and to be
                        // exported whenever this slot is used, so a miss is a
                        // drift between the two halves, not something a
                        // program can spell.
                        let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                            bail!(
                                "fs intrinsic: __fs_read_into__ needs the \
                                 module's exported `memory`, which this \
                                 module does not have"
                            );
                        };
                        let a = addr as usize;
                        let n = cap as usize;
                        let data = mem.data_mut(&mut *c);
                        match data.get_mut(a..).and_then(|tail| tail.get_mut(..n)) {
                            None => code = wasi::EFAULT,
                            Some(dst) => {
                                let mut filled = 0usize;
                                while filled < n {
                                    match fh.read(&mut dst[filled..]) {
                                        Ok(0) => break,
                                        Ok(k) => filled += k,
                                        Err(err)
                                            if err.kind() == std::io::ErrorKind::Interrupted => {}
                                        Err(err) => {
                                            code = wasi_errno(&err);
                                            break;
                                        }
                                    }
                                }
                                wrote = filled as i32;
                            }
                        }
                    }
                },
            },
        }
    }
    if code != 0 {
        wrote = -code;
    }
    f.set_errno(code);
    results[0] = Val::I32(wrote);
    Ok(())
}

/// `__fs_list__(path)` — the directory's entry NAMES, separated by 0x00 (NUL), or EMPTY
/// with `errno` set.
///
/// `.` and `..` are filtered HERE, per the contract, so `std:fs` need not know
/// whether a given platform's `read_dir` yields them (Unix's does not; the filter
/// costs two comparisons and makes the answer platform-independent). A newline is a
/// legal byte in a POSIX filename, so a name containing one is genuinely ambiguous
/// in this encoding — that is the documented cost of a flat separated block, and
/// `std:fs` treats 0x00 as a separator either way. NUL is the one byte a POSIX
/// filename cannot contain, so a name holding a newline still lists as ONE entry.
pub(crate) fn floor_fs_list(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let mut block: Vec<u8> = Vec::new();
    let mut code = 0i32;
    match os_path(&path) {
        Err(bad) => code = bad,
        Ok(p) => match std::fs::read_dir(&p) {
            Err(err) => code = wasi_errno(&err),
            Ok(entries) => {
                for ent in entries {
                    match ent {
                        Err(err) => {
                            code = wasi_errno(&err);
                            break;
                        }
                        Ok(ent) => {
                            let name = ent.file_name();
                            if name == "." || name == ".." {
                                continue;
                            }
                            match os_str_bytes(&name) {
                                None => {
                                    code = wasi::EILSEQ;
                                    break;
                                }
                                Some(b) => {
                                    if !block.is_empty() {
                                        block.push(0x00);
                                    }
                                    block.extend_from_slice(&b);
                                }
                            }
                        }
                    }
                }
            }
        },
    }
    if code != 0 {
        block.clear();
    }
    f.set_errno(code);
    results[0] = f.u8_list(c, &block)?;
    Ok(())
}

/// `__fs_mkdirs__(path)` — make `path` a directory, creating any missing parents: 0, or
/// -errno. One that already exists is 0; a non-directory at `path` is `-EEXIST`, and one
/// on the way to it `-ENOTDIR`.
pub(crate) fn floor_fs_mkdirs(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let code = match os_path(&path) {
        Err(code) => code,
        Ok(p) => match std::fs::create_dir_all(&p) {
            Ok(()) => 0,
            Err(err) => wasi_errno(&err),
        },
    };
    f.set_errno(code);
    results[0] = Val::I32(-code);
    Ok(())
}

/// `__fs_rmtree__(path)` — remove the directory `path` and everything under it: 0, or
/// -errno. The root is read with `lstat`, so a file or a link there is `-ENOTDIR` and nothing
/// is removed; `remove_dir_all` removes the links inside as links and never follows one.
/// A root, the home directory or a directory holding the cwd is `-EINVAL`, whatever std checked.
pub(crate) fn floor_fs_rmtree(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    // `home_dir` falls back to the passwd entry when `$HOME` is unset, as node's `os.homedir`.
    let home = std::env::home_dir();
    let cwd = std::env::current_dir().ok();
    let code = match rmtree_root(&path, home.as_deref(), cwd.as_deref()) {
        Err(code) => code,
        Ok(p) => match std::fs::remove_dir_all(&p) {
            Ok(()) => 0,
            Err(err) => wasi_errno(&err),
        },
    };
    f.set_errno(code);
    results[0] = Val::I32(-code);
    Ok(())
}

/// `__fs_unlink__(path)` — remove the file or link `path`, never following a link: 0, or -errno.
/// A directory is left in place and answers `-EISDIR` on every platform; the kind is read only
/// after the unlink fails, where macOS answers `EPERM` and Windows "access denied".
pub(crate) fn floor_fs_unlink(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let path = read_u8_list(c, &args[0])?;
    let code = match os_path(&path) {
        Err(code) => code,
        Ok(p) => match std::fs::remove_file(&p) {
            Ok(()) => 0,
            Err(err) => match std::fs::symlink_metadata(&p) {
                Ok(m) if m.file_type().is_dir() => wasi::EISDIR,
                _ => wasi_errno(&err),
            },
        },
    };
    f.set_errno(code);
    results[0] = Val::I32(-code);
    Ok(())
}

/// The directory `__fs_rmtree__` may remove for `path`, or the errno it answers instead:
/// `ENOTDIR` for a file or link; `EINVAL` for a filesystem root, `home`, or a strict ancestor of
/// `cwd`, each compared once `.`, `..` and links are resolved. Removes nothing.
fn rmtree_root(
    path: &[u8],
    home: Option<&std::path::Path>,
    cwd: Option<&std::path::Path>,
) -> Result<std::path::PathBuf, i32> {
    let mut end = path.len();
    // A trailing `/` makes `lstat` follow a link at the root.
    while end > 1 && path[end - 1] == b'/' {
        end -= 1;
    }
    let p = os_path(&path[..end])?;
    match std::fs::symlink_metadata(&p) {
        Err(err) => Err(wasi_errno(&err)),
        Ok(m) if !m.file_type().is_dir() => Err(wasi::ENOTDIR),
        Ok(_) if is_fs_root(&p) => Err(wasi::EINVAL),
        Ok(_) => match std::fs::canonicalize(&p) {
            Err(err) => Err(wasi_errno(&err)),
            Ok(real) if rmtree_refuses(&real, home, cwd) => Err(wasi::EINVAL),
            Ok(_) => Ok(p),
        },
    }
}

/// Whether `p` is a filesystem root as spelled.
fn is_fs_root(p: &std::path::Path) -> bool {
    p.has_root() && p.parent().is_none()
}

/// Whether the resolved directory `real` is one `__fs_rmtree__` never removes: a root, `home`,
/// or a strict ancestor of `cwd` (the cwd itself may go).
fn rmtree_refuses(
    real: &std::path::Path,
    home: Option<&std::path::Path>,
    cwd: Option<&std::path::Path>,
) -> bool {
    let resolved = |q: &std::path::Path| std::fs::canonicalize(q).ok();
    is_fs_root(real)
        || home.and_then(resolved).is_some_and(|h| h == real)
        || cwd.and_then(resolved).is_some_and(|w| w != real && w.starts_with(real))
}

/// `rmtree_root`'s refusals, one row per spelling a caller can pass (extra slashes, `.`, `..`, a
/// link), with `home` and the cwd standing in as directories under a fresh temp dir.
#[cfg(test)]
mod rmtree_root_tests {
    use super::{rmtree_root, wasi};
    use std::path::Path;

    /// A fresh directory under the system temp dir holding `home/`, `sub/deep/` and `sub/de/`.
    fn scratch(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("vl-rmtree-{tag}-{}", std::process::id()));
        std::fs::create_dir(&d).unwrap();
        std::fs::create_dir(d.join("home")).unwrap();
        std::fs::create_dir(d.join("sub")).unwrap();
        std::fs::create_dir(d.join("sub/deep")).unwrap();
        std::fs::create_dir(d.join("sub/de")).unwrap();
        d
    }

    /// Unlinks what `scratch` and a test made, one entry at a time: no recursive remove.
    fn unscratch(d: &Path) {
        for f in ["toroot", "tohome", "f"] {
            let _ = std::fs::remove_file(d.join(f));
        }
        for sub in ["home", "sub/deep", "sub/de", "sub", ""] {
            std::fs::remove_dir(d.join(sub)).unwrap();
        }
    }

    /// The check for `path` with `<d>/home` as the home directory and `<d>/sub/deep` as the cwd.
    fn check(d: &Path, path: &str) -> Result<String, i32> {
        let (home, cwd) = (d.join("home"), d.join("sub/deep"));
        rmtree_root(path.as_bytes(), Some(&home), Some(&cwd)).map(|p| p.display().to_string())
    }

    // Only the check runs here: nothing in this module removes a directory that is not empty.
    #[test]
    fn every_spelling_of_the_root_is_einval() {
        let d = scratch("root");
        #[cfg(unix)]
        std::os::unix::fs::symlink("/", d.join("toroot")).unwrap();
        let depth = std::env::current_dir().unwrap().components().count();
        let up = vec![".."; depth + 1].join("/");
        let mut rows = vec![
            "/".to_string(),
            "//".to_string(),
            "///".to_string(),
            "/.".to_string(),
            "/./".to_string(),
            "/..".to_string(),
            "/../..".to_string(),
            format!("{}/../../../../../../../../../..", d.display()),
            up,
        ];
        if cfg!(unix) {
            rows.push(format!("{}/toroot/.", d.display()));
            rows.push(format!("{}/toroot/./", d.display()));
        }
        let got: Vec<_> = rows.iter().filter(|r| check(&d, r) != Err(wasi::EINVAL)).collect();
        unscratch(&d);
        assert!(got.is_empty(), "not refused as a root: {got:?}");
    }

    #[test]
    fn the_home_dir_and_a_strict_ancestor_of_the_cwd_are_einval() {
        let d = scratch("home");
        #[cfg(unix)]
        std::os::unix::fs::symlink(d.join("home"), d.join("tohome")).unwrap();
        let ds = d.display().to_string();
        let mut rows = vec![
            format!("{ds}/home"),
            format!("{ds}/home/"),
            format!("{ds}/sub/../home"),
            format!("{ds}/sub"),
            format!("{ds}/sub/deep/.."),
            ds.clone(),
        ];
        if cfg!(unix) {
            rows.push(format!("{ds}/tohome/."));
        }
        let got: Vec<_> = rows.iter().filter(|r| check(&d, r) != Err(wasi::EINVAL)).collect();
        let deep = format!("{ds}/sub/deep");
        let cwd_itself = check(&d, &deep);
        unscratch(&d);
        assert!(got.is_empty(), "not refused: {got:?}");
        assert_eq!(cwd_itself, Ok(deep), "the cwd itself may be removed");
    }

    #[test]
    fn a_directory_passes_and_a_link_or_file_is_enotdir() {
        let d = scratch("dir");
        std::fs::write(d.join("f"), "f").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/", d.join("toroot")).unwrap();
        let ds = d.display().to_string();
        let deep = format!("{ds}/sub/deep");
        let rows = [
            (check(&d, &deep), Ok(deep.clone())),
            (check(&d, &format!("{deep}//")), Ok(deep.clone())),
            (check(&d, &format!("{ds}/sub/de")), Ok(format!("{ds}/sub/de"))),
            (check(&d, &format!("{ds}/f")), Err(wasi::ENOTDIR)),
            (check(&d, &format!("{ds}/missing")), Err(wasi::ENOENT)),
            (rmtree_root(ds.as_bytes(), None, None).map(|p| p.display().to_string()), Ok(ds.clone())),
        ];
        let toroot = if cfg!(unix) {
            vec![check(&d, &format!("{ds}/toroot")), check(&d, &format!("{ds}/toroot/"))]
        } else {
            vec![]
        };
        unscratch(&d);
        for (i, (got, want)) in rows.iter().enumerate() {
            assert_eq!(got, want, "row {i}");
        }
        for got in toroot {
            assert_eq!(got, Err(wasi::ENOTDIR));
        }
    }
}
