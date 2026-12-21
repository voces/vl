//! `vl run --engine=node|bun|deno|js`: the program runs on an external JavaScript engine instead
//! of wasmtime (docs/internals/js-engine-executor-design.md). The host compiles as usual, then
//! hands the module to `engine_shim.mjs` in a child process with the same host imports.
//!
//! The module runs unchanged. The shim loads it through the JS loader (`runtime/loader.js`,
//! written beside it), which runs the program body once the instance exists and crosses every
//! `u8[]` through the module's own helper exports (docs/architecture/js-embed.md).

use super::*;
use crate::floor::PROGRAM_ARGS;
use crate::program::{
    extern_bool_names, parse_global_value, EXTERN_FLAG, EXTERN_FNS, GLOBAL_DEFINES,
};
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
    /// `(name, wasm type, mutable)` for each `extern` global import.
    ext_globals: Vec<(String, &'static str, bool)>,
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
                                WV::I32 => "i32",
                                WV::I64 => "i64",
                                WV::F32 => "f32",
                                WV::F64 => "f64",
                                _ => "other",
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
    ]) {
        out.push("--allow-read");
    }
    // Removing a tree reads its entries, removing a file reads its kind, and a spawn in a
    // directory first stats it (the shim).
    let reads = any(&["__fs_rmtree__", "__fs_unlink__", "__proc_spawn__"]);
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
    ]) {
        out.push("--allow-write");
    }
    // The rmtree floor refuses the home directory, so it reads where that is.
    if any(&["__fs_rmtree__"]) {
        out.push("--allow-sys=homedir");
    }
    // Deno's `child_process.spawnSync` reads the environment it hands the child, so a spawn
    // needs `--allow-env` as well as `--allow-run`.
    let spawns = any(&["__proc_spawn__"]);
    if any(&["__env_get__"]) || spawns {
        out.push("--allow-env");
    }
    if spawns {
        out.push("--allow-run");
    }
    out
}

fn json_str(s: &str) -> String {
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
        std::process::exit(EXIT_FAILED);
    }
    if l.code != 0 {
        std::io::stdout().flush().ok();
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
    for f in &facts.ext_funcs {
        if !EXTERN_FNS.contains(&f.as_str()) {
            bail!(
                "extern function `{f}` is declared but this host does not provide it \
                 (`vl` implements: {})",
                EXTERN_FNS.join(", ")
            );
        }
    }
    let defines = GLOBAL_DEFINES.lock().unwrap().clone();
    let ext_bools = extern_bool_names(bytes);
    let mut externs = Vec::new();
    for (g, ty, mutable) in &facts.ext_globals {
        let Some((_, raw)) = defines.iter().find(|(n, _)| n == g) else {
            bail!(
                "extern `{g}` is not supplied — pass {EXTERN_FLAG} {g}=<value>, or build \
                 it with `vl build` and link it against the unit or host that exports `{g}`"
            );
        };
        let vt = match *ty {
            "i32" => ValType::I32,
            "i64" => ValType::I64,
            "f32" => ValType::F32,
            "f64" => ValType::F64,
            _ => bail!(
                "extern global `{g}` has a type `{EXTERN_FLAG}` cannot spell \
                 (it takes i32, i64, f32 and f64 globals)"
            ),
        };
        let bits = match parse_global_value(g, &vt, ext_bools.contains(g), raw)? {
            Val::I32(v) => (v as i64).to_string(),
            Val::I64(v) => v.to_string(),
            Val::F32(b) => b.to_string(),
            Val::F64(b) => b.to_string(),
            _ => unreachable!("parse_global_value answers a scalar"),
        };
        externs.push(format!(
            "{{\"name\":{},\"type\":\"{ty}\",\"mutable\":{mutable},\"value\":\"{bits}\"}}",
            json_str(g)
        ));
    }
    for (d, _) in &defines {
        if !facts.ext_globals.iter().any(|(g, _, _)| g == d) {
            let declared: Vec<&str> = facts.ext_globals.iter().map(|g| g.0.as_str()).collect();
            let have = if declared.is_empty() {
                "it declares no extern global".to_string()
            } else {
                format!("it declares: {}", declared.join(", "))
            };
            bail!("`{EXTERN_FLAG} {d}=…` names no extern global this program declares ({have})");
        }
    }

    // `$VL_ENGINE_DIR` keeps the files the engine was given, for a test or a bug report.
    let kept = std::env::var_os("VL_ENGINE_DIR").map(PathBuf::from);
    let dir = kept.clone().unwrap_or_else(|| {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        std::env::temp_dir().join(format!("vl-engine-{}-{stamp}", std::process::id()))
    });
    std::fs::create_dir_all(&dir)?;
    let _ = std::fs::remove_file(dir.join("trap.txt"));
    let scratch = kept.is_none().then(|| Scratch(dir.clone()));
    std::fs::write(dir.join("program.wasm"), bytes)?;
    std::fs::write(dir.join("shim.mjs"), SHIM)?;
    std::fs::write(dir.join("loader.js"), LOADER)?;
    let args: Vec<String> = PROGRAM_ARGS
        .lock()
        .unwrap()
        .iter()
        .map(|a| json_str(&String::from_utf8_lossy(a)))
        .collect();
    let deno_override = std::env::var("VL_DENO_FLAGS").ok();
    std::fs::write(
        dir.join("config.json"),
        format!(
            "{{\"engine\":\"{name}\",\"denoFlagsOverridden\":{},\
             \"args\":[{}],\"externs\":[{}]}}\n",
            deno_override.is_some(),
            args.join(","),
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
        _ => {}
    }
    cmd.arg(dir.join("shim.mjs")).arg(&dir);
    let started = |e: std::io::Error| {
        Error::msg(format!(
            "vl run --engine={name}: could not start `{}`: {e}",
            engine.bin.display()
        ))
    };
    let (status, stdout, stderr) = if capture {
        cmd.stdin(std::process::Stdio::null());
        let out = cmd.output().map_err(started)?;
        (out.status, out.stdout, out.stderr)
    } else {
        (cmd.status().map_err(started)?, Vec::new(), Vec::new())
    };
    let trap = std::fs::read_to_string(dir.join("trap.txt"))
        .ok()
        .map(|t| render_trap(name, bytes, &t));
    drop(scratch);
    let code = status.code().unwrap_or_else(|| {
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            128 + status.signal().unwrap_or(0)
        }
        #[cfg(not(unix))]
        {
            1
        }
    });
    Ok(Launched {
        code,
        stdout,
        stderr,
        trap,
    })
}

/// The report `vl run` prints for a trap on a JavaScript engine, from the shim's `trap.txt`: its
/// message, then one offset per frame into the module as `vl` wrote it (the shim maps the loader's
/// start deferral back). Rendered by the seed (`trap_report`), which names the kind from the
/// message; without one it is the engine's message.
fn render_trap(engine: &str, bytes: &[u8], text: &str) -> String {
    let mut lines = text.lines();
    let message = lines.next().unwrap_or("");
    let frames: Vec<u32> = lines
        .filter_map(|l| l.trim().parse::<i64>().ok())
        .filter(|off| *off >= 0)
        .map(|off| off as u32)
        .collect();
    crate::program::trap_report(Some(bytes), "", engine, message, &frames)
        .unwrap_or_else(|| format!("Error: {engine}: {message}\n"))
}
