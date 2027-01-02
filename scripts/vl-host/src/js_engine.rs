//! `vl run --engine=node|bun|deno|js`: the program runs on an external JavaScript engine instead
//! of wasmtime (docs/architecture/host-floor.md). The host compiles as usual, then
//! hands the module to `engine_shim.mjs` in a child process with the same host imports.
//!
//! The module runs unchanged. The shim loads it through the JS loader (`runtime/loader.js`,
//! written beside it), which runs the program body once the instance exists and crosses every
//! `u8[]` through the module's own helper exports (docs/architecture/js-embed.md).

use super::*;
use std::path::{Path, PathBuf};

/// The engine `--engine=` names. `Wasmtime` is the default and takes none of this file's path.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum EngineChoice {
    Wasmtime,
    Node,
    Bun,
    Deno,
    /// The first of node, bun, deno that is installed.
    AnyJs,
}

/// The engine a parsed `--engine=` value names (the seed checked it).
pub(crate) fn engine_named(v: &str) -> EngineChoice {
    match v {
        "node" => EngineChoice::Node,
        "bun" => EngineChoice::Bun,
        "deno" => EngineChoice::Deno,
        "js" => EngineChoice::AnyJs,
        _ => EngineChoice::Wasmtime,
    }
}

/// One JavaScript engine, found.
pub(crate) struct JsEngine {
    name: &'static str,
    bin: PathBuf,
}

const KINDS: [(&str, &str, &str); 3] = [
    ("node", "VL_NODE", "Node"),
    ("bun", "VL_BUN", "Bun"),
    ("deno", "VL_DENO", "Deno"),
];

/// The engine `choice` names, found through its `$VL_<ENGINE>` override or on `PATH`; `None` for
/// wasmtime. A missing engine is a usage error naming the binary and the override.
pub(crate) fn resolve(choice: EngineChoice) -> Option<JsEngine> {
    let want: &[usize] = match choice {
        EngineChoice::Wasmtime => return None,
        EngineChoice::Node => &[0],
        EngineChoice::Bun => &[1],
        EngineChoice::Deno => &[2],
        EngineChoice::AnyJs => &[0, 1, 2],
    };
    for &k in want {
        let (name, var, _) = KINDS[k];
        if let Some(bin) = find_engine(name, var) {
            return Some(JsEngine { name, bin });
        }
    }
    let message = if choice == EngineChoice::AnyJs {
        "vl run --engine=js: none of `node`, `bun` or `deno` is on PATH (install one, or set \
         $VL_NODE, $VL_BUN or $VL_DENO to its path)"
            .to_string()
    } else {
        let (name, var, pretty) = KINDS[want[0]];
        match std::env::var_os(var) {
            Some(p) => format!(
                "vl run --engine={name}: ${var} is `{}`, which is not an executable file",
                p.to_string_lossy()
            ),
            None => format!(
                "vl run --engine={name}: no `{name}` on PATH (install {pretty}, or set ${var} to \
                 its path)"
            ),
        }
    };
    eprintln!("{message}");
    std::process::exit(EXIT_USAGE);
}

fn find_engine(name: &str, var: &str) -> Option<PathBuf> {
    if let Some(p) = std::env::var_os(var) {
        let p = PathBuf::from(p);
        return is_executable(&p).then_some(p);
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|d| d.join(name))
        .find(|p| is_executable(p))
}

#[cfg(unix)]
fn is_executable(p: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}
#[cfg(not(unix))]
fn is_executable(p: &Path) -> bool {
    p.is_file() || p.with_extension("exe").is_file()
}

/// What the module asks of a host, read once with wasmparser.
#[derive(Default)]
struct ModuleFacts {
    /// Every `imports` function the module declares.
    floor_rows: Vec<String>,
    /// `(name, wasm type, mutable)` for each `extern` global import; any type but a number is V128,
    /// which no `--extern` value spells.
    ext_globals: Vec<(String, ValType, bool)>,
    /// Each `extern` function import.
    ext_funcs: Vec<String>,
    shared_memory: bool,
}

fn read_facts(bytes: &[u8]) -> Result<ModuleFacts> {
    use wasmparser::{Parser, Payload, TypeRef, ValType as WV};
    let mut f = ModuleFacts::default();
    for payload in Parser::new(0).parse_all(bytes) {
        match payload.map_err(|e| Error::msg(format!("the module does not decode: {e}")))? {
            Payload::ImportSection(r) => {
                for imp in r.into_imports() {
                    let imp = imp.map_err(|e| Error::msg(format!("bad import section: {e}")))?;
                    match (imp.module, imp.ty) {
                        ("imports", TypeRef::Func(_) | TypeRef::FuncExact(_)) => {
                            f.floor_rows.push(imp.name.to_string())
                        }
                        ("extern", TypeRef::Func(_) | TypeRef::FuncExact(_)) => {
                            f.ext_funcs.push(imp.name.to_string())
                        }
                        ("extern", TypeRef::Global(g)) => {
                            let ty = match g.content_type {
                                WV::I32 => ValType::I32,
                                WV::I64 => ValType::I64,
                                WV::F32 => ValType::F32,
                                WV::F64 => ValType::F64,
                                _ => ValType::V128,
                            };
                            f.ext_globals.push((imp.name.to_string(), ty, g.mutable));
                        }
                        (_, TypeRef::Memory(m)) if m.shared => f.shared_memory = true,
                        _ => {}
                    }
                }
            }
            Payload::MemorySection(r) => {
                for m in r {
                    if m.map_err(|e| Error::msg(format!("bad memory section: {e}")))?
                        .shared
                    {
                        f.shared_memory = true;
                    }
                }
            }
            _ => {}
        }
    }
    Ok(f)
}

/// The Deno flags a module's floor rows need: none for a program that touches no floor row.
fn deno_permissions(rows: &[String]) -> Vec<&'static str> {
    let any = |names: &[&str]| rows.iter().any(|r| names.contains(&r.as_str()));
    let mut out = Vec::new();
    if any(&[
        "__fs_read__",
        "__fs_read_range__",
        "__fs_read_into__",
        "__fs_list__",
        "__fs_stat__",
        "__fs_size__",
        "__fs_meta__",
        "__fs_real__",
        "__fs_temp_dir__",
        "__proc_cwd__",
    ]) {
        out.push("--allow-read");
    }
    // Removing a tree reads its entries, removing a file reads its kind, a rename needs both
    // permissions, and a spawn in a directory first stats it (the shim).
    let reads = any(&[
        "__fs_rmtree__",
        "__fs_unlink__",
        "__fs_rename__",
        "__proc_spawn__",
        "__proc_begin__",
        "__proc_end__",
        "__proc_apart__",
        "__proc_signal__",
    ]);
    if reads && !out.contains(&"--allow-read") {
        out.push("--allow-read");
    }
    if any(&[
        "__fs_write__",
        "__fs_write_at__",
        "__fs_write_from__",
        "__fs_mkdirs__",
        "__fs_rmtree__",
        "__fs_unlink__",
        "__fs_rename__",
        "__fs_temp_dir__",
    ]) {
        out.push("--allow-write");
    }
    // The rmtree floor refuses the home directory, so it reads where that is.
    if any(&["__fs_rmtree__"]) {
        out.push("--allow-sys=homedir");
    }
    // Deno's `child_process.spawnSync` reads the environment it hands the child, so a spawn
    // needs `--allow-env` as well as `--allow-run`. A temporary directory reads `$TMPDIR`.
    let spawns = any(&["__proc_spawn__", "__proc_begin__", "__proc_apart__", "__proc_signal__"]);
    if any(&["__env_get__", "__fs_temp_dir__"]) || spawns {
        out.push("--allow-env");
    }
    if spawns {
        out.push("--allow-run");
    }
    if any(&["__websocket_open__", "__http_begin__"]) {
        out.push("--allow-net");
    }
    out
}

/// `s` as a JSON string.
pub(crate) fn json_str(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

/// `b` as a JSON string of one character per byte, U+0000 to U+00FF, which holds bytes that are
/// not UTF-8.
fn json_bytes(b: &[u8]) -> String {
    json_str(&b.iter().map(|&c| c as char).collect::<String>())
}

/// A scratch directory removed when the run ends, however it ends.
struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const SHIM: &str = include_str!("engine_shim.mjs");
/// The JS loader the shim imports, the same bytes the npm package `@voces/vl-runtime` ships.
const LOADER: &str = include_str!("../../../runtime/loader.js");

/// What one run on an engine left: its exit code, what it printed when captured, and the trap
/// report (`render_trap`) when it trapped.
pub(crate) struct Launched {
    pub(crate) code: i32,
    pub(crate) stdout: Vec<u8>,
    pub(crate) stderr: Vec<u8>,
    pub(crate) trap: Option<String>,
}

/// Run `bytes` on `engine` with the program arguments `vl run` collected, and exit with the
/// child's code. A trap the shim reports is printed the way wasmtime's would be, mapped to source
/// lines through the module's `vl-src` rows.
pub(crate) fn run(engine: &JsEngine, bytes: &[u8]) -> Result<()> {
    if read_facts(bytes)?.shared_memory {
        eprintln!(
            "vl run --engine={}: a --shared-memory module runs on wasmtime only",
            engine.name
        );
        std::process::exit(EXIT_USAGE);
    }
    let l = launch(engine, bytes, false)?;
    use std::io::Write;
    if let Some(t) = l.trap {
        eprint!("{t}");
        std::io::stdout().flush().ok();
        std::process::exit(EXIT_TRAPPED);
    }
    if l.code != 0 {
        std::io::stdout().flush().ok();
        #[cfg(unix)]
        end_by(l.code);
        std::process::exit(l.code);
    }
    Ok(())
}

/// Run `bytes` on `engine` once. `capture` pipes the program's stdout and stderr into the answer
/// (`vl run --batch`); otherwise they are this process's own.
pub(crate) fn launch(engine: &JsEngine, bytes: &[u8], capture: bool) -> Result<Launched> {
    let name = engine.name;
    let facts = read_facts(bytes)?;
    if facts.shared_memory {
        bail!("vl run --engine={name}: a --shared-memory module runs on wasmtime only");
    }
    if let Some(f) = facts.ext_funcs.iter().find(|f| !EXTERN_FNS.contains(&f.as_str())) {
        bail!("{}", unprovided_extern(f));
    }
    let defines = GLOBAL_DEFINES.lock().unwrap().clone();
    let ext_bools = extern_bool_names(bytes);
    let mut externs = Vec::new();
    for (g, ty, mutable) in &facts.ext_globals {
        let (shown, bits) = match define_value(&defines, g, ty, &ext_bools)? {
            Val::I32(v) => ("i32", v.to_string()),
            Val::I64(v) => ("i64", v.to_string()),
            Val::F32(b) => ("f32", b.to_string()),
            Val::F64(b) => ("f64", b.to_string()),
            _ => unreachable!("define_value answers a scalar"),
        };
        externs.push(format!(
            "{{\"name\":{},\"type\":\"{shown}\",\"mutable\":{mutable},\"value\":\"{bits}\"}}",
            json_str(g)
        ));
    }
    let globals: Vec<&str> = facts.ext_globals.iter().map(|g| g.0.as_str()).collect();
    refuse_undeclared_defines(&defines, &globals)?;

    // `$VL_ENGINE_DIR` keeps the files the engine was given, for a test or a bug report.
    let kept = std::env::var_os("VL_ENGINE_DIR").map(PathBuf::from);
    let dir = kept.clone().unwrap_or_else(|| {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        std::env::temp_dir().join(format!("vl-engine-{}-{stamp}", std::process::id()))
    });
    // The user's alone: `config.json` holds the program's arguments and some variables.
    let mut own_dir = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut own_dir, 0o700);
    own_dir.recursive(true).create(&dir)?;
    for left in ["trap.txt", "passed", "ended"] {
        let _ = std::fs::remove_file(dir.join(left));
    }
    let scratch = kept.is_none().then(|| Scratch(dir.clone()));
    std::fs::write(dir.join("program.wasm"), bytes)?;
    std::fs::write(dir.join("shim.mjs"), SHIM)?;
    std::fs::write(dir.join("loader.js"), LOADER)?;
    let args: Vec<String> = PROGRAM_ARGS
        .lock()
        .unwrap()
        .iter()
        .map(|a| json_bytes(a))
        .collect();
    // An engine hands a program its variables as text, so one that is not UTF-8 goes as bytes.
    let raw_env: Vec<String> = std::env::vars_os()
        .filter(|(n, v)| n.to_str().is_none() || v.to_str().is_none())
        .filter_map(|(n, v)| Some((crate::os_str_bytes(&n).ok()?, crate::os_str_bytes(&v).ok()?)))
        .map(|(n, v)| format!("[{},{}]", json_bytes(&n), json_bytes(&v)))
        .collect();
    let deno_override = std::env::var("VL_DENO_FLAGS").ok();
    std::fs::write(
        dir.join("config.json"),
        format!(
            "{{\"engine\":\"{name}\",\"denoFlagsOverridden\":{},\"hears\":{},\
             \"args\":[{}],\"rawEnv\":[{}],\"externs\":[{}]}}\n",
            deno_override.is_some(),
            !capture,
            args.join(","),
            raw_env.join(","),
            externs.join(",")
        ),
    )?;

    let mut cmd = std::process::Command::new(&engine.bin);
    match name {
        "deno" => {
            let own = dir.to_string_lossy().to_string();
            let wanted: Vec<String> = match &deno_override {
                Some(v) => v.split_whitespace().map(str::to_string).collect(),
                None => deno_permissions(&facts.floor_rows)
                    .into_iter()
                    .map(str::to_string)
                    .collect(),
            };
            cmd.args(["run", "--quiet", "--no-prompt", "--no-config", "--no-lock"]);
            // The shim reads its own directory and writes a trap there; a broader grant covers it.
            if !wanted
                .iter()
                .any(|w| w == "--allow-read" || w == "--allow-all" || w == "-A")
            {
                cmd.arg(format!("--allow-read={own}"));
            }
            if !wanted
                .iter()
                .any(|w| w == "--allow-write" || w == "--allow-all" || w == "-A")
            {
                cmd.arg(format!("--allow-write={own}"));
            }
            cmd.args(&wanted);
        }
        "node" => {
            cmd.arg("--no-warnings");
        }
        _ => {
            // Bun adds the working directory's `.env` to the variables and runs its `bunfig.toml`.
            let config = dir.join("vl-bunfig.toml");
            std::fs::write(&config, "")?;
            cmd.arg("--no-env-file").arg(format!("--config={}", config.display()));
        }
    }
    cmd.arg(dir.join("shim.mjs")).arg(&dir);
    let started = |e: std::io::Error| {
        Error::msg(format!(
            "vl run --engine={name}: could not start `{}`: {e}",
            engine.bin.display()
        ))
    };
    let (code, stdout, stderr) = if capture {
        cmd.stdin(std::process::Stdio::null());
        let out = cmd.output().map_err(started)?;
        (code_of(out.status), out.stdout, out.stderr)
    } else {
        (run_through(&mut cmd, &dir).map_err(started)?, Vec::new(), Vec::new())
    };
    let trap = std::fs::read_to_string(dir.join("trap.txt"))
        .ok()
        .map(|t| render_trap(name, bytes, &t));
    drop(scratch);
    Ok(Launched {
        code,
        stdout,
        stderr,
        trap,
    })
}

/// The engine that runs now, or 0, and the signal that it is to get once it does.
#[cfg(unix)]
static ENGINE: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);
#[cfg(unix)]
static EARLY: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);
/// The first signal that came, with when, as `32 * milliseconds + signal`, and the second one, or 0.
#[cfg(unix)]
static FIRST: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
#[cfg(unix)]
static SECOND: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);
/// The file that tells the shim of a signal passed on.
#[cfg(unix)]
static PASSED: std::sync::OnceLock<std::ffi::CString> = std::sync::OnceLock::new();

/// From here on a SIGINT or SIGTERM doesn't end this process, but is the engine's, whose program may hear it: what a terminal sends
/// reaches the engine too, and what another process sends goes on to it. A second one ends the engine, also where that is busy. The same
/// one within 50 ms is the first, since `timeout` sends it twice.
#[cfg(unix)]
fn pass_stops() {
    use std::sync::atomic::Ordering::SeqCst;
    fn send(signal: i32) {
        match ENGINE.load(SeqCst) {
            0 => EARLY.store(signal, SeqCst),
            engine => {
                unsafe { libc::kill(engine, signal) };
            }
        }
    }
    extern "C" fn pass(signal: i32, info: *mut libc::siginfo_t, _: *mut libc::c_void) {
        #[cfg(target_vendor = "apple")]
        let errno = unsafe { libc::__error() };
        #[cfg(not(target_vendor = "apple"))]
        let errno = unsafe { libc::__errno_location() };
        // What runs just then may be about to read it.
        let had_errno = unsafe { *errno };
        let mut at = libc::timespec { tv_sec: 0, tv_nsec: 0 };
        unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &mut at) };
        let now = at.tv_sec as i64 * 1000 + at.tv_nsec as i64 / 1_000_000;
        match FIRST.compare_exchange(0, now * 32 + signal as i64, SeqCst, SeqCst) {
            // Above 0 it is the system's own.
            Ok(_) if unsafe { (*info).si_code } <= 0 || ENGINE.load(SeqCst) == 0 => {
                if let Some(file) = PASSED.get() {
                    unsafe { libc::close(libc::open(file.as_ptr(), libc::O_CREAT | libc::O_WRONLY, 0o600)) };
                }
                send(signal);
            }
            Ok(_) => {}
            Err(had) if had % 32 == signal as i64 && now - had / 32 < 50 => {}
            Err(_) => {
                SECOND.store(signal, SeqCst);
                send(libc::SIGKILL);
            }
        }
        unsafe { *errno = had_errno };
    }
    let handler: extern "C" fn(i32, *mut libc::siginfo_t, *mut libc::c_void) = pass;
    for signal in [libc::SIGINT, libc::SIGTERM] {
        unsafe {
            let mut action: libc::sigaction = std::mem::zeroed();
            action.sa_sigaction = handler as usize;
            action.sa_flags = libc::SA_SIGINFO | libc::SA_RESTART;
            libc::sigaction(signal, &action, std::ptr::null_mut());
        }
    }
}

/// Waits for `cmd`, whose files are in `dir` and which gets the signals meanwhile: its exit code.
fn run_through(cmd: &mut std::process::Command, dir: &std::path::Path) -> std::io::Result<i32> {
    #[cfg(not(unix))]
    {
        let _ = dir;
        return cmd.status().map(code_of);
    }
    #[cfg(unix)]
    {
        use std::os::unix::{ffi::OsStrExt, process::ExitStatusExt};
        use std::sync::atomic::Ordering::SeqCst;
        if let Ok(file) = std::ffi::CString::new(dir.join("passed").as_os_str().as_bytes()) {
            let _ = PASSED.set(file);
        }
        pass_stops();
        let mut child = cmd.spawn()?;
        ENGINE.store(child.id() as i32, SeqCst);
        let early = EARLY.swap(0, SeqCst);
        if early != 0 {
            unsafe { libc::kill(child.id() as i32, early) };
        }
        let status = child.wait();
        ENGINE.store(0, SeqCst);
        let status = status?;
        let second = SECOND.load(SeqCst);
        if second != 0 {
            return Ok(128 + second);
        }
        // A copy of the signal that it has heard can end it on its way out.
        let ended = std::fs::read_to_string(dir.join("ended")).ok().and_then(|t| t.parse().ok());
        Ok(match (status.signal(), ended) {
            (Some(libc::SIGINT | libc::SIGTERM), Some(code)) => code,
            _ => code_of(status),
        })
    }
}

/// The exit code of an engine that ended as `status` says.
fn code_of(status: std::process::ExitStatus) -> i32 {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        status.code().unwrap_or_else(|| 128 + status.signal().unwrap_or(0))
    }
    #[cfg(not(unix))]
    status.code().unwrap_or(1)
}

/// Ends this process as `code` says a signal ended the engine, so that a shell sees what it was and stops a loop around `vl run`.
#[cfg(unix)]
fn end_by(code: i32) {
    for signal in [libc::SIGINT, libc::SIGTERM] {
        if code == 128 + signal {
            unsafe {
                libc::signal(signal, libc::SIG_DFL);
                libc::raise(signal);
            }
        }
    }
}

/// The report `vl run` prints for a trap on a JavaScript engine, from the shim's `trap.txt`: its
/// message, then one offset per frame into the module as `vl` wrote it. Rendered by the seed
/// (`trap_render`), which names the kind from the message; without one it is the engine's message.
fn render_trap(engine: &str, bytes: &[u8], text: &str) -> String {
    let mut lines = text.lines();
    let message = lines.next().unwrap_or("");
    let frames: Vec<u32> = lines
        .filter_map(|l| l.trim().parse::<i64>().ok())
        .filter(|off| *off >= 0)
        .map(|off| off as u32)
        .collect();
    trap_render("trapReportBuild", Some(bytes), &["", "", engine, message], &frames)
        .unwrap_or_else(|| format!("Error: {engine}: {message}\n"))
}
