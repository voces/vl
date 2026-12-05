//! `vl run --engine=node|bun|deno|js`: the program runs on an external JavaScript engine instead
//! of wasmtime (docs/internals/js-engine-executor-design.md). The host compiles as usual, then
//! hands the module to `engine_shim.mjs` in a child process with the same host imports.
//!
//! Two things are prepared for the engine, and the module `vl build` writes is not one of them:
//! a COPY of the module whose start function is the export `__vl_start__` (so the shim holds the
//! exported `memory` before the top level runs), and, for a program that touches the host floor,
//! a companion module holding the program's own type section and four `u8[]` accessors. WasmGC
//! types are canonical across modules, so the companion's `u8[]` is the program's. Both are built
//! on every run from the module being run, and nothing is cached across programs.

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
    /// `(name, wasm type, mutable)` for each `extern` global import.
    ext_globals: Vec<(String, &'static str, bool)>,
    /// Each `extern` function import.
    ext_funcs: Vec<String>,
    shared_memory: bool,
    /// The type section's content and its type count, and the `u8[]` struct and backing array.
    types: Option<(std::ops::Range<usize>, u32)>,
    u8_list: Option<(u32, u32)>,
}

fn read_facts(bytes: &[u8]) -> Result<ModuleFacts> {
    use wasmparser::{
        CompositeInnerType, HeapType, Parser, Payload, StorageType, TypeRef, ValType as WV,
    };
    let mut f = ModuleFacts::default();
    // Every type in order: a func type's params and results, a struct's fields, an array's element.
    let mut subs: Vec<wasmparser::SubType> = Vec::new();
    let concrete = |v: &WV| -> Option<u32> {
        match v {
            WV::Ref(r) => match r.heap_type() {
                HeapType::Concrete(i) | HeapType::Exact(i) => i.as_module_index(),
                _ => None,
            },
            _ => None,
        }
    };
    let mut floor_types: Vec<u32> = Vec::new();
    for payload in Parser::new(0).parse_all(bytes) {
        match payload.map_err(|e| Error::msg(format!("the module does not decode: {e}")))? {
            Payload::TypeSection(r) => {
                let range = r.range();
                for rg in r {
                    let rg = rg.map_err(|e| Error::msg(format!("bad type section: {e}")))?;
                    subs.extend(rg.into_types());
                }
                f.types = Some((urange(range), subs.len() as u32));
            }
            Payload::ImportSection(r) => {
                for imp in r.into_imports() {
                    let imp = imp.map_err(|e| Error::msg(format!("bad import section: {e}")))?;
                    match (imp.module, imp.ty) {
                        ("imports", TypeRef::Func(t) | TypeRef::FuncExact(t)) => {
                            f.floor_rows.push(imp.name.to_string());
                            floor_types.push(t);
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
    // The `u8[]` wrapper the floor passes: `{backing: (ref (array i8)), len, cap}`, the shape
    // `u8_list_types` reflects on the wasmtime side.
    'found: for t in floor_types {
        let Some(CompositeInnerType::Func(ft)) =
            subs.get(t as usize).map(|s| &s.composite_type.inner)
        else {
            continue;
        };
        for v in ft.params().iter().chain(ft.results()) {
            let Some(st) = concrete(v) else { continue };
            let Some(CompositeInnerType::Struct(s)) =
                subs.get(st as usize).map(|s| &s.composite_type.inner)
            else {
                continue;
            };
            if s.fields.len() != 3 {
                continue;
            }
            let StorageType::Val(f0) = s.fields[0].element_type else {
                continue;
            };
            let Some(at) = concrete(&f0) else { continue };
            if let Some(CompositeInnerType::Array(a)) =
                subs.get(at as usize).map(|s| &s.composite_type.inner)
            {
                if matches!(a.0.element_type, StorageType::I8) {
                    f.u8_list = Some((st, at));
                    break 'found;
                }
            }
        }
    }
    Ok(f)
}

fn push_uleb(out: &mut Vec<u8>, mut v: u32) {
    loop {
        let b = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 {
            out.push(b);
            return;
        }
        out.push(b | 0x80);
    }
}

/// A non-negative type index as a heap type, which is a signed LEB.
fn push_s33(out: &mut Vec<u8>, v: u32) {
    let mut v = i64::from(v);
    loop {
        let b = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 && b & 0x40 == 0 {
            out.push(b);
            return;
        }
        out.push(b | 0x80);
    }
}

fn push_section(out: &mut Vec<u8>, id: u8, content: &[u8]) {
    out.push(id);
    push_uleb(out, content.len() as u32);
    out.extend_from_slice(content);
}

fn push_name(out: &mut Vec<u8>, s: &str) {
    push_uleb(out, s.len() as u32);
    out.extend_from_slice(s.as_bytes());
}

/// The companion module: the program's type section, extended by four function types, and
/// `new(len)`, `len(list)`, `get(list, i)` and `set(list, i, byte)` on the program's `u8[]`.
fn companion(
    bytes: &[u8],
    types: &std::ops::Range<usize>,
    n_types: u32,
    st: u32,
    at: u32,
) -> Vec<u8> {
    let content = &bytes[types.clone()];
    let mut p = 0usize;
    let n_groups = uleb(content, &mut p).unwrap_or(0);
    let mut ts = Vec::new();
    push_uleb(&mut ts, n_groups + 4);
    ts.extend_from_slice(&content[p..]);
    let rf = |out: &mut Vec<u8>| {
        out.push(0x64);
        push_s33(out, st);
    };
    ts.extend([0x60, 0x01, 0x7f, 0x01]); // new: (i32) -> (ref $st)
    rf(&mut ts);
    ts.extend([0x60, 0x01]); // len: (ref $st) -> i32
    rf(&mut ts);
    ts.extend([0x01, 0x7f]);
    ts.extend([0x60, 0x02]); // get: (ref $st, i32) -> i32
    rf(&mut ts);
    ts.extend([0x7f, 0x01, 0x7f]);
    ts.extend([0x60, 0x03]); // set: (ref $st, i32, i32) -> ()
    rf(&mut ts);
    ts.extend([0x7f, 0x7f, 0x00]);

    let mut fs = Vec::new();
    push_uleb(&mut fs, 4);
    for k in 0..4 {
        push_uleb(&mut fs, n_types + k);
    }
    let mut ex = Vec::new();
    push_uleb(&mut ex, 4);
    for (k, n) in ["new", "len", "get", "set"].iter().enumerate() {
        push_name(&mut ex, n);
        ex.push(0x00);
        push_uleb(&mut ex, k as u32);
    }
    let gc = |out: &mut Vec<u8>, op: u8, idx: u32| {
        out.extend([0xfb, op]);
        push_uleb(out, idx);
    };
    let mut bodies: Vec<Vec<u8>> = Vec::new();
    let mut b = vec![0x00, 0x20, 0x00];
    gc(&mut b, 0x07, at); // array.new_default
    b.extend([0x20, 0x00, 0x20, 0x00]);
    gc(&mut b, 0x00, st); // struct.new
    b.push(0x0b);
    bodies.push(b);
    let mut b = vec![0x00, 0x20, 0x00];
    gc(&mut b, 0x02, st); // struct.get $st 1
    b.extend([0x01, 0x0b]);
    bodies.push(b);
    let mut b = vec![0x00, 0x20, 0x00];
    gc(&mut b, 0x02, st); // struct.get $st 0
    b.extend([0x00, 0x20, 0x01]);
    gc(&mut b, 0x0d, at); // array.get_u
    b.push(0x0b);
    bodies.push(b);
    let mut b = vec![0x00, 0x20, 0x00];
    gc(&mut b, 0x02, st);
    b.extend([0x00, 0x20, 0x01, 0x20, 0x02]);
    gc(&mut b, 0x0e, at); // array.set
    b.push(0x0b);
    bodies.push(b);
    let mut code = Vec::new();
    push_uleb(&mut code, 4);
    for b in &bodies {
        push_uleb(&mut code, b.len() as u32);
        code.extend_from_slice(b);
    }

    let mut out = b"\0asm\x01\0\0\0".to_vec();
    push_section(&mut out, 1, &ts);
    push_section(&mut out, 3, &fs);
    push_section(&mut out, 7, &ex);
    push_section(&mut out, 10, &code);
    out
}

/// The module with its start function moved to the export `__vl_start__`, and how far that moved
/// the code section: an engine's frame offset minus this is the offset in `bytes`.
fn start_as_export(bytes: &[u8]) -> Result<(Vec<u8>, i64)> {
    let mut sections: Vec<(u8, std::ops::Range<usize>)> = Vec::new();
    let mut i = 8usize;
    while i < bytes.len() {
        let id = bytes[i];
        i += 1;
        let size =
            uleb(bytes, &mut i).ok_or_else(|| Error::msg("a section size does not decode"))?;
        let end = i + size as usize;
        sections.push((id, i..end));
        i = end;
    }
    let Some(start) = sections.iter().find(|s| s.0 == 8) else {
        return Ok((bytes.to_vec(), 0));
    };
    let mut p = start.1.start;
    let start_fn =
        uleb(bytes, &mut p).ok_or_else(|| Error::msg("the start section does not decode"))?;
    let entry = |ex: &mut Vec<u8>| {
        push_name(ex, "__vl_start__");
        ex.push(0x00);
        push_uleb(ex, start_fn);
    };
    let has_export = sections.iter().any(|s| s.0 == 7);
    let mut out = bytes[..8].to_vec();
    let (mut old_code, mut new_code) = (0i64, 0i64);
    for (id, r) in &sections {
        match id {
            7 => {
                let c = &bytes[r.clone()];
                let mut q = 0usize;
                let n = uleb(c, &mut q)
                    .ok_or_else(|| Error::msg("the export section does not decode"))?;
                let mut ex = Vec::new();
                push_uleb(&mut ex, n + 1);
                ex.extend_from_slice(&c[q..]);
                entry(&mut ex);
                push_section(&mut out, 7, &ex);
            }
            8 => {
                if !has_export {
                    let mut ex = Vec::new();
                    push_uleb(&mut ex, 1);
                    entry(&mut ex);
                    push_section(&mut out, 7, &ex);
                }
            }
            _ => {
                if *id == 10 {
                    old_code = r.start as i64;
                }
                push_section(&mut out, *id, &bytes[r.clone()]);
                if *id == 10 {
                    new_code = (out.len() - (r.end - r.start)) as i64;
                }
            }
        }
    }
    Ok((out, new_code - old_code))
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
    ]) {
        out.push("--allow-read");
    }
    // Removing a tree reads its entries, and a spawn in a directory first stats it (the shim).
    if any(&["__fs_rmtree__", "__proc_run_in__", "__proc_spawn__"]) && !out.contains(&"--allow-read") {
        out.push("--allow-read");
    }
    if any(&[
        "__fs_write__",
        "__fs_write_at__",
        "__fs_write_from__",
        "__fs_mkdirs__",
        "__fs_rmtree__",
    ]) {
        out.push("--allow-write");
    }
    // The rmtree floor refuses the home directory, so it reads where that is.
    if any(&["__fs_rmtree__"]) {
        out.push("--allow-sys=homedir");
    }
    // Deno's `child_process.spawnSync` reads the environment it hands the child, so a spawn
    // needs `--allow-env` as well as `--allow-run`.
    let spawns = any(&["__proc_run__", "__proc_run_in__", "__proc_spawn__"]);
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
        std::process::exit(1);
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
    let (program, delta) = start_as_export(bytes)?;
    std::fs::write(dir.join("program.wasm"), &program)?;
    let helper = match (&facts.types, facts.u8_list) {
        (Some((range, n)), Some((st, at))) => {
            std::fs::write(dir.join("u8.wasm"), companion(bytes, range, *n, st, at))?;
            true
        }
        _ => false,
    };
    std::fs::write(dir.join("shim.mjs"), SHIM)?;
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
            "{{\"engine\":\"{name}\",\"helper\":{helper},\"denoFlagsOverridden\":{},\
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
        .map(|t| render_trap(name, bytes, &t, delta));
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

/// The trap kinds the shim names, as wasmtime's `Trap` so the note is the one wasmtime prints.
fn trap_of(kind: &str) -> Option<Trap> {
    Some(match kind {
        "unreachable" => Trap::UnreachableCodeReached,
        "div0" => Trap::IntegerDivisionByZero,
        "overflow" => Trap::IntegerOverflow,
        "conversion" => Trap::BadConversionToInteger,
        "array" => Trap::ArrayOutOfBounds,
        "memory" => Trap::MemoryOutOfBounds,
        "null" => Trap::NullReference,
        "cast" => Trap::CastFailure,
        "stack" => Trap::StackOverflow,
        "alloc" => Trap::AllocationTooLarge,
        "table" => Trap::TableOutOfBounds,
        _ => return None,
    })
}

/// The report `vl run` prints for a trap on wasmtime, from the shim's `trap.txt`.
fn render_trap(engine: &str, bytes: &[u8], text: &str, delta: i64) -> String {
    use std::fmt::Write;
    let mut out = String::new();
    let mut lines = text.lines();
    let kind = lines.next().unwrap_or("other");
    let message = lines.next().unwrap_or("");
    let trap = trap_of(kind);
    match trap {
        Some(t) => writeln!(out, "Error: {t}").ok(),
        None => writeln!(out, "Error: the program trapped").ok(),
    };
    writeln!(out, "    ({engine}: {message})").ok();
    let mut map = SrcLocator::new(bytes);
    let mut frames = String::new();
    for l in lines {
        let Ok(off) = l.trim().parse::<i64>() else {
            continue;
        };
        let off = off - delta;
        if off < 0 {
            continue;
        }
        let off = off as u32;
        let Some(m) = map.as_mut() else {
            continue;
        };
        let Some(where_) = m.at(off) else {
            continue;
        };
        match m.function_name(off) {
            Some(n) => frames.push_str(&format!("    at {where_}  in `{n}`\n")),
            None => frames.push_str(&format!("    at {where_}\n")),
        }
    }
    if !frames.is_empty() {
        writeln!(out, "\nvl source frames (innermost first):").ok();
        out.push_str(&frames);
    } else if map.is_some() {
        // JavaScriptCore (Bun) names every wasm frame `unknown`, with no offset to map.
        writeln!(
            out,
            "\nnote: {engine} reports no wasm frame offsets, so no source line is shown"
        )
        .ok();
    }
    if let Some(note) = trap.and_then(trap_explanation) {
        writeln!(out, "\nnote: {note}").ok();
    }
    out
}
