//! Running a compiled program: its host imports and externs, instantiation, JS-compatible number
//! rendering for `print`, and the trap report.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use wasmtime::*;
use crate::floor::{QUIET_OUT, START_WIN};
use crate::test_runner::{TRAP_KEEP, TRAP_REASON};
use crate::{EXIT_FAILED, EXIT_STDOUT_CLOSED, from_user, Palette};
use crate::compile::{StrIn, StrOut};
use crate::compile_cache::user_module;
use crate::engine::{
    arm_program_store, copying_seed_engine, finish_program_profile, guest_fuel_on,
    start_program_profile,
};
use crate::floor::{
    io_drain, io_drain_caller, io_quiet, io_start_reset, io_win_of_instance, register_fs_imports,
};
use crate::optimize::{note_src_map, src_rows_load, uleb, wasm_name};
use crate::seed::{load_compiler, report_seed};

/// The SHORTEST round-tripping decimal for `v` in `{:e}` layout, chosen as ECMA-262
/// `Number::toString` step 5 chooses it: the fewest digits that round-trip, then the candidate
/// closest to `v`, then on an exact tie the even last digit.
///
/// `format!("{:e}", v)` gives the fewest digits, `k`, but on an exact tie Rust's shortest
/// formatter takes the odd last digit (D1011). `{:.*e}` at precision `k` is the correctly
/// rounded, half-to-even candidate, so when it round-trips it is the closest and the spec's
/// choice. When it does not, the other neighbour at `k` digits is the one that does, and that
/// is the one `{:e}` produced. 2^-24 is such a case: its 16-digit half-to-even candidate
/// `…062` falls in the narrower gap below a power of two and does not round-trip (D16472).
fn shortest_sci(v: f64) -> String {
    let shortest = format!("{:e}", v);
    let mant = shortest.split('e').next().unwrap_or("");
    let k = mant.bytes().filter(|b| b.is_ascii_digit()).count().max(1);
    let even = format!("{:.*e}", k - 1, v);
    if even.parse::<f64>() == Ok(v) {
        even
    } else {
        shortest
    }
}

/// `shortest_sci` at f32's own precision: the fewest digits that read back as the same f32,
/// then the closest, then the even last digit (D18496).
fn shortest_sci32(v: f32) -> String {
    let shortest = format!("{:e}", v);
    let mant = shortest.split('e').next().unwrap_or("");
    let k = mant.bytes().filter(|b| b.is_ascii_digit()).count().max(1);
    let even = format!("{:.*e}", k - 1, v);
    if even.parse::<f32>() == Ok(v) {
        even
    } else {
        shortest
    }
}

/// Render an f64 exactly as JS `String(v)` does (ECMA-262 `Number::toString`, radix 10). The JS
/// hosts (`playground/src/runtime.ts`, `vl run --engine=node`) sink through `String(v)`, so a
/// corpus `@log` line reads the same under either host; `tests/node/host_float_print.ts`
/// compares the two over every power of two, the subnormal boundaries and a random sample.
///
/// The digit string is `shortest_sci`'s, the spec's step 5. This function is the layout, where
/// Rust's `{}` differs from JS in four places:
///
/// | value           | Rust `{}`                | JS `String(v)` |
/// | --------------- | ------------------------ | -------------- |
/// | `-0.0`          | `-0`                      | `0`            |
/// | `1e21`          | `1000000000000000000000`  | `1e+21`        |
/// | `1e-7`          | `0.0000001`               | `1e-7`         |
/// | `f64::INFINITY` | `inf`                     | `Infinity`     |
fn js_number_to_string(v: f64) -> String {
    js_special(v).unwrap_or_else(|| js_layout(v < 0.0, &shortest_sci(v.abs())))
}

/// An f32 rendered by `js_number_to_string`'s rule at its own width: the digits are the shortest
/// that read back as the same f32, not those of its f64 widening (`0.1 as f32` prints `0.1`).
fn js_f32_to_string(v: f32) -> String {
    js_special(v as f64).unwrap_or_else(|| js_layout(v < 0.0, &shortest_sci32(v.abs())))
}

/// The specials of `Number::toString`: NaN, the infinities, and both zeros as `0`.
fn js_special(v: f64) -> Option<String> {
    if v.is_nan() {
        return Some("NaN".to_string());
    }
    if v.is_infinite() {
        return Some(if v > 0.0 { "Infinity" } else { "-Infinity" }.to_string());
    }
    // `v == 0.0` holds for BOTH signs of zero, which is exactly the spec's rule:
    // `Number::toString` returns "0" for -0 as well as +0.
    if v == 0.0 {
        return Some("0".to_string());
    }
    None
}

/// `Number::toString`'s layout of a finite nonzero value given its shortest `{:e}` digits.
fn js_layout(neg: bool, sci: &str) -> String {
    let (mant, exp) = sci
        .split_once('e')
        .expect("Rust's {:e} always emits an exponent");
    // `s` in the spec's terms: the shortest digit string, no radix point.
    let digits: String = mant.chars().filter(|c| *c != '.').collect();
    let k = digits.len() as i32;
    let n = exp.parse::<i32>().expect("{:e} exponent is an integer") + 1;
    let body = if k <= n && n <= 21 {
        // Integral, no exponent needed: the digits then `n - k` zeros.
        format!("{}{}", digits, "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        // A radix point inside the digits.
        format!("{}.{}", &digits[..n as usize], &digits[n as usize..])
    } else if -6 < n && n <= 0 {
        // Leading "0." then `-n` zeros. The `-6` boundary is the spec's, and is why
        // `1e-6` prints positionally (`0.000001`) while `1e-7` does not.
        format!("0.{}{}", "0".repeat((-n) as usize), digits)
    } else {
        // Exponential form. The exponent is always signed, and the radix point
        // appears only when there is more than one digit (`1e+21`, not `1.e+21`).
        let e = n - 1;
        let head = if k == 1 {
            digits.clone()
        } else {
            format!("{}.{}", &digits[..1], &digits[1..])
        };
        format!("{}e{}{}", head, if e >= 0 { "+" } else { "-" }, e.abs())
    };
    if neg {
        format!("-{body}")
    } else {
        body
    }
}

/// A trap's text, rendered by the seed's `build` export (compiler/trap_report.vl) from raw facts:
/// `head` the engine's text, `root` the error's root cause, `engine` a JavaScript engine's name
/// (empty for wasmtime), `message` the trap's own text, and `frames` each frame's module offset,
/// located against `module`'s `vl-src` rows. `None` when the seed does not load; a seed that loads
/// without the renderer is named on stderr first.
pub(crate) fn trap_render(
    build: &str,
    module: Option<&[u8]>,
    head: &str,
    root: &str,
    engine: &str,
    message: &str,
    frames: &[u32],
) -> Option<String> {
    let seed_engine = copying_seed_engine().ok()?;
    let (mut store, inst) = load_compiler(&seed_engine, &report_seed()).ok()?;
    if inst.get_export(&mut store, build).is_none() {
        eprintln!("vl: the compiler seed has no `{build}` export, so this failure prints unrendered");
        return None;
    }
    let f = |store: &mut Store<()>, name: &str| inst.get_typed_func::<i32, i32>(&mut *store, name);
    inst.get_typed_func::<(), i32>(&mut store, "trapReset").ok()?.call(&mut store, ()).ok()?;
    let rows = match module {
        Some(b) => src_rows_load(&mut store, &inst, b).unwrap_or(false),
        None => false,
    };
    f(&mut store, "trapRowsSet").ok()?.call(&mut store, i32::from(rows)).ok()?;
    let input = StrIn::probe(&mut store, &inst, "trapIn").ok()?;
    let commit = f(&mut store, "trapInCommit").ok()?;
    let add = f(&mut store, "trapFrameAdd").ok()?;
    for (field, text) in [(0, head), (1, root), (2, engine), (3, message)] {
        input.send(&mut store, text).ok()?;
        commit.call(&mut store, field).ok()?;
    }
    for off in frames {
        add.call(&mut store, *off as i32).ok()?;
    }
    inst.get_typed_func::<(), i32>(&mut store, build).ok()?.call(&mut store, ()).ok()?;
    StrOut::probe(&mut store, &inst, "trapReport").ok()?.read(&mut store).ok()
}

/// A trapped program's report, rendered by the seed's `trapReportBuild` (`trap_render`).
pub(crate) fn trap_report(
    module: Option<&[u8]>,
    head: &str,
    engine: &str,
    message: &str,
    frames: &[u32],
) -> Option<String> {
    trap_render("trapReportBuild", module, head, "", engine, message, frames)
}

/// Instantiate an emitted VL program with the host print-import family and run it
/// (top-level statements run via the wasm start function). Print output streams to
/// stdout as it arrives, coloured per `palette` — which `run_cmd` resolves from
/// `--color` and stdout's own `isatty`, so a redirected `vl run` is escape-free.
pub(crate) fn run_program(engine: &Engine, bytes: &[u8], palette: Palette) -> Result<()> {
    run_program_with(
        engine,
        bytes,
        |bytes: &[u8]| {
            use std::io::Write;
            stdout_or_stop(std::io::stdout().write_all(bytes));
        },
        palette,
    )
}

/// A program's stdout write or flush that failed ends the program (STD3.6, D5.1): quietly with
/// `EXIT_STDOUT_CLOSED` when its reader has gone, else with the reason and `EXIT_FAILED`.
pub(crate) fn stdout_or_stop(r: std::io::Result<()>) {
    let Err(e) = r else { return };
    // The send before a trap's report: its failure is dropped so the trap is still reported.
    if QUIET_OUT.with(std::cell::Cell::get) {
        return;
    }
    if e.kind() == std::io::ErrorKind::BrokenPipe {
        std::process::exit(EXIT_STDOUT_CLOSED);
    }
    eprintln!("vl: cannot write the program's standard output: {e}");
    std::process::exit(EXIT_FAILED);
}

/// A program's stdin read that failed ends the program (STD3.7, D5.1) with the reason and
/// `EXIT_FAILED`, after the output written so far, as a failed stdout write does.
pub(crate) fn stdin_or_stop(r: std::io::Result<()>) {
    let Err(e) = r else { return };
    stdout_or_stop(std::io::Write::flush(&mut std::io::stdout()));
    eprintln!("vl: cannot read the program's standard input: {e}");
    std::process::exit(EXIT_FAILED);
}

/// `run_program` with the print destination injected: every print import emits one
/// line, newline included, and a `std:io` stdout write its exact text, through `sink`.
/// The default (`run_program`) streams it to stdout as it arrives; `vl run --batch` captures them into a per-case
/// buffer instead (many programs, one process, separated outputs).
pub(crate) fn run_program_with(
    engine: &Engine,
    bytes: &[u8],
    sink: impl Fn(&[u8]) + Send + Sync + Clone + 'static,
    palette: Palette,
) -> Result<()> {
    run_compiled(engine, bytes, None, sink, palette)
}

/// `run_program_with` over a module the caller may already have compiled from `bytes`
/// (`compile_and_run`'s cache check compiles it once); `None` compiles it here.
pub(crate) fn run_compiled(
    engine: &Engine,
    bytes: &[u8],
    module: Option<Module>,
    sink: impl Fn(&[u8]) + Send + Sync + Clone + 'static,
    palette: Palette,
) -> Result<()> {
    // The `vl-src` rows for THIS module, so a trap frame's offset resolves to a line.
    note_src_map(bytes);
    let module = match module {
        Some(m) => m,
        None => from_user(user_module(engine, bytes))?,
    };
    // The instance is dropped: `vl run` runs the start function (the program's top
    // level) and exits. `vl test` needs the instance back to call exports on it, so
    // it goes through `instantiate_program` directly.
    start_program_profile(engine, &module)?;
    let ran = instantiate_program(engine, &module, &extern_bool_names(bytes), sink, palette);
    finish_program_profile();
    let (store, _) = ran?;
    report_program_fuel(&store);
    Ok(())
}

/// Under `$VL_FUEL=1`, print `[fuel] program: <n>` to stderr: the fuel the program's own store
/// burned running its start function, about one unit per guest instruction, the same on every run
/// of the same module (`scripts/bench-fuel.vl` ratchets it).
fn report_program_fuel(store: &Store<()>) {
    if guest_fuel_on() {
        if let Ok(left) = store.get_fuel() {
            eprintln!("[fuel] program: {}", u64::MAX - left);
        }
    }
}

/// The extern functions every `vl` host provides, in the order a refusal lists them.
pub(crate) const EXTERN_FNS: &[&str] = &["nowMillis", "entropyU64", "monotonicNanos"];

/// Nanoseconds since this process first asked, the value `monotonicNanos()` answers. The
/// anchor is the first call, so the first reading is near 0 and later ones never go back.
fn monotonic_nanos() -> i64 {
    static ANCHOR: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
    let start = *ANCHOR.get_or_init(std::time::Instant::now);
    i64::try_from(start.elapsed().as_nanos()).unwrap_or(i64::MAX)
}

/// Milliseconds since the Unix epoch, the value `nowMillis()` answers. A clock before the
/// epoch is 0 rather than negative, and a clock past `i64::MAX` ms saturates: neither is
/// reachable on a sane host, and both keep the import total.
fn now_millis() -> i64 {
    match std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        Ok(d) => i64::try_from(d.as_millis()).unwrap_or(i64::MAX),
        Err(_) => 0,
    }
}

/// Refuse an extern whose DECLARED signature is not the one this host implements. The name
/// is the contract, so a program declaring `nowMillis(): i32` is not asking for this
/// function — and saying so here is better than a wasmtime type error naming no source.
fn expect_extern_sig(name: &str, ft: &FuncType, params: &[&str], result: &[&str]) -> Result<()> {
    // `ValType` implements neither `PartialEq` nor `Debug`, so the comparison and the message
    // both run over these tags — which are also the VL spellings the author wrote.
    fn tag(v: &ValType) -> &'static str {
        if v.is_i32() {
            "i32"
        } else if v.is_i64() {
            "i64"
        } else if v.is_f32() {
            "f32"
        } else if v.is_f64() {
            "f64"
        } else {
            "<non-scalar>"
        }
    }
    let ps: Vec<&str> = ft.params().map(|v| tag(&v)).collect();
    let rs: Vec<&str> = ft.results().map(|v| tag(&v)).collect();
    if ps != params || rs != result {
        bail!(
            "extern function `{name}` is declared `({}) -> ({})`, but this host provides \
             `({}) -> ({})`",
            ps.join(", "),
            rs.join(", "),
            params.join(", "),
            result.join(", ")
        );
    }
    Ok(())
}

/// Register the user externs (`extern function`) this module declares.
///
/// The module's import section IS the manifest, so this walks it: a name in the registry is
/// defined with the module's OWN `FuncType` (a signature drift is then a named refusal, not
/// a wrong answer), and a name outside it is a LOAD error naming the function. That refusal
/// is the enforcement half of the design — the invoker must implement every extern — and it
/// is deliberately better worded than wasmtime's anonymous `unknown import`.
/// Under `vl test` (`STUB_EXTERNS`) such a name is a stub that fails only the test that calls it.
///
/// `vl build` does NOT apply it: a built module is for whatever host will run it, and this
/// list describes only the one embedded here.
///
/// An extern GLOBAL is defined only from a `vl run --extern` value (`GLOBAL_DEFINES`);
/// without one it refuses, and a define naming no declared global refuses too.
fn register_extern_imports(
    linker: &mut Linker<()>,
    store: &mut Store<()>,
    module: &Module,
    ext_bools: &[String],
) -> Result<()> {
    let defines = GLOBAL_DEFINES.lock().unwrap().clone();
    let mut declared_globals: Vec<String> = Vec::new();
    for imp in module.imports() {
        if imp.module() != "extern" {
            continue;
        }
        let name = imp.name().to_string();
        // An `extern let`/`extern const` is state another unit or the embedder owns, so this
        // host defines one only from a value the caller gave; it never invents a zero.
        if let ExternType::Global(gt) = imp.ty() {
            let Some((_, raw)) = defines.iter().find(|(n, _)| *n == name) else {
                bail!(
                    "extern `{name}` is not supplied — pass {EXTERN_FLAG} {name}=<value>, or build \
                     it with `vl build` and link it against the unit or host that exports `{name}`"
                );
            };
            let is_bool = ext_bools.iter().any(|b| *b == name);
            let val = parse_global_value(&name, gt.content(), is_bool, raw)?;
            let global = Global::new(&mut *store, gt, val)?;
            linker.define(&mut *store, "extern", &name, global)?;
            declared_globals.push(name);
            continue;
        }
        let ExternType::Func(ft) = imp.ty() else {
            bail!("extern `{name}` is not imported as a function");
        };
        match name.as_str() {
            // The first entry, and the one the external consumer asked for: a wall clock.
            "nowMillis" => {
                expect_extern_sig(&name, &ft, &[], &["i64"])?;
                linker.func_new("extern", "nowMillis", ft, move |_c, _a, results| {
                    results[0] = Val::I64(now_millis());
                    Ok(())
                })?;
            }
            // `std:time`'s monotonic clock, for measuring intervals and time-outs.
            "monotonicNanos" => {
                expect_extern_sig(&name, &ft, &[], &["i64"])?;
                linker.func_new("extern", "monotonicNanos", ft, move |_c, _a, results| {
                    results[0] = Val::I64(monotonic_nanos());
                    Ok(())
                })?;
            }
            // `std:random`'s entropy source: 64 bits from the operating system.
            "entropyU64" => {
                expect_extern_sig(&name, &ft, &[], &["i64"])?;
                linker.func_new("extern", "entropyU64", ft, move |_c, _a, results| {
                    let mut b = [0u8; 8];
                    if let Err(e) = getrandom::fill(&mut b) {
                        bail!("entropyU64: the operating system has no entropy to give: {e}");
                    }
                    results[0] = Val::I64(i64::from_le_bytes(b));
                    Ok(())
                })?;
            }
            // Under `vl test` a module is often imported only for its pure functions, so an
            // unprovided extern is a stub that fails the test that CALLS it, naming the extern.
            _ if STUB_EXTERNS.load(Ordering::Relaxed) => {
                let msg = format!(
                    "extern function `{name}` was called, but `vl test` does not provide it \
                     (`vl` implements: {}); test the code that calls it under the host \
                     that implements it",
                    EXTERN_FNS.join(", ")
                );
                linker.func_new("extern", &name, ft, move |_c, _a, _r| bail!("{msg}"))?;
            }
            _ => bail!(
                "extern function `{name}` is declared but this host does not provide it \
                 (`vl` implements: {})",
                EXTERN_FNS.join(", ")
            ),
        }
    }
    // A define the program never declares is a typo or a stale command line, not a no-op. Under
    // `vl test` and `vl run --batch` one command line serves many modules, so it is checked there
    // against the name only when no module declares it (`note_used_defines`).
    note_used_defines(&declared_globals);
    for (name, _) in &defines {
        if STRICT_DEFINES.load(Ordering::Relaxed) && !declared_globals.contains(name) {
            let have = if declared_globals.is_empty() {
                "it declares no extern global".to_string()
            } else {
                format!("it declares: {}", declared_globals.join(", "))
            };
            bail!("`{EXTERN_FLAG} {name}=…` names no extern global this program declares ({have})");
        }
    }
    Ok(())
}

/// The `vl run` flag that supplies an extern global's value, spelled once so a ruling on its
/// name is a one-line change.
pub(crate) const EXTERN_FLAG: &str = "--extern";

/// Every `vl run --extern NAME=VALUE`, in command-line order, with the value still
/// text: its type is the declared global's, known only once the module is loaded. Empty
/// unless `vl run` filled it, as `PROGRAM_ARGS` is.
pub(crate) static GLOBAL_DEFINES: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

/// Whether each module must declare every `--extern` name: true for a single `vl run`, false
/// under `vl test` and `vl run --batch`, where one command line serves many modules.
pub(crate) static STRICT_DEFINES: AtomicBool = AtomicBool::new(true);

/// Whether an extern function this host does not implement is defined as a stub that fails
/// when called, instead of refusing the load: true under `vl test` only.
pub(crate) static STUB_EXTERNS: AtomicBool = AtomicBool::new(false);

/// The `--extern` names some instantiated module declared, for the many-module check.
static USED_DEFINES: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn note_used_defines(declared: &[String]) {
    let mut used = USED_DEFINES.lock().unwrap();
    for d in declared {
        if !used.contains(d) {
            used.push(d.clone());
        }
    }
}

/// Under `vl test` / `vl run --batch`: the `--extern` names no module declared, or `None`.
pub(crate) fn unused_defines_error() -> Option<String> {
    let used = USED_DEFINES.lock().unwrap();
    let unused: Vec<String> = GLOBAL_DEFINES
        .lock()
        .unwrap()
        .iter()
        .filter(|(n, _)| !used.contains(n))
        .map(|(n, _)| n.clone())
        .collect();
    if unused.is_empty() {
        return None;
    }
    Some(format!(
        "`{EXTERN_FLAG}` names no extern global any module here declares: {}",
        unused.join(", ")
    ))
}

/// The `extern let`/`extern const` globals a module's `vl-abi` section gives crossing kind
/// `boolean` (docs/architecture/js-embed.md), which cross as a plain i32. Empty when
/// the section is absent (a module from another producer, or one whose custom sections were
/// stripped) or names a generation this host does not read.
pub(crate) fn extern_bool_names(bytes: &[u8]) -> Vec<String> {
    const ABI_GEN: u8 = 1;
    const ABI_BOOL: u8 = 5;
    const ABI_SCALAR: u8 = 9;
    let mut out = Vec::new();
    if bytes.len() < 8 || &bytes[0..4] != b"\0asm" {
        return out;
    }
    let mut i = 8usize;
    while i < bytes.len() {
        let id = bytes[i];
        i += 1;
        let Some(size) = uleb(bytes, &mut i) else {
            return out;
        };
        let Some(end) = i.checked_add(size as usize) else {
            return out;
        };
        if end > bytes.len() {
            return out;
        }
        if id == 0 {
            let mut p = i;
            if wasm_name(bytes, &mut p).as_deref() == Some("vl-abi") {
                if bytes.get(p) != Some(&ABI_GEN) {
                    return out;
                }
                p += 1;
                // Four vectors of `name, vec(kind), kind` rows; the last is the extern globals. A
                // kind-9 byte is followed by its domain key, a ULEB.
                let kind_at = |p: &mut usize| -> Option<u8> {
                    let k = *bytes.get(*p)?;
                    *p += 1;
                    if k == ABI_SCALAR {
                        uleb(bytes, p)?;
                    }
                    Some(k)
                };
                for vector in 0..4 {
                    let Some(n) = uleb(bytes, &mut p) else {
                        return Vec::new();
                    };
                    for _ in 0..n {
                        let Some(name) = wasm_name(bytes, &mut p) else {
                            return Vec::new();
                        };
                        let Some(np) = uleb(bytes, &mut p) else {
                            return Vec::new();
                        };
                        for _ in 0..np {
                            if kind_at(&mut p).is_none() {
                                return Vec::new();
                            }
                        }
                        let Some(kind) = kind_at(&mut p) else {
                            return Vec::new();
                        };
                        if vector == 3 && kind == ABI_BOOL {
                            out.push(name);
                        }
                    }
                }
                return out;
            }
        }
        i = end;
    }
    out
}

/// An integer spelled in decimal or `0x` hex, with an optional leading `-`.
fn parse_define_int(raw: &str) -> Option<i128> {
    let (neg, body) = match raw.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, raw),
    };
    let mag = match body.strip_prefix("0x").or_else(|| body.strip_prefix("0X")) {
        Some(hex) if !hex.is_empty() && hex.chars().all(|c| c.is_ascii_hexdigit()) => {
            i128::from_str_radix(hex, 16).ok()?
        }
        Some(_) => return None,
        None if !body.is_empty() && body.chars().all(|c| c.is_ascii_digit()) => {
            body.parse::<i128>().ok()?
        }
        None => return None,
    };
    Some(if neg { -mag } else { mag })
}

/// The value `--extern name=raw` gives a global of wasm type `ty`. An integer global
/// takes an integer, signed or as its unsigned bit pattern (`0xFFFFFFFF` is an i32's -1); a
/// float global takes any number Rust's float parser reads. Anything else names the global.
pub(crate) fn parse_global_value(name: &str, ty: &ValType, is_bool: bool, raw: &str) -> Result<Val> {
    let bad = |what: &str| -> Error {
        Error::msg(format!(
            "`{EXTERN_FLAG} {name}={raw}`: `{name}` is {what}, and `{raw}` is not one"
        ))
    };
    let range = || -> Error {
        Error::msg(format!(
            "`{EXTERN_FLAG} {name}={raw}`: `{raw}` is out of range for `{name}`'s type"
        ))
    };
    // A boolean crosses as an i32, and any value but 0 or 1 would be neither `true` nor `false`.
    if is_bool && ty.is_i32() {
        return match raw {
            "true" | "1" => Ok(Val::I32(1)),
            "false" | "0" => Ok(Val::I32(0)),
            _ => Err(bad("a boolean global, which takes true, false, 1 or 0")),
        };
    }
    // A finite spelling that rounds to an infinity is out of range, as an integer's would be;
    // `inf`, `infinity` and `nan` stay accepted as what they say.
    let spells_inf = |r: &str| r.to_ascii_lowercase().contains("inf");
    if ty.is_i32() {
        let v =
            parse_define_int(raw).ok_or_else(|| bad("an i32 global, which takes an integer"))?;
        if v < i32::MIN as i128 || v > u32::MAX as i128 {
            return Err(range());
        }
        return Ok(Val::I32(v as u32 as i32));
    }
    if ty.is_i64() {
        let v =
            parse_define_int(raw).ok_or_else(|| bad("an i64 global, which takes an integer"))?;
        if v < i64::MIN as i128 || v > u64::MAX as i128 {
            return Err(range());
        }
        return Ok(Val::I64(v as u64 as i64));
    }
    if ty.is_f32() {
        let v: f32 = raw
            .parse()
            .map_err(|_| bad("an f32 global, which takes a number"))?;
        if v.is_infinite() && !spells_inf(raw) {
            return Err(range());
        }
        return Ok(Val::F32(v.to_bits()));
    }
    if ty.is_f64() {
        let v: f64 = raw
            .parse()
            .map_err(|_| bad("an f64 global, which takes a number"))?;
        if v.is_infinite() && !spells_inf(raw) {
            return Err(range());
        }
        return Ok(Val::F64(v.to_bits()));
    }
    bail!(
        "extern global `{name}` has a type `{EXTERN_FLAG}` cannot spell \
         (it takes i32, i64, f32 and f64 globals)"
    )
}

/// Instantiate an already-loaded program module with the host print-import family,
/// returning the live store + instance. Instantiation RUNS the start function (the
/// VL program's top level), which for a `*.test.vl` module is the registration pass.
///
/// Every print import emits one line, newline included, through `sink`, and a `std:io`
/// stdout write emits its exact text there too; the sink is `Send + Sync +
/// Clone + 'static` so a test worker can point it at that worker's own capture
/// buffer, which is what makes per-test output attribution structural rather than
/// console-patching (each instance runs one test at a time).
///
/// `palette` is where ANSI enters — and the ONLY place a program's own output can
/// acquire it. It reaches the per-type VALUE imports (i32/i64/f32/f64/bool) and
/// not the string family, which is Node's split: `console.log(5)` colours,
/// `console.log("s")` does not. Every capture sink passes `Palette::OFF`, so a
/// redirected, batched or `vl test`-captured program is escape-free by
/// construction rather than by a downstream strip.
pub(crate) fn instantiate_program(
    engine: &Engine,
    module: &Module,
    ext_bools: &[String],
    sink: impl Fn(&[u8]) + Send + Sync + Clone + 'static,
    palette: Palette,
) -> Result<(Store<()>, Instance)> {
    let chars: Arc<Mutex<Vec<u8>>> = Arc::default();
    let mut store = Store::new(engine, ());
    arm_program_store(&mut store);
    // All the fuel there is, so metering never traps; an engine without fuel refuses, harmlessly.
    if guest_fuel_on() {
        let _ = store.set_fuel(u64::MAX);
    }
    let mut linker = Linker::new(engine);

    let s = sink.clone();
    linker.func_wrap("imports", "__print_i32__", move |mut c: Caller<'_, ()>, v: i32| {
        io_drain_caller(&mut c, &s);
        palette.emit(&s, &v.to_string())
    })?;
    let s = sink.clone();
    linker.func_wrap("imports", "__print_i64__", move |mut c: Caller<'_, ()>, v: i64| {
        io_drain_caller(&mut c, &s);
        palette.emit(&s, &v.to_string())
    })?;
    // f64: rendered through `js_number_to_string`, which is JS `String(v)`: the JS hosts sink
    // through `String(v)`, so a corpus `@log` line reads the same under either.
    let s = sink.clone();
    linker.func_wrap("imports", "__print_f64__", move |mut c: Caller<'_, ()>, v: f64| {
        io_drain_caller(&mut c, &s);
        palette.emit(&s, &js_number_to_string(v))
    })?;
    // f32: the same rule at the f32's own width (D18496); the JS hosts render it alike
    // (`runtime/loader.js`, `renderF32`).
    let s = sink.clone();
    linker.func_wrap("imports", "__print_f32__", move |mut c: Caller<'_, ()>, v: f32| {
        io_drain_caller(&mut c, &s);
        palette.emit(&s, &js_f32_to_string(v))
    })?;
    // Node colours `true`/`false` with the SAME yellow it gives numbers
    // (`util.inspect.styles.boolean === 'yellow'`), so this shares `Palette::value`
    // rather than inventing a second entry.
    let s = sink.clone();
    linker.func_wrap("imports", "__print_bool__", move |mut c: Caller<'_, ()>, v: i32| {
        io_drain_caller(&mut c, &s);
        palette.emit(&s, if v != 0 { "true" } else { "false" })
    })?;
    // NO PALETTE BELOW THIS LINE. `__print_char__`/`__print_str_flush__` carry a
    // VL `string` value's own bytes; a bare string prints raw on a terminal
    // exactly as it does in a pipe, and the renderer's output can therefore never
    // pick up an escape on its way through a template hole or a log file.
    let c = chars.clone();
    // STAGE 2c: the argument is a UTF-8 **byte**, not a code point. The guest streams a
    // string's storage bytes verbatim, so the host does no transcoding at all — where it
    // used to run `char::from_u32` per element and rebuild a `String` from scratch, it now
    // accumulates raw bytes and decodes ONCE per line.
    linker.func_wrap("imports", "__print_char__", move |b: i32| {
        c.lock().unwrap().push(b as u8);
    })?;
    let c = chars.clone();
    let s = sink.clone();
    linker.func_wrap("imports", "__print_str_flush__", move |mut cx: Caller<'_, ()>| {
        io_drain_caller(&mut cx, &s);
        let mut buf = c.lock().unwrap();
        // The string's own bytes, a character boundary or not (STD3.6: sent as written).
        buf.push(b'\n');
        s(&buf);
        buf.clear();
    })?;
    // A trap's reason (diagnostics.md D6.1): the same streamed bytes, written to stderr before the
    // trap the guest raises next, after any stdout the program printed.
    // Under `vl test` the reason is kept for the failing test's report instead.
    let c = chars.clone();
    let s = sink.clone();
    linker.func_wrap("imports", "__trap_flush__", move |mut cx: Caller<'_, ()>| {
        io_quiet(|| io_drain_caller(&mut cx, &s));
        let mut buf = c.lock().unwrap();
        if TRAP_KEEP.with(std::cell::Cell::get) {
            // `vl test`'s report is text.
            let line = String::from_utf8_lossy(&buf).into_owned();
            TRAP_REASON.with(|r| *r.borrow_mut() = line);
        } else {
            // The reason's own bytes, as written (STD3.6), after the program's stdout.
            use std::io::Write;
            let _ = std::io::stdout().flush();
            buf.push(b'\n');
            let _ = std::io::stderr().write_all(&buf);
        }
        buf.clear();
    })?;

    // The FILESYSTEM floor, registered only for the imports this module declares — so a
    // program that touches no file pays nothing and instantiates exactly as before.
    let fs_errno: Arc<Mutex<i32>> = Arc::new(Mutex::new(0));
    io_start_reset();
    register_fs_imports(&mut linker, module, &fs_errno, Arc::new(sink.clone()))?;

    // The USER externs, from the module's own import section. An unprovided one fails HERE,
    // before instantiation, so the message names the function instead of arriving as
    // wasmtime's `unknown import`.
    register_extern_imports(&mut linker, &mut store, module, ext_bools)?;

    // Instantiation runs the start function — the VL program's top level.
    //
    // THE FS IMPORTS ARE LIVE AT THAT MOMENT, and that is the whole reason this host can
    // implement them while the V8 harness cannot: a `Caller` carries store access, so a
    // handler firing from the start function can read and allocate GC objects without
    // ever naming the instance — which does not exist yet. A JS host has no such
    // handle (measured: `instance` is `undefined` for every import call made
    // from a VL top level), and V8 gives JS no way to build a WasmGC object regardless.
    let ran = linker.instantiate(&mut store, module);
    // The start function returned or trapped: the window's bytes go out before any report, and
    // before a trap's a failure to send them is dropped.
    match &ran {
        Ok(inst) => {
            if let Some(w) = io_win_of_instance(&mut store, inst) {
                io_drain(&mut store, &w, &sink);
            }
        }
        Err(_) => io_quiet(|| {
            if let Some(w) = START_WIN.with(|w| w.borrow_mut().take()) {
                io_drain(&mut store, &w, &sink);
            }
        }),
    }
    let instance = from_user(ran)?;
    Ok((store, instance))
}
