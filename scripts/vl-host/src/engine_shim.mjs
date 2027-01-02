// `vl run --engine=node|bun|deno`: runs a VL module on a JavaScript engine with the same host
// imports `vl run` gives it on wasmtime (docs/architecture/host-floor.md). Plain JS on
// `node:*`, so one copy serves all three engines. The host writes `config.json`, `program.wasm`
// and the JS loader (`loader.js`, runtime/) into one directory and passes it as the only
// argument; a trap is written to `trap.txt` there for the host to map and report. The loader owns
// print, the externs, the `u8[]` crossing and running the program body; this file is the floor.
import { ioWriteImport, load, VlLoadError } from "./loader.js";
import * as fs from "node:fs";
import * as path from "node:path";
import * as child from "node:child_process";
import * as os from "node:os";
import * as tty from "node:tty";

const dir = process.argv[process.argv.length - 1];
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));
const engineName = cfg.engine;
const enc = new TextEncoder();
const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// Output is buffered and written synchronously, so `__proc_exit__` and a trap lose no line.
// A chunk is a printed line or a `std:io` write's bytes, which need not end a line.
let outBuf = [];
let outLen = 0;
// `quiet`: the send before a trap's report, whose failure is dropped so the trap is still reported.
function flushOut(quiet = false) {
  if (outLen === 0) return;
  const all = Buffer.concat(outBuf.map((s) => (typeof s === "string" ? Buffer.from(s, "utf8") : s)));
  outBuf = [];
  outLen = 0;
  let off = 0;
  try {
    while (off < all.length) off += fs.writeSync(1, all, off);
  } catch (e) {
    if (quiet) return;
    // STD3.6: a stdout whose reader has gone ends the program quietly with 141 (128 + SIGPIPE);
    // any other stdout failure ends it with the reason and 1, as the native host does.
    if (e && (e.code === "EPIPE" || e.name === "BrokenPipe")) process.exit(141);
    process.stderr.write("vl: cannot write the program's standard output: " + (e && e.message) + "\n");
    process.exit(1);
  }
}
// Stdin read so far and not yet handed out, and whether its end was reached.
let stdinBuf = Buffer.alloc(0);
let stdinEnd = false;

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
  ESRCH: 71,
  EXDEV: 75,
};
const ALIAS = { ERR_INVALID_ARG_VALUE: "EINVAL", ETXTBSY: "EBUSY", EOPNOTSUPP: "ENOTSUP" };
// Bytes for a call that takes only text (a child's arguments, `mkdirSync` on Deno): EILSEQ when
// they are not UTF-8, never a name with other characters in their place.
function text(bytes) {
  try {
    return strict.decode(bytes);
  } catch {
    throw Object.assign(new Error("not UTF-8"), { code: "EILSEQ" });
  }
}

// A path row's argument. Deno decodes a Buffer path itself, dropping a byte order mark and altering
// bytes that are not UTF-8, so it gets text or EILSEQ; the other engines open those bytes as given.
function pathOf(list) {
  const b = bytesOf(list);
  try {
    return text(b);
  } catch (e) {
    if (globalThis.Deno) throw e;
    return b;
  }
}

// A permission Deno withholds is refused by name, never answered as an errno.
const NEEDS = {
  __fs_read__: "--allow-read",
  __fs_read_range__: "--allow-read",
  __fs_read_into__: "--allow-read",
  __fs_list__: "--allow-read",
  __fs_stat__: "--allow-read",
  __fs_size__: "--allow-read",
  __fs_meta__: "--allow-read",
  __fs_write__: "--allow-write",
  __fs_write_at__: "--allow-write",
  __fs_write_from__: "--allow-write",
  __env_get__: "--allow-env",
  __proc_spawn__: "--allow-run and --allow-env",
  __proc_begin__: "--allow-run and --allow-env",
  __proc_apart__: "--allow-run and --allow-env",
  __proc_signal__: "--allow-run and --allow-env",
  __fs_mkdirs__: "--allow-write",
  __fs_rmtree__: "--allow-write and --allow-sys=homedir",
  __fs_unlink__: "--allow-read and --allow-write",
  __fs_rename__: "--allow-read and --allow-write",
  __proc_cwd__: "--allow-read",
  __fs_real__: "--allow-read",
  __fs_temp_dir__: "--allow-read, --allow-write and --allow-env",
};
function errnoOf(row, e) {
  // The module trapped while it built the answer: a trap, not the row's failure.
  if (e instanceof WebAssembly.RuntimeError) throw e;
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
  const code = e && typeof e.code === "string" ? (ALIAS[e.code] ?? e.code) : "";
  return WASI[code] ?? WASI.EIO;
}

// The directory `__fs_rmtree__` may remove for `p`, or the errno it answers instead: ENOTDIR for a
// file or link; EINVAL for a filesystem root, the home directory or a strict ancestor of the cwd,
// each compared once `.`, `..` and links are resolved. Removes nothing; tests/node/engine_shim_rmtree.ts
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

// The loader's handle, live from instantiation: the floor reads and builds `u8[]`s and reads
// `memory` through it.
let vlh = null;
const memory = () => vlh.memory.memory;
function bytesOf(list) {
  const b = vlh.u8Out(list);
  return Buffer.from(b.buffer, b.byteOffset, b.length);
}
const listOf = (bytes) => vlh.u8In(bytes);
const EMPTY = new Uint8Array(0);
let errno = 0;
let procIo = [EMPTY, EMPTY];
// The config holds bytes that may not be UTF-8 as one character each.
const progArgs = cfg.args.map((a) => Buffer.from(a, "latin1"));
const rawEnv = new Map(cfg.rawEnv);

function readAt(fd, buf, want, offset) {
  // Any larger offset is past the end of every file, and Node refuses it.
  const off = Math.min(Number(offset), Number.MAX_SAFE_INTEGER - want);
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
const occupied = (p) => {
  try {
    return !fs.lstatSync(p).isDirectory();
  } catch {
    return false;
  }
};
const sigNum = (s) => os.constants.signals[s] ?? 0;

// What a row that starts a program is given, as `child_process` takes it: the program, its arguments, and the
// directory and the edited copy of this process's environment that it gets. Throws what `errnoOf` reads.
function toStart(dirList, block, edits) {
  const [prog, ...args] = text(bytesOf(block)).split("\0");
  const bad = (code) => Object.assign(new Error(code), { code });
  if (prog === "") throw bad("EINVAL");
  // No prototype, so a variable named `__proto__` is one like any other.
  const env = Object.assign(Object.create(null), process.env);
  const eb = bytesOf(edits);
  for (const ent of eb.length > 0 ? text(eb).split("\0") : []) {
    const k = ent.indexOf("=");
    if (k < 0) delete env[ent];
    else env[ent.slice(0, k)] = ent.slice(k + 1);
  }
  const dir = bytesOf(dirList);
  const cwd = dir.length > 0 ? text(dir) : undefined;
  // Deno spawns into a `cwd` that is a file and reports a clean exit, so the directory is
  // checked first; the native host learns the same from its `chdir`.
  if (cwd !== undefined && !fs.statSync(cwd).isDirectory()) throw bad("ENOTDIR");
  return { prog, args, cwd, env };
}

// Starts a program that runs beside this one. An engine says only later why there is none, so that is asked for again
// with a call that waits.
function startBeside({ prog, args, cwd, env }, stdio, detached) {
  flushOut();
  const p = child.spawn(prog, args, { cwd, env, stdio, detached });
  p.on("error", () => {});
  if (p.pid !== undefined) return p;
  const r = child.spawnSync(prog, args, { cwd, env, stdio: "ignore", timeout: 1 });
  throw r.error ?? new Error("the program did not start");
}

// Whether the system tells of processes in `/proc`, which Deno reads only for a program that may do anything; else `ps` does.
const hasProc = process.platform === "linux" && !globalThis.Deno;
const ps = (...args) => (onWindows ? "" : child.spawnSync("ps", args, { encoding: "utf8" }).stdout ?? "");

// The exit code of a child, `128 + signal` as a shell answers for one that a signal ended.
const codeOf = (code, signal) => code ?? (signal ? 128 + sigNum(signal) : 128);
// Whether process `pid` has ended, and its starter hasn't asked the system for it yet.
function isLeftOver(pid) {
  if (!hasProc) return ps("-o", "stat=", "-p", String(pid)).trim().startsWith("Z");
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "latin1");
    return stat[stat.lastIndexOf(")") + 2] === "Z";
  } catch {
    return false;
  }
}

// The programs that run beside this one, by their number, and what each has given so far.
const beside = new Map();
let madeBeside = 0;
let procCode = 0;

// Process `pid` and all below it, by what the system says of each one's parent.
function withAllBelow(pid) {
  const parents = [];
  try {
    if (hasProc) {
      for (const name of fs.readdirSync("/proc")) {
        if (!/^\d+$/.test(name)) continue;
        try {
          const stat = fs.readFileSync(`/proc/${name}/stat`, "latin1");
          parents.push([Number(name), Number(stat.slice(stat.lastIndexOf(")") + 4).split(" ")[0])]);
        } catch {
          // It has ended meanwhile.
        }
      }
    } else {
      for (const l of ps("-A", "-o", "pid=,ppid=").split("\n")) parents.push(l.trim().split(/\s+/).map(Number));
    }
  } catch {
    // Then only the program itself is known.
  }
  const all = [pid];
  for (const at of all) for (const [own, parent] of parents) if (parent === at) all.push(own);
  return all;
}
// A signal by the name of Linux's number.
const SIGNALS = { 1: "SIGHUP", 2: "SIGINT", 9: "SIGKILL", 10: "SIGUSR1", 12: "SIGUSR2", 15: "SIGTERM" };
function sendTo(pid, signal) {
  try {
    process.kill(pid, SIGNALS[signal] ?? signal);
  } catch {
    // It has ended, or isn't this user's.
  }
}
// The signals that the program hears once it has asked. Node calls for one between two other calls only. `vl` counts those that
// it gets, and ends this process at a second one. What goes to a whole group of programs comes here too, and once more
// from `vl`, however late, which leaves the file `passed` first. So that one is dropped, and any other ends the program.
let hears = false;
let came = 0;
let first = "";
let copies = 0;
let until = 0;
function onStop(name) {
  if (first !== "") {
    if (name === first && performance.now() < until) return;
    copies += 1;
    const isCopy = name === first && copies === 1 && fs.existsSync(path.join(dir, "passed"));
    // Deno lets a program signal itself only if it may run others, so this is the code that a shell gives for the signal.
    if (!isCopy) process.exit(name === "SIGINT" ? 130 : 143);
    return;
  }
  first = name;
  until = performance.now() + 50;
  came = name === "SIGINT" ? 2 : 15;
  // Has the program called, which goes on only if something else keeps it.
  vlh.waitFor(() => {})();
}
// Whether the system still keeps the process id of `p`, a program of `beside`, for it. Once the engine has asked for its end, another
// process can have that id, while something else may still hold the program's output.
const isOurs = (p) => p.child.exitCode === null && p.child.signalCode === null;
// They end with this program. Code of its own can't see to that when a signal or a full memory ends the engine, or while
// the program runs on, so each has a shell that waits until this process is gone.
function tie(p) {
  if (onWindows) return;
  const guard = child.spawn("/bin/sh", ["-c", 'read -r _; kill -9 "$1"', "sh", String(p.pid)], {
    stdio: ["pipe", "ignore", "ignore"],
    detached: true,
  });
  guard.on("error", () => {});
  if (guard.pid === undefined) {
    p.kill("SIGKILL");
    throw new Error("nothing can end the program with this one");
  }
  guard.stdin?.on("error", () => {});
  guard.unref();
  guard.stdin?.unref?.();
  p.on("exit", () => guard.kill("SIGKILL"));
}
process.on("exit", (code) => {
  // The copy can still come, and end the process in place of this.
  try {
    if (first !== "") fs.writeFileSync(path.join(dir, "ended"), String(code));
  } catch {
    // Then that changes the exit code, and nothing else.
  }
  for (const p of beside.values()) if (isOurs(p)) sendTo(p.child.pid, 9);
});

const onWindows = process.platform === "win32";
const nativeReal = (p) => fs.realpathSync.native(p, { encoding: "buffer" });
// Deno shortens `link/..` and drops a last `/` as text, before it follows the link, so there the
// path is resolved up to each `.`, `..` and empty part, what stands before it being a directory.
function real(p) {
  if (!globalThis.Deno || onWindows) return nativeReal(p);
  let at = p.startsWith("/") ? "/" : ".";
  for (const part of p.split("/")) {
    if (part !== "" && part !== "." && part !== "..") {
      at = path.join(at, part);
      continue;
    }
    at = nativeReal(at).toString();
    if (!fs.statSync(at).isDirectory()) {
      throw Object.assign(new Error("not a directory"), { code: "ENOTDIR" });
    }
    if (part === "..") at = path.dirname(at);
  }
  return nativeReal(at);
}
// The path `find` answers, bytes or text, as a row's list; on Windows `/`-separated.
function foundPath(row, find) {
  try {
    const p = Buffer.from(find());
    errno = 0;
    return listOf(onWindows ? Buffer.from(p.toString().replaceAll("\\", "/")) : p);
  } catch (e) {
    errno = errnoOf(row, e);
    return listOf(EMPTY);
  }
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
    const raw = rawEnv.get(name.toString("latin1"));
    let v;
    try {
      // A name the environment does not hold, `toString` among them, is not one of its variables.
      const n = text(name);
      if (Object.hasOwn(process.env, n)) v = enc.encode(process.env[n]);
    } catch (e) {
      if (e.code !== "EILSEQ") {
        // Deno throws for a value that is not UTF-8, which the raw bytes answer.
        errno = errnoOf("__env_get__", e);
        if (raw === undefined) return listOf(EMPTY);
      }
    }
    if (raw !== undefined) v = Buffer.from(raw, "latin1");
    errno = v === undefined ? WASI.ENOENT : 0;
    return listOf(v ?? EMPTY);
  },
  __fs_read__: (p) => {
    try {
      const f = pathOf(p);
      // More bytes than a `u8[]` can hold.
      errno = fs.statSync(f).size > 0x7fffffff ? WASI.EFBIG : 0;
      return listOf(errno === 0 ? fs.readFileSync(f) : EMPTY);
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
      fd = fs.openSync(pathOf(p), "r");
      const buf = Buffer.alloc(len);
      const got = readAt(fd, buf, len, off);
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
      fd = fs.openSync(pathOf(p), "r");
      if (cap === 0) {
        errno = 0;
        return 0;
      }
      if (addr + cap > memory().buffer.byteLength) {
        errno = WASI.EFAULT;
        return -WASI.EFAULT;
      }
      const dst = new Uint8Array(memory().buffer, addr, cap);
      const got = readAt(fd, dst, cap, off);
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
      const names = fs.readdirSync(pathOf(p), { encoding: "buffer" })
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
      const d = fs.statSync(pathOf(p)).isDirectory();
      errno = 0;
      return d ? 1 : 0;
    } catch (e) {
      errno = errnoOf("__fs_stat__", e);
      return -errno;
    }
  },
  __fs_size__: (p) => {
    try {
      const st = fs.statSync(pathOf(p), { bigint: true });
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
  __fs_meta__: (p) => {
    try {
      const st = fs.statSync(pathOf(p), { bigint: true });
      const b = new Uint8Array(40);
      const v = new DataView(b.buffer);
      v.setInt32(0, st.isDirectory() ? 1 : 0, true);
      v.setInt32(4, Number(st.mode & 0o7777n), true);
      v.setBigInt64(8, st.size, true);
      v.setBigInt64(16, st.mtimeNs, true);
      v.setBigInt64(24, st.ctimeNs, true);
      v.setBigInt64(32, BigInt.asIntN(64, st.ino), true);
      errno = 0;
      return listOf(b);
    } catch (e) {
      errno = errnoOf("__fs_meta__", e);
      return listOf(EMPTY);
    }
  },
  __fs_write__: (p, d) => {
    try {
      fs.writeFileSync(pathOf(p), bytesOf(d));
      errno = 0;
      return 0;
    } catch (e) {
      errno = errnoOf("__fs_write__", e);
      return -errno;
    }
  },
  __fs_write_at__: (p, off, d, mode) => {
    try {
      errno = writeMode(pathOf(p), off, bytesOf(d), mode);
    } catch (e) {
      errno = errnoOf("__fs_write_at__", e);
    }
    return -errno;
  },
  __fs_write_from__: (p, off, addr, len, mode) => {
    try {
      if (addr < 0 || len < 0) errno = WASI.EINVAL;
      else if (len === 0) errno = writeMode(pathOf(p), off, EMPTY, mode);
      else if (addr + len > memory().buffer.byteLength) errno = WASI.EFAULT;
      else {
        const src = new Uint8Array(memory().buffer, addr, len).slice();
        errno = writeMode(pathOf(p), off, src, mode);
      }
    } catch (e) {
      errno = errnoOf("__fs_write_from__", e);
    }
    return -errno;
  },
  // Child CPU is not measured here.
  __proc_spawn__: (d, b, e, i) => {
    procIo = [EMPTY, EMPTY];
    let r;
    try {
      const { prog, args, cwd, env } = toStart(d, b, e);
      flushOut();
      const input = bytesOf(i);
      r = child.spawnSync(prog, args, { stdio: ["pipe", "pipe", "pipe"], cwd, input, env, maxBuffer: 1 << 30 });
      // A child that stops reading its input early still ran: EPIPE beside its status is no failure.
      // Deno answers an empty object for one, its status and output lost: EIO.
      if (r.status === undefined || (r.error && !(r.error.code === "EPIPE" && (r.status !== null || r.signal)))) {
        throw r.error;
      }
    } catch (err) {
      errno = errnoOf("__proc_spawn__", err);
      return -errno;
    }
    errno = 0;
    procIo = [r.stdout ?? EMPTY, r.stderr ?? EMPTY];
    return codeOf(r.status, r.signal);
  },
  __proc_begin__: (d, b, e, i) => {
    let p;
    try {
      p = startBeside(toStart(d, b, e), ["pipe", "pipe", "pipe"], false);
      tie(p);
    } catch (err) {
      errno = errnoOf("__proc_begin__", err);
      return -errno;
    }
    errno = 0;
    const id = madeBeside++;
    const held = { child: p, out: [[], []], code: 0, isOver: false };
    beside.set(id, held);
    const arrived = vlh.waitFor(() => isOurs(held) && sendTo(p.pid, 9));
    for (const [k, from] of [p.stdout, p.stderr].entries()) from.on("data", (c) => held.out?.[k].push(c));
    // A child that exits without reading closes the pipe; that is its answer.
    p.stdin.on("error", () => {});
    p.stdin.end(bytesOf(i));
    // Once it has ended and its output has, too.
    p.on("close", (code, signal) => {
      held.isOver = true;
      held.code = codeOf(code, signal);
      arrived();
    });
    return id;
  },
  __proc_step__: (id) => {
    const p = beside.get(id);
    if (!p) return -WASI.EBADF;
    if (!p.isOver) return 0;
    beside.delete(id);
    procIo = (p.out ?? [[], []]).map((c) => Buffer.concat(c));
    procCode = p.code;
    return 1;
  },
  __proc_code__: () => procCode,
  __proc_end__: (id, signal) => {
    const p = beside.get(id);
    if (!p || p.isOver) return 0;
    // Its output is still read, so that it can write while it ends, and its own end is the end of it all.
    const drop = () => [p.child.stdout, p.child.stderr].forEach((s) => s.destroy());
    if (p.out) {
      p.out = null;
      p.child.stdin.destroy();
      isOurs(p) ? p.child.on("exit", drop) : drop();
    }
    if (isOurs(p)) for (const pid of withAllBelow(p.child.pid)) sendTo(pid, signal);
    return 0;
  },
  __proc_apart__: (d, b, e, o) => {
    let to;
    try {
      const start = toStart(d, b, e);
      const output = bytesOf(o);
      if (output.length > 0) to = fs.openSync(pathOf(o), "a");
      const p = startBeside(start, ["ignore", to ?? "ignore", to ?? "ignore"], true);
      p.unref();
      errno = 0;
      return p.pid;
    } catch (err) {
      errno = errnoOf("__proc_apart__", err);
      return -errno;
    } finally {
      if (to !== undefined) fs.closeSync(to);
    }
  },
  __proc_signal__: (pid, signal) => {
    try {
      const isOver = isLeftOver(pid);
      if (!isOver) process.kill(pid, SIGNALS[signal] ?? signal);
      errno = isOver ? WASI.ESRCH : 0;
    } catch (err) {
      errno = errnoOf("__proc_signal__", err);
    }
    return -errno;
  },
  __proc_heard__: () => {
    // In a batch nothing passes one on.
    if (!hears && cfg.hears) {
      hears = true;
      for (const n of [2, 15]) process.on(SIGNALS[n], onStop);
    }
    const n = came;
    came = 0;
    return n;
  },
  __proc_cpu__: () => -1n,
  __fs_mkdirs__: (p) => {
    let dir;
    try {
      // A string path: Deno's mkdirSync and rmSync take no Buffer. A last `/` or `/.` is dropped, as
      // the native host drops it, so what is in the way is found by name.
      dir = text(bytesOf(p)).replace(/(\/\.?)+$/, "") || "/";
      fs.mkdirSync(dir, { recursive: true });
      errno = 0;
    } catch (e) {
      errno = errnoOf("__fs_mkdirs__", e);
      // Anything else at the path, a link that leads nowhere among them, is EEXIST.
      if (dir !== undefined && occupied(dir)) errno = WASI.EEXIST;
    }
    return -errno;
  },
  // The root is read with lstat, so a file or a link there is ENOTDIR and nothing is removed;
  // rmSync removes the links inside as links.
  __fs_rmtree__: (p) => {
    try {
      const root = rmtreeRoot(text(bytesOf(p)));
      errno = typeof root === "number" ? root : 0;
      if (errno === 0) fs.rmSync(root, { recursive: true });
    } catch (e) {
      errno = errnoOf("__fs_rmtree__", e);
    }
    return -errno;
  },
  // The kind is read with lstat first: Deno's unlinkSync removes an empty directory, and a
  // directory answers EISDIR on every engine, as on the native host.
  __fs_unlink__: (p) => {
    try {
      const f = pathOf(p);
      if (fs.lstatSync(f).isDirectory()) errno = WASI.EISDIR;
      else {
        fs.unlinkSync(f);
        errno = 0;
      }
    } catch (e) {
      errno = errnoOf("__fs_unlink__", e);
    }
    return -errno;
  },
  __fs_rename__: (from, to) => {
    try {
      fs.renameSync(pathOf(from), pathOf(to));
      errno = 0;
    } catch (e) {
      errno = errnoOf("__fs_rename__", e);
    }
    return -errno;
  },
  __proc_id__: () => process.pid,
  __proc_cwd__: () => foundPath("__proc_cwd__", () => real(".")),
  __fs_real__: (p) => foundPath("__fs_real__", () => real(pathOf(p))),
  // `os.tmpdir` reads `$TMP` and `$TEMP` too, which the native host reads only on Windows.
  __fs_temp_dir__: (p) =>
    foundPath("__fs_temp_dir__", () => {
      const dir = onWindows ? os.tmpdir() : process.env.TMPDIR || "/tmp";
      // As text, so nothing is made that the program could not name.
      const at = text(Buffer.from(real(dir)));
      const sep = Buffer.from(at.endsWith(path.sep) ? "" : path.sep);
      const prefix = Buffer.concat([Buffer.from(at), sep, bytesOf(p)]);
      return fs.mkdtempSync(globalThis.Deno ? text(prefix) : prefix, {
        encoding: "buffer",
      });
    }),
  __proc_out__: () => listOf(procIo[0]),
  __proc_err__: () => listOf(procIo[1]),
  __proc_exit__: (code) => {
    flushOut();
    process.exit(code);
  },
  // `std:io`'s write, as the native host makes it: the bytes at `[addr, addr + len)` of the
  // module's memory, on fd 1 after print's buffer so the two keep order, or on fd 2; any other fd
  // writes nothing and answers -EBADF.
  __io_write__: ioWriteImport((fd, all) => {
    if (fd === 1) {
      // Out now: the window already batched it, and a host action may follow.
      outBuf.push(all);
      outLen += all.length;
      flushOut(vlh.quiet);
      return;
    }
    flushOut();
    try {
      let off = 0;
      while (off < all.length) off += fs.writeSync(2, all, off);
    } catch {
      // STD3.6: a write to stderr that cannot be made is dropped.
    }
  }, memory),
  // `std:io`'s read, as the native host makes it: up to `cap` bytes of fd 0 into
  // `[addr, addr + cap)`, the count, 0 at the end of input; any other fd is 0 (EBADF).
  __io_read__: (fd, addr, cap) => {
    if (fd !== 0) {
      errno = WASI.EBADF;
      return 0;
    }
    errno = 0;
    for (;;) {
      if (stdinBuf.length > 0 || stdinEnd) {
        const n = Math.min(stdinBuf.length, cap);
        vlh.memory.u8().set(stdinBuf.subarray(0, n), addr);
        stdinBuf = stdinBuf.subarray(n);
        return n;
      }
      const chunk = Buffer.alloc(1 << 16);
      let k = 0;
      try {
        k = fs.readSync(0, chunk, 0, chunk.length, null);
      } catch (e) {
        // A non-blocking stdin answers EAGAIN until input arrives; end of input answers EOF.
        if (e && e.code === "EAGAIN") {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
          continue;
        }
        // STD3.6b: any other failure ends the program with the reason and 1, after the output
        // written so far, as a failed stdout write does.
        if (!e || e.code !== "EOF") {
          flushOut();
          process.stderr.write("vl: cannot read the program's standard input: " + (e && e.message) + "\n");
          process.exit(1);
        }
      }
      if (k === 0) stdinEnd = true;
      else stdinBuf = Buffer.concat([stdinBuf, chunk.subarray(0, k)]);
    }
  },
  // 1 when standard stream `fd` is a terminal.
  __io_terminal__: (fd) => (fd >= 0 && fd <= 2 && tty.isatty(fd) ? 1 : 0),
  // No helpers: every call of `std:thread` runs on this thread.
  __thread_jobs__: () => 0,
};
// `std:wasm`'s rows, which this shim does not serve: the loader refuses a module that imports one
// at load, naming `std:wasm` (STD2.7). Nothing here reads it: only the engine test does, counting
// it with `floor` against FS_FLOOR.
const withheld = [
  "__wasm_compile__",
  "__wasm_instantiate__",
  "__wasm_call__",
  "__wasm_push__",
  "__wasm_read__",
  "__wasm_global__",
  "__wasm_recorded__",
  "__wasm_stdout__",
  "__wasm_drop__",
  "__wasm_error__",
];

function engineVersion() {
  if (globalThis.Deno?.version?.deno) {
    return `deno ${globalThis.Deno.version.deno}`;
  }
  if (process.versions.bun) return `bun ${process.versions.bun}`;
  return `node ${process.version}`;
}
function reportTrap(e) {
  flushOut(true);
  const msg = String(e && e.message !== undefined ? e.message : e);
  const frames = [];
  for (const l of String(e && e.stack ? e.stack : "").split("\n")) {
    const m = /wasm-function\[(\d+)\]:0x([0-9a-f]+)/i.exec(l);
    // The loader ran the program body from a rewritten copy; `codeOffsetDelta` maps back.
    if (m) frames.push({ func: Number(m[1]), offset: parseInt(m[2], 16) - (e.codeOffsetDelta ?? 0) });
  }
  // One line each: the engine's message (on one line to keep the file framed; the seed reads it
  // the same way either way), then `<module offset>` per wasm frame. The seed names the kind.
  const body = [
    msg.replace(/\s+/g, " "),
    ...frames.map((f) => String(f.offset)),
  ];
  fs.writeFileSync(path.join(dir, "trap.txt"), body.join("\n") + "\n");
  process.exit(134);
}

const ext = {};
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
// What the program wrote goes out once the event loop has control again: it may have calls that come later.
let isFlushSet = false;
try {
  const vl = await load(fs.readFileSync(path.join(dir, "program.wasm")), {
    // `print`'s lines as bytes, as written, into the buffer `flushOut` sends. `std:io`'s writes
    // come through this shim's own `__io_write__`, so nothing else reaches here.
    write: (_fd, b) => {
      outBuf.push(Buffer.from(b));
      outLen += b.length;
      if (outLen > 1 << 16) flushOut(vlh.quiet);
      if (!isFlushSet) {
        isFlushSet = true;
        queueMicrotask(() => {
          isFlushSet = false;
          flushOut();
        });
      }
    },
    // A trap's reason goes to stderr after the stdout printed before it, as the native host's does.
    trap: (reason) => {
      flushOut(true);
      process.stderr.write(reason + "\n");
    },
    externs: ext,
    imports: (h) => {
      vlh = h;
      return floor;
    },
  });
  await vl.ended;
  // A signal that came during the last call is told of only now.
  for (let had = first; hears; had = first) {
    await new Promise((f) => setImmediate(() => setImmediate(f)));
    if (had === first) break;
    await vl.ended;
  }
} catch (e) {
  if (e instanceof WebAssembly.RuntimeError || e instanceof RangeError) reportTrap(e);
  flushOut();
  if (e instanceof WebAssembly.CompileError) {
    process.stderr.write(
      `vl run --engine=${engineName}: ${engineVersion()} cannot load this module (it needs WasmGC; ` +
        `tested on Node 22, Bun 1.4, Deno 2.9): ${e.message}\n`,
    );
    process.exit(2);
  }
  if (e instanceof VlLoadError || e instanceof WebAssembly.LinkError) {
    process.stderr.write(`vl run --engine=${engineName}: ${e.message}\n`);
    process.exit(70);
  }
  throw e;
}
flushOut();
