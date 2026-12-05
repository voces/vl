// `vl run --engine=node|bun|deno`: runs a VL module on a JavaScript engine with the same host
// imports `vl run` gives it on wasmtime (docs/internals/js-engine-executor-design.md). Plain JS on
// `node:*`, so one copy serves all three engines. The host writes `config.json`, `program.wasm`
// and, for a program that touches the host floor, `u8.wasm` into one directory and passes it as
// the only argument; a trap is written to `trap.txt` there for the host to map and report.
// `u8.wasm` is built by the host on every run from THIS program's type section, never cached: its
// `u8[]` is the program's only because WasmGC types are canonical across modules.
import * as fs from "node:fs";
import * as path from "node:path";
import * as child from "node:child_process";
import * as os from "node:os";

const dir = process.argv[process.argv.length - 1];
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));
const engineName = cfg.engine;
const dec = new TextDecoder();
const enc = new TextEncoder();

// Output is buffered and written synchronously, so `__proc_exit__` and a trap lose no line.
let outBuf = [];
let outLen = 0;
function flushOut() {
  if (outLen === 0) return;
  const all = Buffer.concat(outBuf.map((s) => Buffer.from(s, "utf8")));
  outBuf = [];
  outLen = 0;
  let off = 0;
  while (off < all.length) off += fs.writeSync(1, all, off);
}
function line(s) {
  outBuf.push(s + "\n");
  outLen += s.length + 1;
  if (outLen > 1 << 16) flushOut();
}

// WASI preview1 errnos, the host's numbering (`mod wasi`, scripts/vl-host/src/main.rs).
const WASI = {
  EACCES: 2,
  EAGAIN: 6,
  EBADF: 8,
  EBUSY: 10,
  EDQUOT: 19,
  EEXIST: 20,
  EFAULT: 21,
  EFBIG: 22,
  EILSEQ: 25,
  EINTR: 27,
  EINVAL: 28,
  EIO: 29,
  EISDIR: 31,
  ELOOP: 32,
  EMFILE: 33,
  EMLINK: 34,
  ENAMETOOLONG: 37,
  ENFILE: 41,
  ENOENT: 44,
  ENOMEM: 48,
  ENOSPC: 51,
  ENOSYS: 52,
  ENOTDIR: 54,
  ENOTEMPTY: 55,
  ENOTSUP: 58,
  EPERM: 63,
  EROFS: 69,
  ESPIPE: 70,
  EXDEV: 75,
};
const ALIAS = { ETXTBSY: "EBUSY", EOPNOTSUPP: "ENOTSUP" };

// A permission Deno withholds is refused by name, never answered as an errno.
const NEEDS = {
  __fs_read__: "--allow-read",
  __fs_read_range__: "--allow-read",
  __fs_read_into__: "--allow-read",
  __fs_list__: "--allow-read",
  __fs_stat__: "--allow-read",
  __fs_size__: "--allow-read",
  __fs_write__: "--allow-write",
  __fs_write_at__: "--allow-write",
  __fs_write_from__: "--allow-write",
  __env_get__: "--allow-env",
  __proc_run__: "--allow-run and --allow-env",
  __proc_run_in__: "--allow-run and --allow-env",
  __proc_spawn__: "--allow-run and --allow-env",
  __fs_mkdirs__: "--allow-write",
  __fs_rmtree__: "--allow-write and --allow-sys=homedir",
};
function errnoOf(row, e) {
  if (e && (e.name === "NotCapable" || e.name === "PermissionDenied")) {
    flushOut();
    const why = cfg.denoFlagsOverridden
      ? ", which $VL_DENO_FLAGS withholds"
      : "";
    process.stderr.write(
      `vl run --engine=deno: \`${row}\` needs ${
        NEEDS[row] ?? "a permission"
      }${why}\n`,
    );
    process.exit(1);
  }
  // A companion read of a list the engine will not take as its type is refused by name, never
  // answered as an I/O error.
  if (helper && e instanceof TypeError) refuseCompanion(e);
  const code = e && typeof e.code === "string" ? (ALIAS[e.code] ?? e.code) : "";
  return WASI[code] ?? WASI.EIO;
}

// The directory `__fs_rmtree__` may remove for `p`, or the errno it answers instead: ENOTDIR for a
// file or link; EINVAL for a filesystem root, the home directory or a strict ancestor of the cwd,
// each compared once `.`, `..` and links are resolved. Removes nothing; tests/vl_engine_test.ts
// runs it from this text.
function rmtreeRoot(p) {
  // A trailing `/` makes lstat follow a link at the root.
  let end = p.length;
  while (end > 1 && p[end - 1] === "/") end--;
  const root = p.slice(0, end);
  if (!fs.lstatSync(root).isDirectory()) return WASI.ENOTDIR;
  const isRoot = (q) => path.isAbsolute(q) && path.dirname(q) === q;
  if (isRoot(root)) return WASI.EINVAL;
  const real = fs.realpathSync(root);
  // A home or cwd that does not resolve (a removed cwd) matches nothing; a home the engine
  // withholds is refused by errnoOf.
  const resolved = (q) => {
    try {
      return fs.realpathSync(q());
    } catch {
      return null;
    }
  };
  const home = os.homedir();
  const cwd = resolved(() => process.cwd());
  if (
    isRoot(real) || (home !== "" && resolved(() => home) === real) ||
    (cwd !== null && cwd !== real && cwd.startsWith(real + path.sep))
  ) return WASI.EINVAL;
  return root;
}

let helper = null;
let memory = null;
function bytesOf(list) {
  const n = helper.len(list);
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = helper.get(list, i);
  return b;
}
function listOf(bytes) {
  const l = helper.new(bytes.length);
  for (let i = 0; i < bytes.length; i++) helper.set(l, i, bytes[i]);
  return l;
}
const EMPTY = new Uint8Array(0);
let errno = 0;
let procIo = [EMPTY, EMPTY];
let procCpu = -1;
const progArgs = cfg.args.map((a) => enc.encode(a));

function readAt(fd, buf, want, off) {
  let filled = 0;
  while (filled < want) {
    const k = fs.readSync(fd, buf, filled, want - filled, off + filled);
    if (k === 0) break;
    filled += k;
  }
  return filled;
}
function writeMode(p, off, data, mode) {
  if (off < 0n) return WASI.EINVAL;
  let fd;
  try {
    if (mode === 0) fd = fs.openSync(p, "w");
    else if (mode === 2) fd = fs.openSync(p, "a");
    else if (mode === 1) {
      try {
        fd = fs.openSync(p, "r+");
      } catch (e) {
        if (e.code === "ENOENT" && off === 0n) fd = fs.openSync(p, "w");
        else if (e.code === "ENOENT") return WASI.EINVAL;
        else throw e;
      }
      if (off > BigInt(fs.fstatSync(fd).size)) return WASI.EINVAL;
    } else return WASI.EINVAL;
    let w = 0;
    const pos = mode === 1 ? Number(off) : null;
    while (w < data.length) {
      w += fs.writeSync(
        fd,
        data,
        w,
        data.length - w,
        pos === null ? null : pos + w,
      );
    }
    return 0;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
const sigNum = (s) => os.constants.signals[s] ?? 0;

// The spawn both process rows share: the argv block, run in `cwd` when one is given.
function procRun(row, block, cwd, extra) {
  const parts = [];
  let start = 0;
  for (let i = 0; i <= block.length; i++) {
    if (i === block.length || block[i] === 0) {
      parts.push(block.subarray(start, i));
      start = i + 1;
    }
  }
  procIo = [EMPTY, EMPTY];
  procCpu = -1;
  if (parts.length === 0 || parts[0].length === 0) {
    errno = WASI.EINVAL;
    return -WASI.EINVAL;
  }
  // Deno spawns into a `cwd` that is a file and reports a clean exit, so the directory is
  // checked first; the native host learns the same from its `chdir`.
  if (cwd !== undefined) {
    try {
      if (!fs.statSync(cwd).isDirectory()) {
        errno = WASI.ENOTDIR;
        return -errno;
      }
    } catch (e) {
      errno = errnoOf(row, e);
      return -errno;
    }
  }
  flushOut();
  let r;
  try {
    r = child.spawnSync(
      dec.decode(parts[0]),
      parts.slice(1).map((a) => dec.decode(a)),
      {
        stdio: [extra ? "pipe" : "ignore", "pipe", "pipe"],
        cwd,
        ...(extra ? { input: extra.input, env: extra.env } : {}),
        maxBuffer: 1 << 30,
      },
    );
  } catch (e) {
    errno = errnoOf(row, e);
    return -errno;
  }
  if (r.error) {
    errno = errnoOf(row, r.error);
    return -errno;
  }
  errno = 0;
  procIo = [r.stdout ?? EMPTY, r.stderr ?? EMPTY];
  if (r.status !== null) return r.status;
  return r.signal ? 128 + sigNum(r.signal) : 128;
}

const floor = {
  __fs_errno__: () => errno,
  __args_count__: () => progArgs.length,
  __args_get__: (i) => {
    if (i < 0 || i >= progArgs.length) {
      errno = WASI.EINVAL;
      return listOf(EMPTY);
    }
    errno = 0;
    return listOf(progArgs[i]);
  },
  __env_get__: (n) => {
    const name = bytesOf(n);
    if (name.length === 0 || name.includes(0) || name.includes(0x3d)) {
      errno = WASI.EINVAL;
      return listOf(EMPTY);
    }
    let v;
    try {
      v = process.env[dec.decode(name)];
    } catch (e) {
      errno = errnoOf("__env_get__", e);
      return listOf(EMPTY);
    }
    if (v === undefined) {
      errno = WASI.ENOENT;
      return listOf(EMPTY);
    }
    errno = 0;
    return listOf(enc.encode(v));
  },
  __fs_read__: (p) => {
    try {
      const b = fs.readFileSync(bytesOf(p));
      errno = 0;
      return listOf(b);
    } catch (e) {
      errno = errnoOf("__fs_read__", e);
      return listOf(EMPTY);
    }
  },
  __fs_read_range__: (p, off, len) => {
    if (off < 0n || len < 0) {
      errno = WASI.EINVAL;
      return listOf(EMPTY);
    }
    let fd;
    try {
      fd = fs.openSync(bytesOf(p), "r");
      const buf = Buffer.alloc(len);
      const got = readAt(fd, buf, len, Number(off));
      errno = 0;
      return listOf(buf.subarray(0, got));
    } catch (e) {
      errno = errnoOf("__fs_read_range__", e);
      return listOf(EMPTY);
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  },
  __fs_read_into__: (p, off, addr, cap) => {
    if (off < 0n || addr < 0 || cap < 0) {
      errno = WASI.EINVAL;
      return -WASI.EINVAL;
    }
    let fd;
    try {
      fd = fs.openSync(bytesOf(p), "r");
      if (cap === 0) {
        errno = 0;
        return 0;
      }
      if (addr + cap > memory.buffer.byteLength) {
        errno = WASI.EFAULT;
        return -WASI.EFAULT;
      }
      const dst = new Uint8Array(memory.buffer, addr, cap);
      const got = readAt(fd, dst, cap, Number(off));
      errno = 0;
      return got;
    } catch (e) {
      errno = errnoOf("__fs_read_into__", e);
      return -errno;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  },
  __fs_list__: (p) => {
    try {
      const names = fs.readdirSync(bytesOf(p), { encoding: "buffer" })
        .filter((n) =>
          !(n.equals(Buffer.from(".")) || n.equals(Buffer.from("..")))
        );
      const parts = [];
      names.forEach((n, i) => {
        if (i > 0) parts.push(Buffer.from([0]));
        parts.push(n);
      });
      errno = 0;
      return listOf(Buffer.concat(parts));
    } catch (e) {
      errno = errnoOf("__fs_list__", e);
      return listOf(EMPTY);
    }
  },
  __fs_stat__: (p) => {
    try {
      const d = fs.statSync(bytesOf(p)).isDirectory();
      errno = 0;
      return d ? 1 : 0;
    } catch (e) {
      errno = errnoOf("__fs_stat__", e);
      return -errno;
    }
  },
  __fs_size__: (p) => {
    try {
      const st = fs.statSync(bytesOf(p), { bigint: true });
      if (st.isDirectory()) {
        errno = WASI.EISDIR;
        return -BigInt(WASI.EISDIR);
      }
      errno = 0;
      return st.size;
    } catch (e) {
      errno = errnoOf("__fs_size__", e);
      return -BigInt(errno);
    }
  },
  __fs_write__: (p, d) => {
    try {
      fs.writeFileSync(bytesOf(p), bytesOf(d));
      errno = 0;
      return 0;
    } catch (e) {
      errno = errnoOf("__fs_write__", e);
      return -errno;
    }
  },
  __fs_write_at__: (p, off, d, mode) => {
    try {
      errno = writeMode(bytesOf(p), off, bytesOf(d), mode);
    } catch (e) {
      errno = errnoOf("__fs_write_at__", e);
    }
    return -errno;
  },
  __fs_write_from__: (p, off, addr, len, mode) => {
    try {
      if (addr < 0 || len < 0) errno = WASI.EINVAL;
      else if (len === 0) errno = writeMode(bytesOf(p), off, EMPTY, mode);
      else if (addr + len > memory.buffer.byteLength) errno = WASI.EFAULT;
      else {
        const src = new Uint8Array(memory.buffer, addr, len).slice();
        errno = writeMode(bytesOf(p), off, src, mode);
      }
    } catch (e) {
      errno = errnoOf("__fs_write_from__", e);
    }
    return -errno;
  },
  __proc_run__: (b) => procRun("__proc_run__", bytesOf(b), undefined),
  __proc_run_in__: (d, b) =>
    procRun("__proc_run_in__", bytesOf(b), dec.decode(bytesOf(d))),
  // The environment edit is applied to a copy of this process's; child CPU is not measured here.
  __proc_spawn__: (d, b, e, i) => {
    const env = { ...process.env };
    const eb = bytesOf(e);
    if (eb.length > 0) {
      for (const ent of dec.decode(eb).split("\0")) {
        const k = ent.indexOf("=");
        if (k < 0) delete env[ent];
        else env[ent.slice(0, k)] = ent.slice(k + 1);
      }
    }
    const dir = bytesOf(d);
    return procRun(
      "__proc_spawn__",
      bytesOf(b),
      dir.length === 0 ? undefined : dec.decode(dir),
      { input: bytesOf(i), env },
    );
  },
  __proc_cpu__: () => BigInt(procCpu),
  __fs_mkdirs__: (p) => {
    try {
      // A string path: Deno's mkdirSync and rmSync take no Buffer, and a std path is UTF-8.
      fs.mkdirSync(dec.decode(bytesOf(p)), { recursive: true });
      errno = 0;
    } catch (e) {
      errno = errnoOf("__fs_mkdirs__", e);
    }
    return -errno;
  },
  // The root is read with lstat, so a file or a link there is ENOTDIR and nothing is removed;
  // rmSync removes the links inside as links.
  __fs_rmtree__: (p) => {
    try {
      const root = rmtreeRoot(dec.decode(bytesOf(p)));
      errno = typeof root === "number" ? root : 0;
      if (errno === 0) fs.rmSync(root, { recursive: true });
    } catch (e) {
      errno = errnoOf("__fs_rmtree__", e);
    }
    return -errno;
  },
  __proc_out__: () => listOf(procIo[0]),
  __proc_err__: () => listOf(procIo[1]),
  __proc_exit__: (code) => {
    flushOut();
    process.exit(code);
  },
};

// `compiler/renderF32.ts`'s `renderF32`, for this shim's standalone run: an f32 printed at its
// own width (D18496).
const f32b = new Float32Array(1), u32b = new Uint32Array(f32b.buffer), f64b = new Float64Array(1), u64b = new BigUint64Array(f64b.buffer);
// The exact value of a finite f64 as [num, den] BigInts.
const ratOf = (x) => {
  f64b[0] = x; const bits = u64b[0];
  const be = Number((bits >> 52n) & 2047n), frac = bits & ((1n << 52n) - 1n);
  const m = be === 0 ? frac : frac | (1n << 52n), e = (be === 0 ? 1 : be) - 1075;
  return e >= 0 ? [m << BigInt(e), 1n] : [m, 1n << BigInt(-e)];
};
const f32At = (bits) => { u32b[0] = bits; return f32b[0]; };
function renderF32(v) {
  if (!Number.isFinite(v) || v === 0) return v === 0 ? "0" : String(v);
  const a = Math.abs(v);
  f32b[0] = a; const bits = u32b[0];
  const lo = bits === 0 ? 0 : f32At(bits - 1), hi = bits === 0x7f7fffff ? a + (a - lo) : f32At(bits + 1);
  const [ln, ld] = ratOf((lo + a) / 2), [hn, hd] = ratOf((a + hi) / 2), even = (bits & 1) === 0;
  // Whether c × 10^e (c, e integers) rounds to `a` at f32.
  const [an, ad] = ratOf(a);
  const reads = (c, e) => {
    const [n, d] = e >= 0 ? [c * 10n ** BigInt(e), 1n] : [c, 10n ** BigInt(-e)];
    const cl = n * ld - ln * d, ch = n * hd - hn * d;
    return even ? cl >= 0n && ch <= 0n : cl > 0n && ch < 0n;
  };
  const dist = (c, e) => {
    const x = e >= 0 ? c * 10n ** BigInt(e) * ad - an : c * ad - an * 10n ** BigInt(-e);
    return x < 0n ? -x : x;
  };
  for (let p = 1; p <= 9; p++) {
    const [mant, ex] = a.toExponential(p - 1).split("e");
    const c = BigInt(mant.replace(".", "")), e = Number(ex) - (p - 1);
    let best = 0n;
    for (const t of [c - 1n, c, c + 1n]) {
      if (t <= 0n || !reads(t, e)) continue;
      if (best === 0n || dist(t, e) < dist(best, e) || (dist(t, e) === dist(best, e) && t % 2n === 0n)) best = t;
    }
    if (best !== 0n) return (v < 0 ? "-" : "") + String(Number(`${best}e${e}`));
  }
  return String(v);
}

let chars = [];
const prints = {
  __print_i32__: (v) => line(String(v)),
  __print_i64__: (v) => line(v.toString()),
  __print_f32__: (v) => line(renderF32(v)),
  __print_f64__: (v) => line(String(v)),
  __print_bool__: (v) => line(v ? "true" : "false"),
  __print_char__: (c) => chars.push(c),
  __print_str_flush__: () => {
    line(dec.decode(new Uint8Array(chars)));
    chars = [];
  },
};

function engineVersion() {
  if (globalThis.Deno?.version?.deno) {
    return `deno ${globalThis.Deno.version.deno}`;
  }
  if (process.versions.bun) return `bun ${process.versions.bun}`;
  return `node ${process.version}`;
}
function compile(bytes, what) {
  try {
    return new WebAssembly.Module(bytes);
  } catch (e) {
    process.stderr.write(
      `vl run --engine=${engineName}: ${engineVersion()} cannot load ${what} (it needs WasmGC; ` +
        `tested on Node 22, Bun 1.4, Deno 2.9): ${e.message}\n`,
    );
    process.exit(2);
  }
}

// The trap kinds the host can explain (`trap_explanation`), from each engine's wording.
const TRAP_KINDS = [
  [/unreachable/i, "unreachable"],
  [/divi(de|sion) by zero|remainder by zero/i, "div0"],
  [/divide result unrepresentable|integer overflow/i, "overflow"],
  [/float unrepresentable|out of bounds Truncation|truncat/i, "conversion"],
  [
    /array (element access|index)|out of bounds array|array.*out of bounds/i,
    "array",
  ],
  [/memory access out of bounds|out of bounds memory/i, "memory"],
  [/null|dereferenc/i, "null"],
  [/cast/i, "cast"],
  [/call stack|stack overflow/i, "stack"],
  [/too large|out of memory|allocation/i, "alloc"],
  [/table/i, "table"],
];
function reportTrap(e) {
  flushOut();
  const msg = String(e && e.message !== undefined ? e.message : e);
  const kind = (TRAP_KINDS.find(([re]) => re.test(msg)) ?? [null, "other"])[1];
  const frames = [];
  for (const l of String(e && e.stack ? e.stack : "").split("\n")) {
    const m = /wasm-function\[(\d+)\]:0x([0-9a-f]+)/i.exec(l);
    if (m) frames.push({ func: Number(m[1]), offset: parseInt(m[2], 16) });
  }
  // One line each: the kind, the engine's message, then `<module offset>` per wasm frame.
  const body = [
    kind,
    msg.replace(/\s+/g, " "),
    ...frames.map((f) => String(f.offset)),
  ];
  fs.writeFileSync(path.join(dir, "trap.txt"), body.join("\n") + "\n");
  process.exit(1);
}

const mod = compile(
  fs.readFileSync(path.join(dir, "program.wasm")),
  "this module",
);
if (cfg.helper) {
  const h = compile(
    fs.readFileSync(path.join(dir, "u8.wasm")),
    "the u8[] companion module",
  );
  helper = new WebAssembly.Instance(h, {}).exports;
}
const ext = {
  nowMillis: () => BigInt(Date.now()),
  // `std:time`'s monotonic clock: nanoseconds from an arbitrary start, never going back.
  monotonicNanos: () => BigInt(Math.round(performance.now() * 1e6)),
  // 64 bits from the platform's CSPRNG, for `std:random`.
  entropyU64: () => {
    const b = new BigUint64Array(1);
    crypto.getRandomValues(b);
    return BigInt.asIntN(64, b[0]);
  },
};
for (const g of cfg.externs) {
  let value;
  if (g.type === "i32") value = Number(BigInt.asIntN(32, BigInt(g.value)));
  else if (g.type === "i64") value = BigInt.asIntN(64, BigInt(g.value));
  else {
    const dv = new DataView(new ArrayBuffer(8));
    if (g.type === "f32") {
      dv.setUint32(0, Number(BigInt(g.value)));
      value = dv.getFloat32(0);
    } else {
      dv.setBigUint64(0, BigInt(g.value));
      value = dv.getFloat64(0);
    }
  }
  ext[g.name] = new WebAssembly.Global(
    { value: g.type, mutable: g.mutable },
    value,
  );
}
const imp = { imports: {}, extern: ext };
for (const i of WebAssembly.Module.imports(mod)) {
  if (i.module !== "imports") continue;
  const f = prints[i.name] ?? floor[i.name];
  if (f === undefined) {
    process.stderr.write(
      `vl run --engine=${engineName}: host import \`${i.name}\` is unknown\n`,
    );
    process.exit(70);
  }
  imp.imports[i.name] = f;
}
// The host moved the start function to the `__vl_start__` export, so `memory` is in hand
// before the program's top level runs.
// A `u8[]` the engine will not take from the companion as the program's is refused by name, never
// worked around: it would mean the engine does not canonicalise types across modules.
function refuseCompanion(e) {
  flushOut();
  process.stderr.write(
    `vl run --engine=${engineName}: ${engineVersion()} did not accept the u8[] companion's type ` +
      `as the program's own (${e.message}), so it cannot run a program that uses std:fs, ` +
      `std:args, std:env or std:process\n`,
  );
  process.exit(70);
}
let inst;
try {
  inst = new WebAssembly.Instance(mod, imp);
} catch (e) {
  if (e instanceof WebAssembly.LinkError) {
    process.stderr.write(`vl run --engine=${engineName}: ${e.message}\n`);
    process.exit(70);
  }
  if (helper && e instanceof TypeError) refuseCompanion(e);
  throw e;
}
memory = inst.exports.memory ?? null;
// The program's own constructor and setter build every `u8[]` handed in, so each is a value the
// module allocated, as its `-O3` build assumes (D18014); the companion only reads one.
if (helper && inst.exports.__vl_u8_new__) {
  helper = {
    ...helper,
    new: inst.exports.__vl_u8_new__,
    set: inst.exports.__vl_u8_set__,
  };
}
try {
  if (inst.exports.__vl_start__) inst.exports.__vl_start__();
} catch (e) {
  if (e instanceof WebAssembly.RuntimeError || e instanceof RangeError) {
    reportTrap(e);
  }
  if (helper && e instanceof TypeError) refuseCompanion(e);
  throw e;
}
flushOut();
