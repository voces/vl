//! The host floor (`std:fs`, `std:args`, `std:process`, `std:env`, `std:wasm`): the import table,
//! its registration, the guest I/O windows and the non-filesystem floor functions.

use std::sync::{Arc, Mutex};
use wasmtime::*;
use crate::wasm_embed;
use crate::engine::finish_program_profile;
use crate::floor_fs::{
    floor_fs_errno, floor_fs_list, floor_fs_meta, floor_fs_mkdirs, floor_fs_read,
    floor_fs_read_into, floor_fs_read_range, floor_fs_rmtree, floor_fs_size, floor_fs_stat,
    floor_fs_unlink, floor_fs_write, floor_fs_write_at, floor_fs_write_from, os_path, os_str_bytes,
    os_string, wasi, wasi_errno,
};
use crate::program::{stdin_or_stop, stdout_or_stop};

/// The program arguments `__args_count__` / `__args_get__` answer for.
///
/// A PROCESS-WIDE cell rather than a threaded parameter, because that is what these
/// are: argv belongs to the process, and `instantiate_program` is reached from five
/// call sites (`vl run`, `vl run --batch`, and three `vl test` paths) none of which
/// would otherwise carry it. Empty unless `vl run` filled it, so `__args_count__()` is
/// 0 under `vl test` and under `--batch` — where "the program's arguments" has no
/// meaning, several programs sharing one process.
pub(crate) static PROGRAM_ARGS: Mutex<Vec<Vec<u8>>> = Mutex::new(Vec::new());

/// Whether `__io_read__` reads this process's stdin: set by `vl run` alone, so under `vl test` and
/// `--batch`, several programs sharing one process, every read is the end of input. Under
/// `vl run` with no file the source has already been read to the end, so the program sees EOF.
pub(crate) static PROGRAM_STDIN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub(crate) fn set_program_args(args: &[String]) {
    let mut slot = PROGRAM_ARGS.lock().unwrap();
    *slot = args.iter().map(|a| a.as_bytes().to_vec()).collect();
}

// ── the host floor (`std:fs`, `std:args`, `std:process`, `std:env`) ──────────
// Seventeen host imports. Unlike the print family they are OPTIONAL: the emitter declares
// only the ones the program calls, so this side registers only what the module asks
// for and a file-free program's instantiation is byte-for-byte the work it was before.
//
// THE TYPES COME FROM THE MODULE, NOT FROM HERE. A `u8[]` is a WasmGC struct in the
// module's own rec group, and wasmtime treats rec-group types NOMINALLY: a
// `StructType` this host minted with `StructType::new` would be a different type from
// the module's, and the import would be rejected at instantiation with an incompatible
// type. So `u8_list_types` recovers the module's own `StructType`/`ArrayType` by
// reflecting the declared import signature (`Module::imports` -> `FuncType` ->
// `RefType::heap_type` -> `HeapType::ConcreteStruct`), and every allocation this host
// makes is pre-typed with THAT. Same reason the `FuncType` handed to `Linker::func_new`
// is the module's own rather than one built here.
//
// THIS IS THE FIRST HOST IMPORT WHOSE SIGNATURE IS NOT SCALAR. Every other import in
// this file is `func_wrap` with plain i32/i64/f32/f64 — see the header on
// `instantiate_program` — which is why these use `func_new` with an explicit `FuncType`
// and a `Caller` instead: `func_wrap`'s `WasmTy` impl for `Rooted<StructRef>` would
// publish the ABSTRACT `(ref struct)` heap type, and function-result subtyping is
// covariant, so `(ref struct)` does not satisfy a declared `(ref $bl8)` result.
//
// NO SANDBOX, DELIBERATELY AND WORTH SAYING OUT LOUD: a VL program run by `vl run`
// reads and writes with the invoking user's full privileges, exactly like a script run
// by `python` or `node`. There is no preopen set, no path allowlist and no chroot. If
// VL ever grows a capability model, this is the layer it lands in.

/// The module's OWN `u8[]` wrapper struct and its packed backing array, recovered from
/// a declared fs import's signature. `None` when the module declares no fs import that
/// mentions `u8[]` — in which case no handler that needs them is registered either.
///
/// SHAPE-CHECKED, not just position-checked: the struct must be `{ (ref <i8 array>),
/// i32, i32 }`. Today no other import carries a struct so the first hit is always the
/// right one, but "first concrete struct in any import signature" is the kind of rule
/// that silently picks the wrong type the day a second one appears.
fn u8_list_types(module: &Module) -> Option<(StructType, ArrayType)> {
    for imp in module.imports() {
        if imp.module() != "imports" {
            continue;
        }
        let ExternType::Func(ft) = imp.ty() else {
            continue;
        };
        for vt in ft.params().chain(ft.results()) {
            let Some(rt) = vt.as_ref() else { continue };
            let HeapType::ConcreteStruct(st) = rt.heap_type() else {
                continue;
            };
            if st.fields().len() != 3 {
                continue;
            }
            let Some(f0) = st.field(0) else { continue };
            let Some(inner) = f0.element_type().as_val_type() else {
                continue;
            };
            let Some(inner_ref) = inner.as_ref() else {
                continue;
            };
            let HeapType::ConcreteArray(at) = inner_ref.heap_type() else {
                continue;
            };
            if !at.element_type().is_i8() {
                continue;
            }
            return Some((st.clone(), at.clone()));
        }
    }
    None
}

/// Read a guest `u8[]` argument out as bytes.
///
/// The wrapper's `len` (field 1) is the live length and the BACKING may be longer —
/// that is the whole point of the `{backing, len, cap}` shape, and reading
/// `array.len()` instead would hand the syscall a path with trailing garbage after
/// every `push`-grown build. `copy_to_i8_slice` requires the destination to match the
/// backing exactly, so the copy is full-width and the truncation to `len` happens here.
pub(crate) fn read_u8_list(caller: &mut Caller<'_, ()>, v: &Val) -> Result<Vec<u8>> {
    let Val::AnyRef(Some(r)) = v else {
        bail!("fs intrinsic: expected a non-null u8[] argument");
    };
    let s = r.to_rooted(&mut *caller)?.unwrap_struct(&caller)?.to_rooted(&mut *caller)?;
    let backing = s.field(&mut *caller, 0)?;
    let Val::AnyRef(Some(b)) = backing else {
        bail!("fs intrinsic: u8[] wrapper has a null backing");
    };
    let arr = b.to_rooted(&mut *caller)?.unwrap_array(&caller)?.to_rooted(&mut *caller)?;
    let cap = arr.len(&caller)? as usize;
    let mut buf = vec![0u8; cap];
    arr.copy_to_i8_slice(&mut *caller, &mut buf)?;
    let len = match s.field(&mut *caller, 1)? {
        Val::I32(n) if n >= 0 => n as usize,
        _ => bail!("fs intrinsic: u8[] wrapper has a negative length"),
    };
    buf.truncate(len.min(cap));
    Ok(buf)
}

/// Build a guest `u8[]` from bytes — the EMPTY one on the error path, a full one on
/// success. Always non-null, because the declared result type is `(ref $bl8)` and the
/// error signal is emptiness plus `__fs_errno__()`, never null.
///
/// The backing is allocated inside a `RootScope` and only the finished wrapper escapes
/// it, promoted through an `OwnedRooted`. That is HYGIENE, not a fix for a measured
/// leak, and the distinction is worth recording because the code reads like the latter.
///
/// The worry was real on inspection: `Func::new`'s trampoline (wasmtime 47
/// `src/runtime/func.rs:2464`) roots the parameters and anything the handler allocates
/// in the store's outer LIFO scope, and it enters no per-call scope — so nothing in the
/// API obviously releases them. MEASURED instead of assumed: a program doing N whole-file
/// reads in a loop, each allocating a fresh backing and wrapper, peaks at **20.5–20.8 MB
/// RSS for N = 0, 20k, 100k, 150k, 200k and 400k alike** — flat, not linear. The
/// collector reclaims them. (One 200k run read 628 MB and did not reproduce on a second
/// 200k run at 20.8 MB; treat that as machine noise, which the flat series either side of
/// it says it was.) The scope stays because it costs nothing and keeps the intermediate
/// backing from outliving the call that made it.
fn make_u8_list(
    caller: &mut Caller<'_, ()>,
    st: &StructType,
    at: &ArrayType,
    bytes: &[u8],
) -> Result<Val> {
    // The module's own `__vl_u8_from__` allocates the list and copies `bytes` in with one
    // `array.copy` from a byte array made here, so every value of the type is still one the module
    // made, as its `--closed-world` (`-O3`) build assumes (D18014), at one call per list (D18341).
    if let Some(from) = caller
        .get_export("__vl_u8_from__")
        .and_then(|e| e.into_func())
    {
        let src_pre = ArrayRefPre::new(&mut *caller, at.clone());
        let src = ArrayRef::new_from_i8_slice(&mut *caller, &src_pre, bytes)?;
        let mut out = [Val::AnyRef(None)];
        from.call(&mut *caller, &[Val::AnyRef(Some(src.into()))], &mut out)?;
        if !matches!(&out[0], Val::AnyRef(Some(_))) {
            bail!("fs intrinsic: `__vl_u8_from__` answered a null u8[]");
        }
        // A call's results come back unrooted, and a host function must return rooted refs.
        let [mut v] = out;
        v.ensure_rooted(&mut *caller)?;
        return Ok(v);
    }
    // A module built before `__vl_u8_from__`: its `__vl_u8_new__` allocates and each byte is set.
    // Its exported setter keeps the backing's contents unknown to that analysis, so writing them
    // here is sound.
    if let Some(ctor) = caller.get_export("__vl_u8_new__").and_then(|e| e.into_func()) {
        let n = i32::try_from(bytes.len())
            .map_err(|_| Error::msg("fs intrinsic: payload larger than i32 can index"))?;
        let mut out = [Val::AnyRef(None)];
        ctor.call(&mut *caller, &[Val::I32(n)], &mut out)?;
        let Val::AnyRef(Some(list)) = &out[0] else {
            bail!("fs intrinsic: `__vl_u8_new__` answered a null u8[]");
        };
        let wrapper = list.to_rooted(&mut *caller)?.unwrap_struct(&*caller)?.to_rooted(&mut *caller)?;
        let Val::AnyRef(Some(backing)) = wrapper.field(&mut *caller, 0)? else {
            bail!("fs intrinsic: `__vl_u8_new__` answered a u8[] with a null backing");
        };
        let arr = backing.to_rooted(&mut *caller)?.unwrap_array(&*caller)?.to_rooted(&mut *caller)?;
        for (i, &b) in bytes.iter().enumerate() {
            arr.set(&mut *caller, i as u32, Val::I32(i32::from(b)))?;
        }
        // A call's results come back unrooted, and a host function must return rooted refs.
        let [mut v] = out;
        v.ensure_rooted(&mut *caller)?;
        return Ok(v);
    }
    // A module built before the exported constructor existed: the list is built here.
    let arr_pre = ArrayRefPre::new(&mut *caller, at.clone());
    let st_pre = StructRefPre::new(&mut *caller, st.clone());
    let n = i32::try_from(bytes.len())
        .map_err(|_| Error::msg("fs intrinsic: payload larger than i32 can index"))?;
    let owned = {
        let mut scope = RootScope::new(&mut *caller);
        let backing = ArrayRef::new_from_i8_slice(&mut scope, &arr_pre, bytes)?;
        let wrapper = StructRef::new(
            &mut scope,
            &st_pre,
            &[
                Val::AnyRef(Some(backing.into())),
                Val::I32(n), // len
                Val::I32(n), // cap — an exact-fit allocation, as `array.new_fixed` makes
            ],
        )?;
        wrapper.to_owned_rooted(&mut scope)?
    };
    let rooted = owned.to_rooted(&mut *caller);
    Ok(Val::AnyRef(Some(rooted.into())))
}

/// The command and its arguments, out of `__proc_spawn__`'s one NUL-SEPARATED block.
/// NUL SEPARATES, it does not terminate: `cmd` alone is a command with no arguments and
/// `cmd\0` is a command with one EMPTY argument. An empty argv element is legal and a NUL
/// inside one is not, which is what makes this encoding lossless.
fn split_argv(block: &[u8]) -> Vec<Vec<u8>> {
    block.split(|b| *b == 0).map(<[u8]>::to_vec).collect()
}

/// The exit code `__proc_spawn__` answers for a finished child. A child KILLED BY A SIGNAL has
/// no exit code at all, and `128 + signal` is the shell's own answer for it — a number the
/// caller can act on rather than an error, because the process did run.
fn child_code(status: std::process::ExitStatus) -> i32 {
    if let Some(c) = status.code() {
        return c;
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(sig) = status.signal() {
            return 128 + sig;
        }
    }
    128
}

/// What every host-floor handler closes over, one per instance.
///
/// `errno` is shared by every handler: zeroed on each success, set to a POSITIVE WASI errno
/// on each failure. `__fs_errno__` only reads it, and the slots that cannot fail
/// (`__args_count__`, `__proc_out__`, `__proc_err__`) leave it alone, so `lastErrno()` stays
/// meaningful right after an unrelated failed call.
///
/// `proc_io` holds the last `__proc_spawn__`'s captured streams, for the two slots that fetch
/// them: a wasm import returns ONE value, and stdout, stderr and the exit code are three.
/// Per instance, so a `--batch` case cannot read another's; cleared at the START of each run,
/// so a failed spawn answers empty.
///
/// `list` is the module's own `u8[]` wrapper and backing (`u8_list_types`), which every row
/// whose result is a `u8[]` needs to build one.
#[derive(Clone)]
pub(crate) struct Floor {
    pub(crate) errno: Arc<Mutex<i32>>,
    proc_io: Arc<Mutex<(Vec<u8>, Vec<u8>)>>,
    /// The last spawn's child CPU time in microseconds, or -1 when it was not measured.
    proc_cpu: Arc<Mutex<i64>>,
    list: Option<(StructType, ArrayType)>,
    /// The program's output sink, the one `print` writes through: `std:io`'s stdout.
    out: Arc<dyn Fn(&[u8]) + Send + Sync>,
    /// The program's guests on the embed thread, and the cell `__wasm_error__` reads.
    wasm: Arc<wasm_embed::Program>,
}

impl Floor {
    pub(crate) fn set_errno(&self, code: i32) {
        *self.errno.lock().unwrap() = code;
    }

    /// A guest `u8[]` holding `bytes`. Registration skips every row that needs this when the
    /// module's list types were not found, so the `None` arm is a drift between the two.
    pub(crate) fn u8_list(&self, c: &mut Caller<'_, ()>, bytes: &[u8]) -> Result<Val> {
        let Some((st, at)) = &self.list else {
            bail!("fs intrinsic: no u8[] wrapper type in this module's imports");
        };
        make_u8_list(c, st, at, bytes)
    }
}

/// One host-floor handler: the instance's `Floor`, the caller, the arguments and the result
/// slots, exactly as `Linker::func_new` hands them over.
type FloorFn = fn(&Floor, &mut Caller<'_, ()>, &[Val], &mut [Val]) -> Result<()>;

/// The host floor: every `imports` function beneath `std:fs`, `std:args`, `std:process` and
/// `std:env`, one row each: the import name and its handler. The signature is not restated
/// here: `build.rs` reads it from `FS_FLOOR` in `compiler/check_intrinsics.vl` into
/// `FLOOR_SIGS`, and `floor_drift` refuses a name only one side holds.
const HOST_FLOOR: &[(&str, FloorFn)] = &[
    ("__fs_errno__", floor_fs_errno),
    ("__args_count__", floor_args_count),
    ("__fs_stat__", floor_fs_stat),
    ("__fs_size__", floor_fs_size),
    ("__fs_write__", floor_fs_write),
    ("__fs_write_at__", floor_fs_write_at),
    ("__fs_write_from__", floor_fs_write_from),
    ("__proc_exit__", floor_proc_exit),
    ("__fs_read__", floor_fs_read),
    ("__fs_read_range__", floor_fs_read_range),
    ("__fs_read_into__", floor_fs_read_into),
    ("__fs_list__", floor_fs_list),
    ("__args_get__", floor_args_get),
    ("__proc_spawn__", floor_proc_spawn),
    ("__proc_cpu__", floor_proc_cpu),
    ("__fs_mkdirs__", floor_fs_mkdirs),
    ("__fs_rmtree__", floor_fs_rmtree),
    ("__fs_unlink__", floor_fs_unlink),
    ("__proc_out__", floor_proc_out),
    ("__proc_err__", floor_proc_err),
    ("__env_get__", floor_env_get),
    ("__fs_meta__", floor_fs_meta),
    ("__io_write__", floor_io_write),
    ("__io_read__", floor_io_read),
    ("__io_terminal__", floor_io_terminal),
    ("__wasm_compile__", floor_wasm_compile),
    ("__wasm_instantiate__", floor_wasm_instantiate),
    ("__wasm_call__", floor_wasm_call),
    ("__wasm_push__", floor_wasm_push),
    ("__wasm_read__", floor_wasm_read),
    ("__wasm_global__", floor_wasm_global),
    ("__wasm_recorded__", floor_wasm_recorded),
    ("__wasm_stdout__", floor_wasm_stdout),
    ("__wasm_drop__", floor_wasm_drop),
    ("__wasm_error__", floor_wasm_error),
];

include!(concat!(env!("OUT_DIR"), "/floor_sigs.rs"));

/// The signature `FS_FLOOR` states for `name`; `floor_drift` guarantees a `HOST_FLOOR` name has one.
fn floor_sig(name: &str) -> &'static str {
    FLOOR_SIGS
        .iter()
        .find(|(n, _)| *n == name)
        .map_or("", |(_, s)| *s)
}

/// Every disagreement between the compiler's table and the host's handler names: a name one
/// side lacks, or lists twice.
#[cfg(test)]
fn floor_drift(sigs: &[(&str, &str)], handlers: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    for (i, (n, _)) in sigs.iter().enumerate() {
        if sigs[..i].iter().any(|(m, _)| m == n) {
            out.push(format!("FS_FLOOR lists `{n}` twice"));
        }
        if !handlers.contains(n) {
            out.push(format!("FS_FLOOR has `{n}`, HOST_FLOOR has no handler"));
        }
    }
    for (i, n) in handlers.iter().enumerate() {
        if handlers[..i].contains(n) {
            out.push(format!("HOST_FLOOR lists `{n}` twice"));
        }
        if !sigs.iter().any(|(m, _)| m == n) {
            out.push(format!("HOST_FLOOR has `{n}`, FS_FLOOR has no row"));
        }
    }
    out
}

#[cfg(test)]
mod floor_tests {
    use super::{floor_drift, FLOOR_SIGS, HOST_FLOOR};

    fn names() -> Vec<&'static str> {
        HOST_FLOOR.iter().map(|(n, _)| *n).collect()
    }

    #[test]
    fn host_floor_and_fs_floor_agree() {
        assert!(FLOOR_SIGS.len() >= 10, "parsed too few FS_FLOOR rows");
        assert_eq!(floor_drift(FLOOR_SIGS, &names()), Vec::<String>::new());
    }

    #[test]
    fn drift_control_names_each_side() {
        let mut sigs: Vec<(&str, &str)> = FLOOR_SIGS.to_vec();
        sigs.push(("__fs_new__", "() => i32"));
        let mut handlers = names();
        handlers.retain(|n| *n != "__env_get__");
        handlers.push("__fs_other__");
        let got = floor_drift(&sigs, &handlers);
        assert_eq!(got.len(), 3, "{got:?}");
    }
}

/// The parameter and result counts a `HOST_FLOOR` signature states: `void` is no result.
fn floor_sig_arity(sig: &str) -> (usize, usize) {
    let (params, result) = sig.split_once(" => ").unwrap_or((sig, ""));
    let inner = params.trim_start_matches('(').trim_end_matches(')');
    let n = if inner.is_empty() {
        0
    } else {
        inner.split(", ").count()
    };
    (n, usize::from(result != "void"))
}

/// Register the host-floor imports the module actually declares, from `HOST_FLOOR`.
///
/// GATED ON THE MODULE, twice over: a name the module does not import is never defined, and
/// a name it does import is defined with the module's OWN `FuncType`, so a signature drift
/// between emitter and host is an instantiation error naming the import rather than a wrong
/// answer at runtime. A declared arity that differs from the row's is refused here, naming
/// the import, rather than read out of bounds by the handler.
///
/// A row whose result is a `u8[]` is skipped when the module's list types were not found.
pub(crate) fn register_fs_imports(
    linker: &mut Linker<()>,
    module: &Module,
    errno: &Arc<Mutex<i32>>,
    out: Arc<dyn Fn(&[u8]) + Send + Sync>,
) -> Result<()> {
    let declared: Vec<(String, FuncType)> = module
        .imports()
        .filter(|i| i.module() == "imports")
        .filter_map(|i| match i.ty() {
            ExternType::Func(ft) => Some((i.name().to_string(), ft)),
            _ => None,
        })
        .collect();
    let floor = Floor {
        errno: errno.clone(),
        proc_io: Arc::new(Mutex::new((Vec::new(), Vec::new()))),
        proc_cpu: Arc::new(Mutex::new(-1)),
        list: u8_list_types(module),
        out,
        wasm: wasm_embed::Program::new(),
    };
    for &(name, handler) in HOST_FLOOR {
        let sig = floor_sig(name);
        if sig.is_empty() {
            bail!("host import `{name}` has no row in FS_FLOOR");
        }
        let Some((_, ft)) = declared.iter().find(|(n, _)| n == name) else {
            continue;
        };
        if sig.ends_with("=> u8[]") && floor.list.is_none() {
            continue;
        }
        let (params, results) = floor_sig_arity(sig);
        if ft.params().len() != params || ft.results().len() != results {
            bail!(
                "host import `{name}` is declared with {} parameter(s) and {} result(s), \
                 but this host provides `{sig}`",
                ft.params().len(),
                ft.results().len()
            );
        }
        let f = floor.clone();
        let drains = name != "__io_write__";
        linker.func_new("imports", name, ft.clone(), move |mut c, args, results| {
            // The window is empty whenever the host has control (`io`): what it holds goes first.
            if drains {
                io_drain_caller(&mut c, &*f.out);
            }
            handler(&f, &mut c, args, results)
        })?;
    }
    Ok(())
}

/// `__args_count__()` — how many arguments followed the source file on the `vl run`
/// command line. Cannot fail, so it does not write `errno`.
fn floor_args_count(
    _f: &Floor,
    _c: &mut Caller<'_, ()>,
    _a: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let n = PROGRAM_ARGS.lock().unwrap().len();
    results[0] = Val::I32(i32::try_from(n).unwrap_or(i32::MAX));
    Ok(())
}

/// `__proc_exit__(code)` — end the process NOW with `code`, answering nothing. The one
/// import that never returns, so the guest sees no result and there is no errno to set.
/// Both streams are flushed first: a `println!` line sink is line-buffered, and an exit
/// that dropped the program's own last line would be a silent loss.
fn floor_proc_exit(
    _f: &Floor,
    _c: &mut Caller<'_, ()>,
    args: &[Val],
    _r: &mut [Val],
) -> Result<()> {
    let Val::I32(code) = args[0] else {
        bail!("__proc_exit__: expected an i32 code");
    };
    use std::io::Write;
    stdout_or_stop(std::io::stdout().flush());
    finish_program_profile();
    std::io::stderr().flush().ok();
    std::process::exit(code);
}

/// A program's IO window (`io`): its memory and its `__vl_io_window__` global, read from the
/// instance being served at each drain.
pub(crate) type IoWin = (GuestMem, Global);

thread_local! {
    /// The window of the instance whose start function is running on this thread, taken at its
    /// first host call: after a trap in the start function there is no `Instance` to read it from.
    pub(crate) static START_WIN: std::cell::RefCell<Option<IoWin>> = const { std::cell::RefCell::new(None) };
}

/// A program's linear memory, unshared or shared (`--shared-memory`), read and written in place.
#[derive(Clone)]
pub(crate) enum GuestMem {
    Plain(Memory),
    Shared(SharedMemory),
}

impl GuestMem {
    pub(crate) fn of(e: Option<Extern>) -> Option<GuestMem> {
        match e {
            Some(Extern::Memory(m)) => Some(GuestMem::Plain(m)),
            Some(Extern::SharedMemory(m)) => Some(GuestMem::Shared(m)),
            _ => None,
        }
    }

    /// `[a, a + n)`, or `None` when it is out of range.
    pub(crate) fn read(&self, cx: impl AsContext, a: usize, n: usize) -> Option<Vec<u8>> {
        match self {
            GuestMem::Plain(m) => m.data(&cx).get(a..a + n).map(<[u8]>::to_vec),
            // SAFETY: a shared memory's bytes may change under another thread; each is read once.
            GuestMem::Shared(m) => m
                .data()
                .get(a..a + n)
                .map(|cells| cells.iter().map(|c| unsafe { *c.get() }).collect()),
        }
    }

    /// `b` at `a`; false when it does not fit.
    fn write(&self, mut cx: impl AsContextMut, a: usize, b: &[u8]) -> bool {
        match self {
            GuestMem::Plain(m) => match m.data_mut(&mut cx).get_mut(a..a + b.len()) {
                Some(dst) => {
                    dst.copy_from_slice(b);
                    true
                }
                None => false,
            },
            GuestMem::Shared(m) => match m.data().get(a..a + b.len()) {
                Some(cells) => {
                    // SAFETY: as `read`: each byte is written once, through its own cell.
                    for (c, v) in cells.iter().zip(b) {
                        unsafe { *c.get() = *v };
                    }
                    true
                }
                None => false,
            },
        }
    }
}

/// A new start function on this thread: nothing taken yet, and no carried stdout bytes.
pub(crate) fn io_start_reset() {
    START_WIN.with(|w| *w.borrow_mut() = None);
}

/// The window a module's `memory` and `__vl_io_window__` exports make, when it has both.
pub(crate) fn io_win(memory: Option<Extern>, window: Option<Extern>) -> Option<IoWin> {
    match (GuestMem::of(memory), window) {
        (Some(m), Some(Extern::Global(g))) => Some((m, g)),
        _ => None,
    }
}

/// The window of the instance a host call came from, also kept as the running start's.
fn io_win_of_caller(c: &mut Caller<'_, ()>) -> Option<IoWin> {
    let w = io_win(c.get_export("memory"), c.get_export("__vl_io_window__"))?;
    START_WIN.with(|s| *s.borrow_mut() = Some(w.clone()));
    Some(w)
}

/// The window of `inst`.
pub(crate) fn io_win_of_instance(store: &mut Store<()>, inst: &Instance) -> Option<IoWin> {
    io_win(
        inst.get_export(&mut *store, "memory"),
        inst.get_export(&mut *store, "__vl_io_window__"),
    )
}

/// What the window of the calling instance holds, sent to `out`.
pub(crate) fn io_drain_caller(c: &mut Caller<'_, ()>, out: &dyn Fn(&[u8])) {
    if let Some(w) = io_win_of_caller(c) {
        io_drain(c, &w, out);
    }
}

/// What window `w` holds (header: fill, then stream; bytes from offset 8), its fill cleared: the
/// stream and the bytes. A global still 0, or an empty fill, holds nothing.
pub(crate) fn io_take(mut cx: impl AsContextMut, w: &IoWin) -> Option<(i32, Vec<u8>)> {
    let (m, g) = w;
    let Val::I32(base) = g.get(&mut cx) else { return None };
    if base <= 0 {
        return None;
    }
    let b = base as usize;
    let head = m.read(&cx, b, 8)?;
    let n = i32::from_le_bytes(head[0..4].try_into().unwrap());
    let stream = i32::from_le_bytes(head[4..8].try_into().unwrap());
    if n <= 0 {
        return None;
    }
    let bytes = m.read(&cx, b + 8, n as usize)?;
    m.write(&mut cx, b, &0i32.to_le_bytes());
    Some((stream, bytes))
}

/// Sends what window `w` holds and clears its fill.
pub(crate) fn io_drain(cx: impl AsContextMut, w: &IoWin, out: &dyn Fn(&[u8])) {
    if let Some((stream, bytes)) = io_take(cx, w) {
        let _ = io_send(stream, &bytes, out);
    }
}

/// `bytes` on standard stream `stream`: stdout through the program's sink, stderr after stdout
/// is flushed so the two keep call order; `None` for any other stream. A failure on stdout ends
/// the program (STD3.6) inside the sink.
fn io_send(stream: i32, bytes: &[u8], out: &dyn Fn(&[u8])) -> Option<std::io::Result<()>> {
    use std::io::Write;
    match stream {
        1 => {
            out(bytes);
            // Out now, partial line included: the host is about to act, and its own buffer must
            // not hold what the program wrote before.
            stdout_or_stop(std::io::stdout().flush());
            Some(Ok(()))
        }
        2 => {
            stdout_or_stop(std::io::stdout().flush());
            Some(std::io::stderr().write_all(bytes))
        }
        _ => None,
    }
}

thread_local! {
    pub(crate) static QUIET_OUT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// `f` with a failed stdout send dropped: the send before a trap's report (STD3.6).
pub(crate) fn io_quiet<R>(f: impl FnOnce() -> R) -> R {
    QUIET_OUT.with(|q| q.set(true));
    let r = f();
    let _ = std::io::Write::flush(&mut std::io::stdout());
    QUIET_OUT.with(|q| q.set(false));
    r
}


/// The linear-memory range `[addr, addr + len)` as bytes; an empty slice when it is out of range.
fn io_range(c: &mut Caller<'_, ()>, addr: i32, len: i32) -> Vec<u8> {
    let Some(m) = GuestMem::of(c.get_export("memory")) else { return Vec::new() };
    m.read(&*c, addr.max(0) as usize, len.max(0) as usize).unwrap_or_default()
}

/// `__io_write__(fd, addr, len)` — the bytes at `[addr, addr + len)` on fd 1 (through the sink
/// `print` writes: stdout, or a capture under `vl test` and `--batch`) or fd 2 (after stdout is
/// flushed, so the streams keep call order); 0, or -errno. Any other fd writes nothing: -EBADF.
fn floor_io_write(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let (Val::I32(fd), Val::I32(addr), Val::I32(len)) = (&args[0], &args[1], &args[2]) else {
        bail!("__io_write__: expected (i32, i32, i32)");
    };
    let bytes = io_range(c, *addr, *len);
    let code = match io_send(*fd, &bytes, &*f.out) {
        None => wasi::EBADF,
        Some(Ok(())) => 0,
        Some(Err(e)) => wasi_errno(&e),
    };
    f.set_errno(code);
    results[0] = Val::I32(-code);
    Ok(())
}

/// `__io_read__(fd, addr, cap)` — up to `cap` bytes of stdin into `[addr, addr + cap)`: the count,
/// 0 at the end of input. Reads share the process's one buffered stdin. A read error ends the
/// program (STD3.7, D5.1) as `stdin_or_stop` does; any fd but 0, or stdin outside `vl run`, is 0.
fn floor_io_read(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    use std::io::BufRead;
    let (Val::I32(fd), Val::I32(addr), Val::I32(cap)) = (&args[0], &args[1], &args[2]) else {
        bail!("__io_read__: expected (i32, i32, i32)");
    };
    let mut got: Vec<u8> = Vec::new();
    let code = if *fd != 0 {
        wasi::EBADF
    } else if !PROGRAM_STDIN.load(std::sync::atomic::Ordering::Relaxed) {
        0
    } else {
        let mut input = std::io::stdin().lock();
        match input.fill_buf() {
            Ok(buf) => {
                let n = buf.len().min((*cap).max(0) as usize);
                got.extend_from_slice(&buf[..n]);
                input.consume(n);
            }
            Err(e) => stdin_or_stop(Err(e)),
        }
        0
    };
    if !got.is_empty() {
        if let Some(m) = GuestMem::of(c.get_export("memory")) {
            m.write(&mut *c, (*addr).max(0) as usize, &got);
        }
    }
    f.set_errno(code);
    results[0] = Val::I32(got.len() as i32);
    Ok(())
}

/// `__io_terminal__(fd)` — 1 when standard stream `fd` is a terminal under `vl run`, else 0; a
/// capture (`vl test`, `--batch`) is never one.
fn floor_io_terminal(
    _f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    use std::io::IsTerminal;
    let _ = io_win_of_caller(c);
    let Val::I32(fd) = args[0] else { bail!("__io_terminal__: expected (i32)") };
    let run = PROGRAM_STDIN.load(std::sync::atomic::Ordering::Relaxed);
    let t = run
        && match fd {
            0 => std::io::stdin().is_terminal(),
            1 => std::io::stdout().is_terminal(),
            2 => std::io::stderr().is_terminal(),
            _ => false,
        };
    results[0] = Val::I32(t as i32);
    Ok(())
}

/// An `i32` argument of a `__wasm_*__` row.
fn wasm_i32(v: &Val) -> Result<i32> {
    match v {
        Val::I32(n) => Ok(*n),
        _ => bail!("std:wasm: expected an i32 argument"),
    }
}

/// A `__wasm_*__` row's `i32` answer.
fn wasm_answer(out: wasm_embed::Out) -> Val {
    match out {
        wasm_embed::Out::I32(n) => Val::I32(n),
        wasm_embed::Out::I64(_) | wasm_embed::Out::Bytes(_) => Val::I32(-1),
    }
}

/// `__wasm_compile__(bytes)` — a module handle, or -1 with the cell set.
fn floor_wasm_compile(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let bytes = read_u8_list(c, &args[0])?;
    results[0] = wasm_answer(f.wasm.row(wasm_embed::Req::Compile(bytes))?);
    Ok(())
}

/// `__wasm_instantiate__(module, kind)` — an instance handle, or -1 with the cell set.
fn floor_wasm_instantiate(f: &Floor, _c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let req = wasm_embed::Req::Instantiate { module: wasm_i32(&args[0])?, kind: wasm_i32(&args[1])? };
    results[0] = wasm_answer(f.wasm.row(req)?);
    Ok(())
}

/// `__wasm_call__(instance, name, args, want)` — the export's answer (0 for none), or -1 with
/// the cell set.
fn floor_wasm_call(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let req = wasm_embed::Req::Call {
        inst: wasm_i32(&args[0])?,
        name: read_u8_list(c, &args[1])?,
        args: read_u8_list(c, &args[2])?,
        want: wasm_i32(&args[3])?,
    };
    results[0] = wasm_answer(f.wasm.row(req)?);
    Ok(())
}

/// `__wasm_push__(instance, name, text)` — 0, or -1 with the cell set.
fn floor_wasm_push(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let req = wasm_embed::Req::Push {
        inst: wasm_i32(&args[0])?,
        name: read_u8_list(c, &args[1])?,
        text: read_u8_list(c, &args[2])?,
    };
    results[0] = wasm_answer(f.wasm.row(req)?);
    Ok(())
}

/// `__wasm_read__(instance, len, at, args)` — the bytes, or EMPTY with the cell set.
fn floor_wasm_read(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let req = wasm_embed::Req::Read {
        inst: wasm_i32(&args[0])?,
        len: read_u8_list(c, &args[1])?,
        at: read_u8_list(c, &args[2])?,
        args: read_u8_list(c, &args[3])?,
    };
    let bytes = match f.wasm.row(req)? {
        wasm_embed::Out::Bytes(b) => b,
        _ => Vec::new(),
    };
    results[0] = f.u8_list(c, &bytes)?;
    Ok(())
}

/// `__wasm_global__(instance, name)` — the exported global's value, or 0 with the cell set.
fn floor_wasm_global(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let req = wasm_embed::Req::Global { inst: wasm_i32(&args[0])?, name: read_u8_list(c, &args[1])? };
    results[0] = match f.wasm.row(req)? {
        wasm_embed::Out::I64(v) => Val::I64(v),
        _ => Val::I64(0),
    };
    Ok(())
}

/// `__wasm_recorded__(instance)` — a "recorder" guest's set as little-endian `i32`s, ascending,
/// or EMPTY with the cell set.
fn floor_wasm_recorded(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let bytes = match f.wasm.row(wasm_embed::Req::Recorded(wasm_i32(&args[0])?))? {
        wasm_embed::Out::Bytes(b) => b,
        _ => Vec::new(),
    };
    results[0] = f.u8_list(c, &bytes)?;
    Ok(())
}

/// `__wasm_stdout__(instance)` — a "program" guest's kept standard output, or EMPTY with the
/// cell set.
fn floor_wasm_stdout(f: &Floor, c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    let bytes = match f.wasm.row(wasm_embed::Req::Stdout(wasm_i32(&args[0])?))? {
        wasm_embed::Out::Bytes(b) => b,
        _ => Vec::new(),
    };
    results[0] = f.u8_list(c, &bytes)?;
    Ok(())
}

/// `__wasm_drop__(instance)` — 0, or -1 with the cell set.
fn floor_wasm_drop(f: &Floor, _c: &mut Caller<'_, ()>, args: &[Val], results: &mut [Val]) -> Result<()> {
    results[0] = wasm_answer(f.wasm.row(wasm_embed::Req::Drop(wasm_i32(&args[0])?))?);
    Ok(())
}

/// `__wasm_error__()` — the last `__wasm_*__` row's outcome: EMPTY, or a kind byte and the
/// message. Read here, with no request to the embed thread.
fn floor_wasm_error(f: &Floor, c: &mut Caller<'_, ()>, _a: &[Val], results: &mut [Val]) -> Result<()> {
    results[0] = f.u8_list(c, &f.wasm.cell())?;
    Ok(())
}

/// `__args_get__(i)` — argument `i` as bytes, or EMPTY with `errno = EINVAL` for an
/// index outside `0 .. __args_count__()`.
fn floor_args_get(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let Val::I32(i) = args[0] else {
        bail!("__args_get__: expected an i32 index");
    };
    let picked = {
        let all = PROGRAM_ARGS.lock().unwrap();
        if i < 0 {
            None
        } else {
            all.get(i as usize).cloned()
        }
    };
    let out = match picked {
        Some(b) => {
            f.set_errno(0);
            b
        }
        None => {
            f.set_errno(wasi::EINVAL);
            Vec::new()
        }
    };
    results[0] = f.u8_list(c, &out)?;
    Ok(())
}

/// `__proc_spawn__(cwd, argv, env, stdin)` — run a program to completion and answer its exit code,
/// or a negative `-errno` when it could not be started (the exit code itself is an answer, never
/// a failure; there is no shell). `cwd` is empty for this program's own; `env` is NUL-separated `NAME=VALUE` entries to set and
/// bare `NAME` entries to remove, applied in order to a copy of the environment (empty block:
/// none); `stdin` is the child's whole input (empty: an immediate end of file). The child's CPU
/// time is left for `__proc_cpu__`.
fn floor_proc_spawn(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let dir = read_u8_list(c, &args[0])?;
    let block = read_u8_list(c, &args[1])?;
    let envb = read_u8_list(c, &args[2])?;
    let input = read_u8_list(c, &args[3])?;
    *f.proc_io.lock().unwrap() = (Vec::new(), Vec::new());
    *f.proc_cpu.lock().unwrap() = -1;
    let mut code = 0i32;
    let mut rc = 0i32;
    let mut parts = split_argv(&block);
    if parts.is_empty() || parts[0].is_empty() {
        code = wasi::EINVAL;
    } else {
        let prog = parts.remove(0);
        match os_string(&prog) {
            Err(bad) => code = bad,
            Ok(p) => {
                let mut cmd = std::process::Command::new(&p);
                if !dir.is_empty() {
                    match os_path(&dir) {
                        Ok(d) => {
                            cmd.current_dir(d);
                        }
                        Err(bad) => code = bad,
                    }
                }
                for a in &parts {
                    match os_string(a) {
                        Err(bad) => code = bad,
                        Ok(s) => {
                            cmd.arg(s);
                        }
                    }
                }
                if !envb.is_empty() {
                    for entry in split_argv(&envb) {
                        let (name, value) = match entry.iter().position(|b| *b == b'=') {
                            Some(i) => (&entry[..i], Some(&entry[i + 1..])),
                            None => (&entry[..], None),
                        };
                        match (os_string(name), value.map(os_string)) {
                            (Ok(n), None) => {
                                cmd.env_remove(n);
                            }
                            (Ok(n), Some(Ok(v))) => {
                                cmd.env(n, v);
                            }
                            (Err(bad), _) | (_, Some(Err(bad))) => code = bad,
                        }
                    }
                }
                if code == 0 {
                    match spawn_measured(&mut cmd, &input) {
                        Err(err) => code = wasi_errno(&err),
                        Ok((status, out, err, cpu)) => {
                            rc = child_code(status);
                            *f.proc_io.lock().unwrap() = (out, err);
                            *f.proc_cpu.lock().unwrap() = cpu;
                        }
                    }
                }
            }
        }
    }
    f.set_errno(code);
    results[0] = Val::I32(if code != 0 { -code } else { rc });
    Ok(())
}

/// `__proc_cpu__()` — the last `__proc_spawn__` child's user plus system CPU time in
/// microseconds, or -1 when it did not run or the host cannot measure it.
fn floor_proc_cpu(
    f: &Floor,
    _c: &mut Caller<'_, ()>,
    _a: &[Val],
    results: &mut [Val],
) -> Result<()> {
    results[0] = Val::I64(*f.proc_cpu.lock().unwrap());
    Ok(())
}

/// Run `cmd` with `input` on its stdin, capture both streams, and wait for it: its status,
/// stdout, stderr and CPU microseconds (-1 off unix). Unix waits with `wait4` so the child's own
/// resource usage is read, not the whole host's.
fn spawn_measured(
    cmd: &mut std::process::Command,
    input: &[u8],
) -> std::io::Result<(std::process::ExitStatus, Vec<u8>, Vec<u8>, i64)> {
    use std::io::{Read, Write};
    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = cmd.spawn()?;
    let mut sin = child.stdin.take();
    let mut sout = child.stdout.take().expect("piped");
    let mut serr = child.stderr.take().expect("piped");
    let feed = input.to_vec();
    let w = std::thread::spawn(move || {
        if let Some(s) = sin.as_mut() {
            // A child that exits without reading closes the pipe; that is its answer, not ours.
            let _ = s.write_all(&feed);
        }
    });
    let o = std::thread::spawn(move || {
        let mut v = Vec::new();
        let _ = sout.read_to_end(&mut v);
        v
    });
    let e = std::thread::spawn(move || {
        let mut v = Vec::new();
        let _ = serr.read_to_end(&mut v);
        v
    });
    let _ = w.join();
    let out = o.join().unwrap_or_default();
    let err = e.join().unwrap_or_default();
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        let pid = child.id() as libc::pid_t;
        let mut st: libc::c_int = 0;
        let mut ru: libc::rusage = unsafe { std::mem::zeroed() };
        loop {
            let r = unsafe { libc::wait4(pid, &mut st, 0, &mut ru) };
            if r == pid {
                break;
            }
            let en = std::io::Error::last_os_error();
            if en.kind() != std::io::ErrorKind::Interrupted {
                return Err(en);
            }
        }
        let us = |t: libc::timeval| i64::from(t.tv_sec) * 1_000_000 + i64::from(t.tv_usec);
        let cpu = us(ru.ru_utime) + us(ru.ru_stime);
        Ok((std::process::ExitStatus::from_raw(st), out, err, cpu))
    }
    #[cfg(not(unix))]
    {
        let status = child.wait()?;
        Ok((status, out, err, -1))
    }
}

/// `__proc_out__()` — the last `__proc_spawn__`'s captured stdout, EMPTY before the first run
/// and after a failed one. Cannot fail, so like `__args_count__` it leaves `errno` alone:
/// the reason the spawn failed stays readable after the caller has asked for the output.
fn floor_proc_out(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    _a: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let bytes = f.proc_io.lock().unwrap().0.clone();
    results[0] = f.u8_list(c, &bytes)?;
    Ok(())
}

/// `__proc_err__()` — the last `__proc_spawn__`'s captured stderr, as `__proc_out__`.
fn floor_proc_err(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    _a: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let bytes = f.proc_io.lock().unwrap().1.clone();
    results[0] = f.u8_list(c, &bytes)?;
    Ok(())
}

/// `__env_get__(name)` — the variable's value as bytes, or EMPTY with `errno` set:
/// `ENOENT` when it is not set, `EINVAL` for a name no environment can hold (empty, or
/// carrying `=` or NUL), `EILSEQ` for a value this platform cannot hand over as bytes.
/// A variable set to the EMPTY string answers empty with `errno` 0, which is the split.
fn floor_env_get(
    f: &Floor,
    c: &mut Caller<'_, ()>,
    args: &[Val],
    results: &mut [Val],
) -> Result<()> {
    let name = read_u8_list(c, &args[0])?;
    let mut out: Vec<u8> = Vec::new();
    let mut code = 0i32;
    if name.is_empty() || name.contains(&0) || name.contains(&b'=') {
        code = wasi::EINVAL;
    } else {
        match os_string(&name) {
            Err(bad) => code = bad,
            Ok(n) => match std::env::var_os(&n) {
                None => code = wasi::ENOENT,
                Some(v) => match os_str_bytes(&v) {
                    None => code = wasi::EILSEQ,
                    Some(b) => out = b,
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
