// The one JavaScript loader for a module `vl build` writes (docs/architecture/js-embed.md).
// It reads the module's `vl-abi` section and owns the glue: print, externs, the crossing of each
// export's values, the program body run after instantiation, and memory views that follow growth.
// JavaScript because it instantiates wasm, which VL cannot; plain ESM with JSDoc so every engine
// and the `vl` binary's node shim load it with no build step.

/**
 * The highest `vl-abi` generation this loader reads (from 1), and the highest crossing kind it knows.
 * In a module of generation 2 an extern takes or gives more than an `i32` to a `boolean`, a kind has a flag, or a
 * record or list is read in place.
 */
export const ABI_GENERATION = 2;
const KIND_MAX = 15;
const KIND_NAMES = ["void", "i32", "i64", "f32", "f64", "boolean", "string", "u8[]", "reference", "opaque scalar", "u8", "i8", "u16", "i16", "u32", "u64"];
const [VOID, I32, I64, F32, F64, BOOL, STR, U8S, REF, SCALAR, U32, U64] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15];
/** Flags on a kind: one of the values listed behind it, or null. */
const [CHOICE, OR_NULL] = [0x20, 0x40];
/** The least and the most of the small integer kinds and of `u32`, from kind 10. */
const SMALL = [[0, 255], [-128, 127], [0, 65535], [-32768, 32767], [0, 2 ** 32 - 1]];
const TOO_OLD = "the module was built by a newer vl than this loader reads; update `@voces/vl-runtime`";
const enc = new TextEncoder();
/** A program's bytes as text, a leading byte order mark kept: a `TextDecoder` drops it unless told. */
const utf8 = (fatal = false) => new TextDecoder("utf-8", { fatal, ignoreBOM: true });

/** A load or a crossing this loader refuses; `message` names the import, export or parameter. */
export class VlLoadError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "VlLoadError";
  }
}

/**
 * @typedef {{ name: string, params: number[], result: number, keys: number[], only: (unknown[] | null)[] }} AbiRow
 *   A kind in `params` and `result` has its flags. `only[i]` has the values of position `i`, where it takes only some.
 *   `keys[i]` is the domain key of kind-9 position `i` (the result last), or the type number of a
 *   kind-8 one where the module says which types may stand in for which (`goes`), else 0.
 * @typedef {{ list: boolean, type: number, names: string[], kinds: number[], keys: number[] }} AbiLive
 *   A type of records, or of lists, that JavaScript reads in place: its type number, and how each field, or an element,
 *   crosses, as in `AbiRow`.
 * @typedef {{ exports: AbiRow[], globals: AbiRow[], externs: AbiRow[], externGlobals: AbiRow[], lives: AbiLive[], goes: Set<number>[] | null }} Abi
 * @typedef {{
 *   print?: (line: string) => void,
 *   trap?: (reason: string) => void,
 *   stderr?: (line: string) => void,
 *   write?: (stream: number, bytes: Uint8Array) => void,
 *   stdin?: string | Uint8Array,
 *   externs?: Externs | ((vl: Handle) => Externs),
 *   imports?: Record<string, Function> | ((vl: Handle) => Record<string, Function>),
 *   memory?: WebAssembly.Memory,
 *   deferStart?: boolean,
 *   helpers?: number | { count?: number, always?: boolean } | null,
 *   makeWorker?: () => any,
 * }} LoadOptions
 * @typedef {Record<string, any>} Externs
 *   A function or a `WebAssembly.Global` for each name; `any`, so that the `VlExterns` of
 *   `vl build --dts`, an interface, fits.
 * @typedef {{ u8(): Uint8Array, readonly memory: WebAssembly.Memory }} MemoryView
 * @typedef {{
 *   readonly memory: MemoryView | null,
 *   readonly exports: Record<string, any>,
 *   u8In(bytes: Uint8Array): unknown,
 *   u8Out(list: unknown): Uint8Array,
 *   readonly quiet: boolean,
 *   waitFor(end: () => void): () => void,
 * }} Handle
 *   What an extern or a host import reaches the module through; it is live from instantiation,
 *   before the program body runs. `u8In` builds a `u8[]` through the module's own helpers and
 *   `u8Out` reads one, for a host import that takes or returns one. `quiet` is true while the
 *   loader sends held output before a trap's report: a host's `__io_write__` drops a failure then.
 * @typedef {{
 *   exports: Record<string, any>,
 *   instance: WebAssembly.Instance,
 *   memory: MemoryView | null,
 *   abi: Abi | null,
 *   readonly ended: Promise<void>,
 *   codeOffsetDelta: number,
 * }} Loaded
 *   `ended` is for the timers, sockets and requests of the moment: it resolves once none is left, at once where there is none, and rejects
 *   with the error that a function called for one ended in. Read it again after a call that makes one.
 */

// Random words drawn 512 at a time, since one draw costs about as much as a full pool. A word is
// cleared as it is handed out.
const entropy = new BigUint64Array(512);
let entropyLeft = 0;

/** The externs `vl run` provides (`EXTERN_FNS` in the native host), which a module may import. */
export const defaultExterns = {
  nowMillis: () => BigInt(Date.now()),
  monotonicNanos: () => BigInt(Math.round(performance.now() * 1e6)),
  entropyU64: () => {
    if (entropyLeft === 0) {
      crypto.getRandomValues(entropy);
      entropyLeft = entropy.length;
    }
    const word = entropy[--entropyLeft];
    entropy[entropyLeft] = 0n;
    return BigInt.asIntN(64, word);
  },
};

// ── wasm bytes: LEB128 and the top-level section walk ────────────────────────

/** @param {Uint8Array} b @param {{ p: number }} at */
function uleb(b, at) {
  let v = 0, shift = 0, byte;
  do {
    if (at.p >= b.length) throw new VlLoadError("the module is truncated");
    byte = b[at.p++];
    v += (byte & 0x7f) * 2 ** shift;
    shift += 7;
  } while (byte & 0x80);
  return v;
}

/** @param {number} v */
function ulebBytes(v) {
  const out = [];
  do {
    let byte = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) byte |= 0x80;
    out.push(byte);
  } while (v > 0);
  return out;
}

/** @param {Uint8Array} b @param {{ p: number }} at */
function nameAt(b, at) {
  const n = uleb(b, at);
  const s = utf8().decode(b.subarray(at.p, at.p + n));
  at.p += n;
  return s;
}

/**
 * The module's top-level sections, in order.
 * @param {Uint8Array} b
 * @returns {{ id: number, start: number, body: number, end: number }[]}
 */
function sections(b) {
  if (b.length < 8 || b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6d) {
    throw new VlLoadError("not a wasm module");
  }
  const out = [];
  const at = { p: 8 };
  while (at.p < b.length) {
    const start = at.p;
    const id = b[at.p++];
    const size = uleb(b, at);
    out.push({ id, start, body: at.p, end: at.p + size });
    at.p += size;
  }
  return out;
}

/**
 * The module's `vl-abi` section, or null when it has none.
 * @param {Uint8Array} b
 * @returns {Abi | null}
 */
export function readAbi(b) {
  for (const s of sections(b)) {
    if (s.id !== 0) continue;
    const at = { p: s.body };
    if (nameAt(b, at) !== "vl-abi") continue;
    const gen = b[at.p++];
    if (gen < 1 || gen > ABI_GENERATION) {
      throw new VlLoadError(`${TOO_OLD} (vl-abi generation ${gen}; this loader reads 1 to ${ABI_GENERATION})`);
    }
    const position = () => {
      const kind = b[at.p++];
      const only = kind & CHOICE ? Array.from({ length: uleb(b, at) }, () => written(kind & ~(CHOICE | OR_NULL), nameAt(b, at))) : null;
      return { kind, only, key: kind === SCALAR ? uleb(b, at) : 0 };
    };
    /** @returns {AbiRow[]} */
    const vector = () => {
      const rows = [];
      for (let n = uleb(b, at); n > 0; n--) {
        const name = nameAt(b, at);
        /** @type {number[]} */
        const keys = [];
        /** @type {(unknown[] | null)[]} */
        const only = [];
        const kind = () => {
          const p = position();
          only.push(p.only);
          keys.push(p.key);
          return p.kind;
        };
        const params = [];
        for (let k = uleb(b, at); k > 0; k--) params.push(kind());
        rows.push({ name, params, result: kind(), keys, only });
      }
      return rows;
    };
    /** @type {Abi} */
    const abi = { exports: vector(), globals: vector(), externs: vector(), externGlobals: vector(), lives: [], goes: null };
    for (let n = gen > 1 ? uleb(b, at) : 0; n > 0; n--) {
      const live = { list: b[at.p++] === 1, type: uleb(b, at), names: /** @type {string[]} */ ([]), kinds: /** @type {number[]} */ ([]), keys: /** @type {number[]} */ ([]) };
      for (let k = uleb(b, at); k > 0; k--) {
        live.names.push(nameAt(b, at));
        const { kind, key } = position();
        live.kinds.push(kind);
        live.keys.push(key);
      }
      abi.lives.push(live);
    }
    if (at.p < s.end) {
      for (const row of [...abi.exports, ...abi.globals, ...abi.lives]) {
        row.keys = row.keys.map((key) => uleb(b, at) || key);
      }
      abi.goes = [new Set()];
      for (let n = uleb(b, at); n > 0; n--) {
        const to = new Set();
        for (let k = uleb(b, at); k > 0; k--) to.add(uleb(b, at));
        abi.goes.push(to);
      }
    }
    // Every kind is checked here, so no call runs before an unknown one is refused.
    for (const rows of [abi.exports, abi.globals, abi.externs, abi.externGlobals]) {
      for (const row of rows) {
        for (const k of [...row.params, row.result]) {
          if ((k & ~(CHOICE | OR_NULL)) > KIND_MAX) {
            throw new VlLoadError(`${TOO_OLD} (\`${row.name}\` has crossing kind ${k}; this loader reads 0 to ${KIND_MAX})`);
          }
        }
      }
    }
    return abi;
  }
  return null;
}

/**
 * `b` with its start function moved to an export, so the program body runs once the instance
 * exists: the start section is dropped and one export entry added. Every change precedes the
 * code section, so every code offset moves by the same `delta`.
 * @param {Uint8Array} b
 * @returns {{ bytes: Uint8Array, startExport: string | null, delta: number }}
 */
export function deferStart(b) {
  const secs = sections(b);
  const st = secs.find((s) => s.id === 8);
  if (!st) return { bytes: b, startExport: null, delta: 0 };
  const fn = uleb(b, { p: st.body });
  const ex = secs.find((s) => s.id === 7);
  const names = new Set();
  let count = 0;
  /** @type {Uint8Array} */
  let entries = new Uint8Array(0);
  if (ex) {
    const at = { p: ex.body };
    count = uleb(b, at);
    const from = at.p;
    for (let k = 0; k < count; k++) {
      names.add(nameAt(b, at));
      at.p++;
      uleb(b, at);
    }
    entries = b.subarray(from, ex.end);
  }
  let startExport = "__vl_start__";
  while (names.has(startExport)) startExport += "_";
  const nm = enc.encode(startExport);
  const body = [...ulebBytes(count + 1), ...entries, ...ulebBytes(nm.length), ...nm, 0, ...ulebBytes(fn)];
  const section = [7, ...ulebBytes(body.length), ...body];
  /** @type {Uint8Array[]} */
  const parts = [];
  let at = 0;
  for (const s of secs) {
    if (s.id === 7) {
      parts.push(b.subarray(at, s.start), Uint8Array.from(section));
      at = s.end;
    } else if (s.id === 8) {
      parts.push(b.subarray(at, s.start));
      if (!ex) parts.push(Uint8Array.from(section));
      at = s.end;
    }
  }
  parts.push(b.subarray(at));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return { bytes: out, startExport, delta: out.length - b.length };
}

// ── print ────────────────────────────────────────────────────────────────────

const f32b = new Float32Array(1);
const u32b = new Uint32Array(f32b.buffer);
const f64b = new Float64Array(1);
const u64b = new BigUint64Array(f64b.buffer);

/** @param {number} x @returns {[bigint, bigint]} the exact value of a finite f64 */
function ratOf(x) {
  f64b[0] = x;
  const bits = u64b[0];
  const be = Number((bits >> 52n) & 2047n), frac = bits & ((1n << 52n) - 1n);
  const m = be === 0 ? frac : frac | (1n << 52n), e = (be === 0 ? 1 : be) - 1075;
  return e >= 0 ? [m << BigInt(e), 1n] : [m, 1n << BigInt(-e)];
}

/** @param {number} bits */
function f32At(bits) {
  u32b[0] = bits;
  return f32b[0];
}

/**
 * An f32 as `print` writes it: the shortest digits that read back as the same f32, the closest of
 * them, then the even last digit, tested exactly against the f32's rounding interval.
 * @param {number} v
 */
export function renderF32(v) {
  if (!Number.isFinite(v) || v === 0) return v === 0 ? "0" : String(v);
  const a = Math.abs(v);
  f32b[0] = a;
  const bits = u32b[0];
  const lo = bits === 0 ? 0 : f32At(bits - 1);
  const hi = bits === 0x7f7fffff ? a + (a - lo) : f32At(bits + 1);
  const [ln, ld] = ratOf((lo + a) / 2), [hn, hd] = ratOf((a + hi) / 2);
  const even = (bits & 1) === 0;
  const [an, ad] = ratOf(a);
  /** @param {bigint} c @param {number} e */
  const reads = (c, e) => {
    const [n, d] = e >= 0 ? [c * 10n ** BigInt(e), 1n] : [c, 10n ** BigInt(-e)];
    const cl = n * ld - ln * d, ch = n * hd - hn * d;
    return even ? cl >= 0n && ch <= 0n : cl > 0n && ch < 0n;
  };
  /** @param {bigint} c @param {number} e */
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
      const better = best === 0n || dist(t, e) < dist(best, e) || (dist(t, e) === dist(best, e) && t % 2n === 0n);
      if (better) best = t;
    }
    if (best !== 0n) return (v < 0 ? "-" : "") + String(Number(`${best}e${e}`));
  }
  return String(v);
}

/**
 * The `print` imports a module declares under `imports`, each line sent to `sink`. A string
 * arrives as its UTF-8 bytes, one per `__print_char__`, and `__print_str_flush__` ends the line;
 * `__trap_flush__` ends a trap's reason instead, which goes to `trap` just before the trap. With
 * `write`, each line goes to it instead as its bytes and a newline, on stream 1, as written.
 * @param {(line: string) => void} sink
 * @param {(reason: string) => void} [trap]
 * @param {(stream: number, bytes: Uint8Array) => void} [write]
 * @returns {Record<string, Function>}
 */
export function printImports(sink, trap = (reason) => console.error(reason), write) {
  /** @type {number[]} */
  const chars = [];
  const enc = new TextEncoder();
  /** @param {string} text */
  const line = (text) => (write ? write(1, enc.encode(text + "\n")) : sink(text));
  return {
    __print_i32__: (/** @type {number} */ v) => line(String(v)),
    __print_i64__: (/** @type {bigint} */ v) => line(v.toString()),
    __print_f32__: (/** @type {number} */ v) => line(renderF32(v)),
    __print_f64__: (/** @type {number} */ v) => line(String(v)),
    __print_bool__: (/** @type {number} */ v) => line(v ? "true" : "false"),
    __print_char__: (/** @type {number} */ c) => {
      chars.push(c);
    },
    __print_str_flush__: () => {
      if (write) write(1, Uint8Array.from([...chars, 10]));
      else sink(utf8().decode(new Uint8Array(chars)));
      chars.length = 0;
    },
    __trap_flush__: () => {
      trap(utf8().decode(new Uint8Array(chars)));
      chars.length = 0;
    },
  };
}

/**
 * `std:io`'s write import, reading the bytes from `memory()`; fd 1 and 2 go to `write`, any other
 * answers -8 (EBADF) with nothing written. `loadVl` and `ioImports` both use it.
 * @param {(stream: number, bytes: Uint8Array) => void} write
 * @param {() => WebAssembly.Memory} memory
 * @returns {(fd: number, addr: number, len: number) => number}
 */
export function ioWriteImport(write, memory) {
  return (fd, addr, len) => {
    if (fd !== 1 && fd !== 2) return -8;
    write(fd, new Uint8Array(memory().buffer, addr, len).slice());
    return 0;
  };
}

/**
 * The `std:io` imports for a module instantiated by hand: spread `imports` next to
 * `printImports`' rows. `bind(instance)` teaches it the module's memory and `finish(instance)`
 * sends the bytes the module still holds in its IO window. A write made while the start function
 * runs inside `new WebAssembly.Instance` finds no memory and throws; a program that writes
 * before it ends (a switch between stdout and stderr, a long output) is built with `deferStart`,
 * bound, then started.
 * @param {(stream: number, bytes: Uint8Array) => void} write
 * @returns {{ imports: Record<string, Function>, bind: (instance: WebAssembly.Instance) => void, finish: (instance: WebAssembly.Instance) => void }}
 */
export function ioImports(write) {
  /** @type {WebAssembly.Instance | null} */
  let inst = null;
  const memory = () => {
    const m = inst?.exports.memory;
    if (!(m instanceof WebAssembly.Memory)) throw new VlLoadError("the module's memory is not reachable before `bind`");
    return m;
  };
  const send = ioWriteImport(write, memory);
  return {
    imports: { __io_write__: send, __io_read__: () => 0, __io_terminal__: () => 0, __thread_jobs__: () => 0 },
    bind(instance) {
      inst = instance;
    },
    finish(instance) {
      inst = instance;
      const g = instance.exports.__vl_io_window__;
      if (!(g instanceof WebAssembly.Global) || !g.value) return;
      const dv = new DataView(memory().buffer);
      const n = dv.getInt32(g.value, true);
      if (n <= 0) return;
      send(dv.getInt32(g.value + 4, true), g.value + 8, n);
      dv.setInt32(g.value, 0, true);
    },
  };
}

// ── crossing ─────────────────────────────────────────────────────────────────

/** The value of kind `k` that a module writes as `text`. @param {number} k @param {string} text */
const written = (k, text) => (k === STR ? text : k === BOOL ? text === "true" : k === I64 ? BigInt(text) : Number(text));
/** `v` as an error shows it. @param {unknown} v */
const shown = (v) => {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "bigint") return `${v}n`;
  try {
    return String(v);
  } catch {
    return "an object"; // it has no text
  }
};
/** What a value of kind `k` has to be, as an error says it. @param {number} k @param {unknown[] | null} only */
const named = (k, only) => {
  if (only) return `one of ${only.slice(0, 8).map(shown).join(", ")}${only.length > 8 ? ", …" : ""}`;
  return `a ${KIND_NAMES[k]}${k === I64 || k === U64 ? " (a BigInt)" : ""}`;
};

/**
 * A JS value crossing into the module at kind `k`, checked against the kind's domain.
 * @param {number} k @param {unknown} v @param {string} where
 * @param {{ toStr(s: string): unknown, toU8(b: Uint8Array): unknown, some(k: number, v: unknown): unknown, held(v: unknown): { type: number, raw: unknown } | null, nulls: (() => unknown)[], brand: WeakMap<object, Set<number>>, goes?: Set<number>[] | null, scalars: WeakMap<object, { key: number, v: unknown }> }} cx
 * @param {number} [key] a kind-9 position's domain key, or a kind-8 one's type number (0: none)
 * @param {unknown[] | null} [only] the values of a position that takes only some
 * @param {boolean} [orNull] whether it takes null too, for an error
 * @returns {any}
 */
function inbound(k, v, where, cx, key = 0, only = null, orNull = false) {
  const bad = () => {
    return new VlLoadError(`${where}: ${shown(v)} is not ${named(k, only)}${orNull ? " or null" : ""}`);
  };
  if (k & OR_NULL) {
    if (v === null) return null;
    const kind = k & ~(OR_NULL | CHOICE);
    const to = inbound(k & ~OR_NULL, v, where, cx, 0, only, true);
    return kind === STR || kind === U8S ? to : cx.some(kind, to);
  }
  if (k & CHOICE) {
    if (!only?.includes(v)) throw bad();
    return inbound(k & ~CHOICE, v, where, cx);
  }
  switch (k) {
    case I32:
      if (!Number.isInteger(v) || /** @type {number} */ (v) < -(2 ** 31) || /** @type {number} */ (v) >= 2 ** 31) throw bad();
      return v;
    case I64:
      if (typeof v !== "bigint" || v < -(2n ** 63n) || v >= 2n ** 63n) throw bad();
      return v;
    case U64:
      if (typeof v !== "bigint" || v < 0n || v >= 2n ** 64n) throw bad();
      return v;
    case F32:
    case F64:
      if (typeof v !== "number") throw bad();
      return v;
    case BOOL:
      if (typeof v !== "boolean") throw bad();
      return v ? 1 : 0;
    case STR:
      if (typeof v !== "string") throw bad();
      // `isWellFormed` is ES2024; an engine without it hands a lone surrogate to `TextEncoder`.
      if (!(/** @type {{ isWellFormed?: () => boolean }} */ (/** @type {unknown} */ (v)).isWellFormed?.call(v) ?? true)) {
        throw new VlLoadError(`${where}: the string has a lone surrogate, which UTF-8 cannot hold`);
      }
      return cx.toStr(v);
    case U8S:
      if (!(v instanceof Uint8Array)) throw bad();
      return cx.toU8(v);
    case REF: {
      // A null that the module has in a box is one that it makes.
      if (v === null) return cx.nulls[key]?.() ?? null;
      const live = cx.held(v);
      if (live) {
        if (!cx.goes?.[live.type].has(key)) throw new VlLoadError(`${where}: the value was handed out at a position of another type`);
        return live.raw;
      }
      if (!(typeof v === "object" && cx.brand.has(v))) {
        throw new VlLoadError(`${where}: the value is not one this instance handed out`);
      }
      if (cx.goes && ![...(cx.brand.get(v) ?? [])].some((from) => cx.goes?.[from].has(key))) {
        throw new VlLoadError(`${where}: the value was handed out at a position of another type`);
      }
      return v;
    }
    case SCALAR: {
      // A token crosses back only into a position of its own domain; key 0 (a function value,
      // whose numbering is per tag family) crosses back nowhere.
      const t = v !== null && typeof v === "object" ? cx.scalars.get(v) : undefined;
      if (!t) throw new VlLoadError(`${where}: the value is not one this instance handed out`);
      if (key === 0 || t.key !== key) {
        throw new VlLoadError(`${where}: the token was handed out at a position of another type`);
      }
      return t.v;
    }
    default: {
      const small = SMALL[k - 10];
      if (small) {
        if (!Number.isInteger(v) || /** @type {number} */ (v) < small[0] || /** @type {number} */ (v) > small[1]) throw bad();
        return v;
      }
      throw new VlLoadError(`${where}: crossing kind ${k} is unknown to this loader (kinds 0-${KIND_MAX})`);
    }
  }
}

/**
 * An opaque reference that is handed out at type number `key`.
 * @template T @param {T} v @param {{ brand: WeakMap<object, Set<number>> }} cx @param {number} key
 */
function branded(v, cx, key) {
  if (v !== null && typeof v === "object") {
    const had = cx.brand.get(v);
    if (had) had.add(key);
    else cx.brand.set(v, new Set([key]));
  }
  return v;
}

/**
 * A module value crossing out at kind `k`.
 * @param {number} k @param {any} v @param {string} where
 * @param {{ fromStr(s: unknown, where: string): string, fromU8(l: unknown): Uint8Array, value(k: number, v: unknown): unknown, shows: ((raw: any) => object | null)[], brand: WeakMap<object, Set<number>>, goes?: Set<number>[] | null, scalars: WeakMap<object, { key: number, v: unknown }> }} cx
 * @param {number} [key] a kind-9 position's domain key, or a kind-8 one's type number (0: none)
 * @returns {any}
 */
function outbound(k, v, where, cx, key = 0) {
  if (k & (OR_NULL | CHOICE)) {
    const kind = k & ~(OR_NULL | CHOICE);
    if (!(k & OR_NULL)) return outbound(kind, v, where, cx);
    if (v === null) return null;
    return outbound(kind, kind === STR || kind === U8S ? v : cx.value(kind, v), where, cx);
  }
  switch (k) {
    case VOID:
      return undefined;
    case BOOL:
      if (v !== 0 && v !== 1) throw new VlLoadError(`${where}: the module returned ${v} for a boolean`);
      return v === 1;
    case STR:
      return cx.fromStr(v, where);
    case U8S:
      return cx.fromU8(v);
    // The engine reads the 32 or 64 bits as a signed number.
    case U32:
      return v >>> 0;
    case U64:
      return BigInt.asUintN(64, v);
    case REF:
      return v !== null && cx.shows[key] ? cx.shows[key](v) : branded(v, cx, key);
    case SCALAR: {
      // A type the module represents as a wasm scalar but that is not that scalar (`boolean |
      // null`, a literal union, a function value): a token only this instance takes back.
      const token = Object.freeze({});
      cx.scalars.set(token, { key, v });
      return token;
    }
    default:
      if (k > KIND_MAX) {
        throw new VlLoadError(`${where}: crossing kind ${k} is unknown to this loader (kinds 0-${KIND_MAX})`);
      }
      return v;
  }
}

// ── live objects ─────────────────────────────────────────────────────────────

const INSPECT = Symbol.for("nodejs.util.inspect.custom");
const unchanged = (/** @type {string} */ what) =>
  new TypeError(`${what} can't be changed from JavaScript: export a function that changes it`);

/**
 * What Node prints for a live object: one copy of it during a print, brought up to date, so that Node finds cycles. Held
 * weakly, since a copy of a list keeps its records.
 * @type {WeakMap<object, WeakRef<object>>}
 */
const printed = new WeakMap();
/** @param {object} live @param {object} now its parts @param {object} none an empty object or list */
const printedAs = (live, now, none) => {
  const copy = printed.get(live)?.deref() ?? none;
  printed.set(live, new WeakRef(copy));
  if (Array.isArray(copy)) copy.length = 0;
  return Object.defineProperties(copy, Object.getOwnPropertyDescriptors(now));
};

/** The target of a live list's proxy. Node prints a proxy by its target's `INSPECT`. */
class ListTarget extends Array {
  [INSPECT]() {
    return printedAs(this, [...this], []);
  }
}

/**
 * The JavaScript objects that show records and lists in place. A record has one object at each type that it is handed
 * out at: its fields are accessors of the object's own, so that `{ ...u }`, `JSON.stringify` and `structuredClone` see
 * them, and each calls the module. The record itself keeps the first object in a slot, since a `WeakMap` with many short-lived
 * keys makes the engine's collector stop for long. A list is a `Proxy` over an array, which asks the module for each
 * element; it has no slot.
 * @param {Abi | null} abi
 * @param {() => Record<string, any>} helpers the module's exports
 * @param {(kind: number, key: number, v: any, where: string) => any} out a value of the module's as it crosses
 */
function liveObjects(abi, helpers, out) {
  const TYPE = Symbol("vl type");
  /** What each live type calls its objects' record or list, by type number. @type {symbol[]} */
  const raws = [];
  /** How a value of each type crosses out, where it isn't just opaque. @type {((raw: any) => object | null)[]} */
  const shows = [];
  abi?.lives.forEach((live, n) => {
    const RAW = Symbol("vl value");
    raws[live.type] = RAW;
    /** @type {((raw: any) => object) | null} */
    let show = null;
    shows[live.type] = (raw) => (show ??= (live.list ? listShow : recordShow)(live, `__vl_live${n}_`, RAW))(raw);
  });

  /** @param {(raw: any) => object} make @returns {(raw: any) => any} */
  const kept = (make) => {
    const all = new WeakMap();
    return (raw) => {
      let o = all.get(raw);
      if (!o) all.set(raw, o = make(raw));
      return o;
    };
  };

  /** @param {AbiLive} live @param {string} prefix @param {symbol} RAW */
  function recordShow(live, prefix, RAW) {
    const x = helpers();
    /** @type {PropertyDescriptorMap} */
    const fields = Object.create(null);
    live.names.forEach((name, i) => {
      const read = x[`${prefix}${i}__`];
      const kind = live.kinds[i], key = live.keys[i], where = `field \`${name}\``;
      const isNumber = kind >= I32 && kind <= F64 || kind > SCALAR && kind < U32;
      fields[name] = {
        enumerable: true,
        get: isNumber
          ? /** @this {any} */ function () {
            return read(this[RAW]);
          }
          : /** @this {any} */ function () {
            return out(kind, key, read(this[RAW]), where);
          },
        set() {
          throw unchanged(where);
        },
      };
    });
    const base = Object.create(Object.prototype, {
      [TYPE]: { value: live.type },
      [INSPECT]: {
        value() {
          return printedAs(this, { ...this }, {});
        },
      },
    });
    const proto = new Proxy(base, {
      set(_, name) {
        throw new TypeError(`a vl record has no field \`${String(name)}\`, and can't be changed from JavaScript`);
      },
    });
    const make = (/** @type {any} */ raw) =>
      Object.defineProperty(Object.defineProperties(Object.create(proto), fields), RAW, { value: raw });
    const read = x[`${prefix}read__`], write = x[`${prefix}write__`];
    const other = kept(make);
    return (/** @type {any} */ raw) => {
      const had = read(raw);
      if (had === null) {
        const o = make(raw);
        write(raw, o);
        return o;
      }
      // One that was handed out at another type first has that object in its slot.
      return had[RAW] === undefined ? other(raw) : had;
    };
  }

  /** @param {AbiLive} live @param {string} prefix @param {symbol} RAW */
  function listShow(live, prefix, RAW) {
    const x = helpers();
    /** @type {(raw: any) => number} */
    const size = x[`${prefix}size__`];
    const at = x[`${prefix}at__`];
    const one = (/** @type {any} */ raw, /** @type {number} */ i) => out(live.kinds[0], live.keys[0], at(raw, i), "a list's element");
    /** The index that property `k` is, or -1. @param {string | symbol} k */
    const index = (k) => {
      if (typeof k !== "string") return -1;
      const c = k.charCodeAt(0);
      if (!(c >= 48 && c <= 57)) return -1;
      const i = Number(k);
      return Number.isInteger(i) && String(i) === k ? i : -1;
    };
    /** @type {Record<string | symbol, unknown>} */
    const own = {
      at(/** @type {number} */ i) {
        const raw = /** @type {any} */ (this)[RAW];
        const n = size(raw);
        i = Math.trunc(i) || 0;
        if (i < 0) i += n;
        return i >= 0 && i < n ? one(raw, i) : undefined;
      },
      *[Symbol.iterator]() {
        const raw = /** @type {any} */ (this)[RAW];
        for (let i = 0; i < size(raw); i++) yield one(raw, i);
      },
    };
    own.values = own[Symbol.iterator];
    const no = () => {
      throw unchanged("a vl list");
    };
    /** @type {ProxyHandler<any>} */
    const handler = {
      get(t, k, self) {
        const i = index(k);
        if (i >= 0) return i < size(t[RAW]) ? one(t[RAW], i) : undefined;
        if (k === "length") return size(t[RAW]);
        if (k === RAW) return t[RAW];
        if (k === TYPE) return live.type;
        return Object.hasOwn(own, k) ? own[k] : Reflect.get(Array.prototype, k, self);
      },
      has(t, k) {
        const i = index(k);
        return i >= 0 ? i < size(t[RAW]) : k === "length" || k in Array.prototype;
      },
      ownKeys: (t) => [...Array(size(t[RAW])).keys()].map(String).concat("length"),
      getOwnPropertyDescriptor(t, k) {
        if (k === "length") return { value: size(t[RAW]), writable: true, enumerable: false, configurable: false };
        const i = index(k);
        return i >= 0 && i < size(t[RAW])
          ? { value: one(t[RAW], i), enumerable: true, configurable: true, writable: false }
          : undefined;
      },
      getPrototypeOf: () => Array.prototype,
      set: no,
      deleteProperty: no,
      defineProperty: no,
      setPrototypeOf: no,
      preventExtensions: no,
    };
    return kept((raw) => new Proxy(Object.defineProperty(new ListTarget(), RAW, { value: raw, configurable: true }), handler));
  }

  return {
    shows,
    /** The record or list that `v` shows, and its type number, or null. @param {any} v */
    held(v) {
      const type = v !== null && typeof v === "object" ? v[TYPE] : undefined;
      return type === undefined ? null : { type, raw: v[raws[type]] };
    },
  };
}

// ── bulk copies ──────────────────────────────────────────────────────────────

// A module's `u8[]` is a GC array, which JS reads by a call per byte. This small module copies one
// through a page of its own memory, eight bytes a call between the two modules, which costs about
// a tenth. It names no type of the program's (an `eqref` and numbers cross) and allocates nothing
// in it, so `--closed-world` still holds. In text:
//
//     (import "p" "load8" (func $load8 (param eqref i32) (result i64)))
//     (import "p" "store8" (func $store8 (param eqref i32 i64) (result i32)))
//     (memory (export "memory") 1)
//     (func (export "out") (param $l eqref) (param $at i32) (param $n i32) (local $k i32)
//       (loop $next
//         (i64.store align=1 (local.get $k)
//           (call $load8 (local.get $l) (i32.add (local.get $at) (local.get $k))))
//         (br_if $next (i32.lt_u
//           (local.tee $k (i32.add (local.get $k) (i32.const 8))) (local.get $n)))))
//     (func (export "in") …the same, with
//         (drop (call $store8 (local.get $l) (i32.add (local.get $at) (local.get $k))
//           (i64.load align=1 (local.get $k)))) …)
//
// `$n` is a multiple of eight, and at least eight.
const PAGE = 65536;
const nameBytes = (/** @type {string} */ s) => [s.length, ...enc.encode(s)];
const sectionBytes = (/** @type {number} */ id, /** @type {number[]} */ body) => [id, ...ulebBytes(body.length), ...body];
/** A function that runs `step` for each `$k`, as above. */
const loopFn = (/** @type {number[]} */ step) => {
  const body = [
    1, 1, 0x7f, 0x03, 0x40, ...step,
    0x20, 3, 0x41, 8, 0x6a, 0x22, 3, 0x20, 2, 0x49, 0x0d, 0, 0x0b, 0x0b,
  ];
  return [body.length, ...body];
};
/** The list and the place in it, `$at + $k`. */
const AT = [0x20, 0, 0x20, 1, 0x20, 3, 0x6a];
const copierBytes = () =>
  Uint8Array.from([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...sectionBytes(1, [3, 0x60, 2, 0x6d, 0x7f, 1, 0x7e, 0x60, 3, 0x6d, 0x7f, 0x7e, 1, 0x7f, 0x60, 3, 0x6d, 0x7f, 0x7f, 0]),
    ...sectionBytes(2, [2, ...nameBytes("p"), ...nameBytes("load8"), 0, 0, ...nameBytes("p"), ...nameBytes("store8"), 0, 1]),
    ...sectionBytes(3, [2, 2, 2]),
    ...sectionBytes(5, [1, 0, 1]),
    ...sectionBytes(7, [3, ...nameBytes("memory"), 2, 0, ...nameBytes("out"), 0, 2, ...nameBytes("in"), 0, 3]),
    ...sectionBytes(10, [
      2,
      ...loopFn([0x20, 3, ...AT, 0x10, 0, 0x37, 0, 0]),
      ...loopFn([...AT, 0x20, 3, 0x29, 0, 0, 0x10, 1, 0x1a]),
    ]),
  ]);
/** @type {WebAssembly.Module | null} */
let copierModule = null;

// A shorter list is copied byte by byte: the copier would cost more than it saves.
const BULK_MIN = 64;

/**
 * The bulk copier of the program with exports `raw`, or null for one built without its helpers.
 * @param {Record<string, any>} raw
 */
function copierFor(raw) {
  if (!raw.__vl_u8_load8__ || !raw.__vl_u8_store8__) return null;
  copierModule ??= new WebAssembly.Module(copierBytes());
  const x = /** @type {any} */ (
    new WebAssembly.Instance(copierModule, { p: { load8: raw.__vl_u8_load8__, store8: raw.__vl_u8_store8__ } }).exports
  );
  const page = new Uint8Array(x.memory.buffer);
  /** How many of `n` bytes go in bulk; the rest are fewer than eight. @param {number} n */
  const whole = (n) => n - (n % 8);
  return {
    /** Copies list `l` into `to`; answers how many bytes it copied. @param {unknown} l @param {Uint8Array} to */
    out(l, to) {
      const end = whole(to.length);
      for (let at = 0; at < end; at += PAGE) {
        const n = Math.min(PAGE, end - at);
        x.out(l, at, n);
        to.set(page.subarray(0, n), at);
      }
      return end;
    },
    /** Copies `from` into list `l`; answers how many bytes it copied. @param {Uint8Array} from @param {unknown} l */
    in(from, l) {
      const end = whole(from.length);
      for (let at = 0; at < end; at += PAGE) {
        const n = Math.min(PAGE, end - at);
        page.set(from.subarray(at, at + n));
        x.in(l, at, n);
      }
      return end;
    },
  };
}

// ── helpers of std:thread ────────────────────────────────────────────────────

// The caller of `parallel` is the plain loop: it goes through the parts from the first to the last and runs each, unless
// a helper has finished it. Helpers take parts from the end (docs/architecture/core/jobs.md). They share bytes alone: a
// wake area, then a few slots of a head and an input each, then one area for results per helper.

/**
 * What one helper does, in a worker, once the page gives it its module and its shared bytes. It uses nothing around it, as
 * its text is the program of the workers that the loader makes.
 */
function helperMain() {
  /** @type {any} */
  const g = globalThis;
  const port = g.process?.getBuiltinModule?.("node:worker_threads").parentPort;
  /**
   * Instances of `module` that ask by `asks`. What a job prints goes nowhere, also why it stops: the caller runs it then and says it.
   * @param {WebAssembly.Module} module @param {((a: number, b: number, c: number) => number)[]} asks
   */
  const maker = (module, asks) => {
    /** @type {Record<string, Record<string, any>>} */
    const imports = {};
    for (const { module: m, name } of WebAssembly.Module.imports(module)) {
      (imports[m] ??= {})[name] = name === "__thread_jobs__"
        ? (/** @type {number[]} */ ...[what, p, q, r]) => asks[what](p, q, r)
        : () => 0;
    }
    return () => {
      const x = /** @type {any} */ (new WebAssembly.Instance(module, imports).exports);
      x.__vl_ready__();
      return x;
    };
  };
  /** One job of `background` after another: the page sends the module with the first, and gets `null` for a job without a result. */
  /** @type {(() => any) | null} */
  let make = null;
  /** @type {any} */
  let own = null;
  /** @type {Uint8Array} */
  let input = new Uint8Array(0);
  /** @type {Uint8Array[]} the result, where there is one */
  let results = [];
  /** @param {{ module?: WebAssembly.Module, entry: number, input: Uint8Array }} d */
  const runOne = (d) => {
    const to = port ?? g;
    results = [];
    input = d.input;
    try {
      if (d.module) {
        /** @type {((a: number, b: number, c: number) => number)[]} */
        const asks = [];
        asks[4] = () => input.length;
        asks[5] = (at) => {
          new Uint8Array(own.memory.buffer).set(input, at);
          return 0;
        };
        asks[7] = (_, at, size) => {
          results = [new Uint8Array(own.memory.buffer, at, size).slice()];
          return 0;
        };
        make = maker(d.module, asks);
        to.postMessage("ready");
      }
      own ??= make?.();
      own[`__vl_job${d.entry}__`]();
    } catch {
      // The job may have left a module of std half-way.
      own = null;
    }
    to.postMessage(results[0] ?? null, results.map((r) => r.buffer));
  };
  /** @param {{ module: WebAssembly.Module, shared: SharedArrayBuffer, me: number, slots: number, head: number, slotSize: number, outAt: number, outSize: number }} d */
  const run = ({ module, shared, me, slots, head, slotSize, outAt, outSize }) => {
    const wake = new Int32Array(shared, 0, 16);
    const all = new Uint8Array(shared);
    const from = outAt + me * outSize;
    /** @type {any} */
    let x = null;
    /** @type {Int32Array} */
    let a;
    let num = 0, used = 0, part = 0, slot = 0;
    /** @type {((a: number, b: number, c: number) => number)[]} */
    const asks = [];
    asks[4] = () => a[6];
    asks[5] = (to) => {
      new Uint8Array(x.memory.buffer).set(all.subarray(slot + head, slot + head + a[6]), to);
      return 0;
    };
    asks[6] = (to) => {
      part = Atomics.sub(a, 2, 1) - 1;
      if (part <= Atomics.load(a, 3) || Atomics.load(a, 0) !== num) return -1;
      const range = new DataView(x.memory.buffer);
      range.setInt32(to, Math.floor(part * a[5] / a[4]), true);
      range.setInt32(to + 4, Math.floor((part + 1) * a[5] / a[4]), true);
      return part;
    };
    asks[7] = (_, at, size) => {
      if (used + size > outSize) {
        Atomics.store(wake, 3, 1);
        return 0;
      }
      all.set(new Uint8Array(x.memory.buffer, at, size), from + used);
      a[80 + part] = from + used;
      used += size;
      Atomics.store(a, 16 + part, size + 1);
      return 0;
    };
    const fresh = maker(module, asks);
    x = fresh();
    Atomics.add(wake, 2, 1);
    for (;;) {
      Atomics.wait(wake, 0, num);
      if (Atomics.load(wake, 1)) return;
      const now = Atomics.load(wake, 0);
      if (now === num) continue;
      num = now;
      slot = 64 + (num % slots) * slotSize;
      a = new Int32Array(shared, slot, head / 4);
      used = 0;
      // The caller writes a slot only while nobody reads it, and takes the number out first.
      Atomics.add(a, 1, 1);
      if (Atomics.load(a, 0) === num) {
        try {
          x[`__vl_job${a[7]}__`]();
        } catch {
          // The job may have left a module of std half-way.
          x = fresh();
        }
      }
      Atomics.sub(a, 1, 1);
    }
  };
  const take = (/** @type {any} */ d) => (d.shared ? run(d) : runOne(d));
  if (port) port.on("message", take);
  else g.addEventListener("message", (/** @type {MessageEvent} */ e) => take(e.data));
}

/** What the script of a worker calls that `LoadOptions.makeWorker` makes. */
export const runThreadHelper = helperMain;

// Where the numbers of a slot's head stand: the call that has it (0 for none), who reads it, the next part from the end
// and 1, the part that the caller is at, how many parts and items there are, the input's size and the entry. Then for each
// part the size of its results and 1, once they are there, and where they begin.
const [CALL, READERS, NEXT, FRONT, PARTS, ITEMS, SIZE, ENTRY, STATES, PLACES] = [0, 1, 2, 3, 4, 5, 6, 7, 16, 80];
const [SLOTS, MOST_PARTS, HEAD] = [4, 32, 1024];
// Work of less than so many milliseconds stays on the page's thread.
const WORTH = 0.3;
// So many milliseconds may pass until a helper is there.
const LONGEST_START = 20000;
const LOOKS = 20;

/** @param {number[]} xs */
const middle = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/** Node's and Bun's module for workers, or none in a page. */
const workerThreads = () => /** @type {any} */ (globalThis).process?.getBuiltinModule?.("node:worker_threads");

/**
 * How many helpers a program may have, and `always`. A memory or a variable of the page's own isn't a helper's to have, and
 * without `deferStart` an instance runs the program's top level when it is made.
 * @param {WebAssembly.Module} module
 * @param {LoadOptions} options
 */
const helpersGiven = (module, options) => {
  const given = typeof options.helpers === "object" ? options.helpers ?? {} : { count: options.helpers };
  const g = /** @type {any} */ (globalThis);
  const isAble = options.deferStart !== false && (workerThreads() || g.Worker)
    && !WebAssembly.Module.imports(module).some((i) => i.kind !== "function");
  return { ...given, isAble, most: isAble ? given.count ?? Math.min(4, (g.navigator?.hardwareConcurrency ?? 1) - 1) : 0 };
};

/** @param {LoadOptions} options @returns {any} */
const newHelper = (options) => {
  if (options.makeWorker) return options.makeWorker();
  const text = `(${helperMain})()`;
  const threads = workerThreads();
  if (threads) return new threads.Worker(text, { eval: true });
  const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  return w;
};

/** Calls `f` with why helper `w` has ended by itself, or never began. @param {any} w @param {(why: unknown) => void} f */
const whenLost = (w, f) => {
  if (w.on) {
    w.on("error", f);
    w.on("exit", () => f("its script has ended"));
  } else w.onerror = (/** @type {ErrorEvent} */ e) => {
    e.preventDefault();
    f(e.message || "its script didn't load");
  };
};

/**
 * The host's side of `std:thread`: what `__thread_jobs__` answers.
 * @param {WebAssembly.Module} module
 * @param {() => WebAssembly.Memory} memory
 * @param {LoadOptions} options
 */
function helpersFor(module, memory, options) {
  const given = helpersGiven(module, options);
  const isAlways = given.always ?? false;
  // A page has shared bytes only with its two headers.
  const isAble = typeof SharedArrayBuffer === "function" && /** @type {any} */ (globalThis).crossOriginIsolated !== false;
  let count = isAble ? given.most : 0;
  /** @type {any[]} */
  let workers = [];
  /** @type {SharedArrayBuffer | null} */
  let shared = null;
  let wake = new Int32Array(/** @type {ArrayBufferLike} */ (new ArrayBuffer(0)));
  /** @type {Int32Array | null} the head of the call that runs */
  let open = null;
  let num = 0, inSize = 1 << 16, outSize = 1 << 18, restarts = 0;
  /** @type {number[]} when the call of each slot ended */
  const over = [];
  const slotSize = () => HEAD + inSize;

  // Gives the helpers new shared bytes. The old ones are never written again: a helper may still be at them.
  const share = () => {
    if (shared) {
      Atomics.store(wake, 1, 1);
      Atomics.notify(wake, 0);
    }
    const outAt = 64 + SLOTS * slotSize();
    shared = new SharedArrayBuffer(outAt + count * outSize);
    wake = new Int32Array(shared, 0, 16);
    num = 0;
    over.length = 0;
    for (const [me, w] of workers.entries()) {
      w.postMessage({ module, shared, me, slots: SLOTS, head: HEAD, slotSize: slotSize(), outAt, outSize });
    }
  };
  const start = () => {
    try {
      for (let i = 0; i < count; i++) {
        const w = newHelper(options);
        workers.push(w);
        // A program ends though its helpers wait.
        w.unref?.();
        // The calls go on without it.
        whenLost(w, (e) => (why ??= e));
      }
      share();
    } catch (e) {
      why = e;
      end();
      count = 0;
    }
  };
  const end = () => {
    for (const w of workers) w.terminate();
    workers = [];
    shared = null;
  };
  /** @type {unknown} why a helper isn't there */
  let why = null;
  const isUp = () => shared !== null && Atomics.load(wake, 2) > 0;
  // The results that the host holds for the caller: where those of a part begin, and their size and 1, 0 for none.
  let kept = new Uint8Array(1 << 16);
  let keptSize = 0;
  /** @type {{ from: number, size: number }[]} */
  let parts = [];
  // The call is over. Whoever joins it late finds no number.
  const close = () => {
    parts = [];
    keptSize = 0;
    if (!open) return;
    Atomics.store(open, CALL, 0);
    over[num % SLOTS] = performance.now();
    open = null;
    if (Atomics.load(wake, 3) && outSize < 1 << 26) {
      outSize *= 4;
      share();
    }
  };
  /** @type {(entry: number, at: number, size: number, n: number) => number} */
  const begin = (entry, at, size, n) => {
    if (size > inSize) {
      while (size > inSize) inSize *= 2;
      share();
      return 0;
    }
    if (!isUp()) return 0;
    const k = (num + 1) % SLOTS;
    const from = 64 + k * slotSize();
    const a = new Int32Array(/** @type {SharedArrayBuffer} */ (shared), from, HEAD / 4);
    if (Atomics.load(a, READERS)) {
      // A helper that doesn't come back is in a job without an end. All get a new start, which a page can't do for ever.
      if (performance.now() - over[k] > 1000) {
        end();
        if (++restarts > 3) count = 0;
        else start();
      } else num++;
      return 0;
    }
    num++;
    new Uint8Array(/** @type {SharedArrayBuffer} */ (shared), from + HEAD, size).set(new Uint8Array(memory().buffer, at, size));
    const of = Math.min(n, MOST_PARTS);
    a.fill(0, STATES, STATES + of);
    a[NEXT] = of;
    a[FRONT] = -1;
    a[PARTS] = of;
    a[ITEMS] = n;
    a[SIZE] = size;
    a[ENTRY] = entry;
    Atomics.store(a, CALL, num);
    open = a;
    Atomics.store(wake, 0, num);
    Atomics.notify(wake, 0);
    return of;
  };

  // How long calls of each entry took, without helpers and with them, in the last few. `way` is the better one and `took`
  // what it took when that was found.
  /** @type {{ n: number, times: number[][], way: number, took: number }[]} */
  const rows = [];
  let row = rows[0], began = 0, how = 0;
  /** @type {(entry: number, n: number) => number} */
  const choose = (entry, n) => {
    close();
    if (count < 1) return 0;
    if (isAlways) return isUp() ? 1 : 0;
    row = rows[entry];
    if (!row || n > row.n * 2 || n * 2 < row.n) row = rows[entry] = { n, times: [[], []], way: -1, took: 0 };
    const [alone, helped] = row.times;
    how = 0;
    if (alone.length >= 3 && (row.way === 1 || middle(alone) >= WORTH)) {
      if (!shared) start();
      if (isUp()) how = helped.length < 8 ? 1 : row.way;
    }
    began = performance.now();
    return how === 1 ? 1 : 2;
  };
  const finish = () => {
    close();
    if (isAlways) return;
    const times = row.times[how];
    times.push(performance.now() - began);
    if (times.length > 8) times.shift();
    const [alone, helped] = row.times;
    if (alone.length < 3 || helped.length < 8) return;
    // The first calls with helpers are slow, so only the last five count.
    const took = [middle(alone.slice(-5)), middle(helped.slice(-5))];
    if (row.way < 0) {
      row.way = took[1] < took[0] ? 1 : 0;
      row.took = took[row.way];
    } else if (took[row.way] > row.took * 1.5 || took[row.way] * 1.5 < row.took) {
      // The work has changed, so both are timed again.
      row.way = -1;
      row.times = [[], []];
    }
  };
  /** @type {((a: number, b: number, c: number, d: number) => number | void)[]} */
  const answers = [
    begin,
    (p) => {
      const a = /** @type {Int32Array} */ (open);
      const size = Atomics.load(a, STATES + p);
      if (!size) Atomics.store(a, FRONT, p);
      return size;
    },
    (p, to) => {
      const own = parts[p];
      if (own) {
        new Uint8Array(memory().buffer).set(kept.subarray(own.from, own.from + own.size - 1), to);
        return;
      }
      const a = /** @type {Int32Array} */ (open);
      new Uint8Array(memory().buffer).set(new Uint8Array(/** @type {SharedArrayBuffer} */ (shared), a[PLACES + p], a[STATES + p] - 1), to);
    },
    finish,
  ];
  answers[8] = choose;
  answers[9] = (p, at, size) => {
    parts[p] = { from: keptSize, size: size + 1 };
    if (size <= 0) return;
    if (keptSize + size > kept.length) {
      const more = new Uint8Array((keptSize + size) * 2);
      more.set(kept.subarray(0, keptSize));
      kept = more;
    }
    kept.set(new Uint8Array(memory().buffer, at, size), keptSize);
    keptSize += size;
  };
  answers[10] = (p) => parts[p]?.size ?? (open ? Atomics.load(open, STATES + p) : 0);
  return {
    /** @type {(what: number, a: number, b: number, c: number, d: number) => number} */
    ask: (what, a, b, c, d) => answers[what](a, b, c, d) ?? 0,
    // With `always`, the program starts once its helpers are there.
    ready: async () => {
      if (!isAlways || given.count === 0) return;
      const wanted = count;
      if (count > 0) start();
      const since = performance.now();
      while (why === null && shared && Atomics.load(wake, 2) < count) {
        await new Promise((go) => setTimeout(go, 1));
        if (performance.now() - since > LONGEST_START) why = "its script doesn't call `runThreadHelper()`";
      }
      if (why === null && wanted > 0) return;
      end();
      const none = isAble && given.isAble ? "this computer has one core" : "this needs shared memory, workers and `deferStart`, and a program that gets no memory or variable from the page";
      const reason = why === null ? none : why instanceof Error ? why.message : String(why);
      throw new VlLoadError(`\`helpers.always\`: no helper can start: ${reason}`);
    },
  };
}

// ── sockets and requests, and what comes of them ─────────────────────────────

/** @typedef {{ bytesOf: (list: unknown) => Uint8Array, listOf: (bytes: Uint8Array) => unknown, opened: () => void, closed: () => void, arrived: () => void }} ToProgram */

/**
 * What a program has open at the host, such as sockets, and what came of it, which std takes by events. `arrived` is
 * called for an event, never while a row runs, `opened` for a new thing, and `closed` for one that ends without an event. `T` is what the host holds for one, and `D` is
 * what an event brings. An event is 4 times the thing's number, and its kind, below 4.
 * @template T, D
 * @param {ToProgram} to
 * @param {string} many what they are called in an error
 * @param {number} last the least kind after which nothing more comes of a thing
 * @param {(held: T) => void} end ends one
 */
function hostThings(to, many, last, end) {
  /** @type {Map<number, T>} */
  const open = new Map();
  /** @type {{ event: number, data: D }[]} */
  let events = [];
  // How many of them the turn takes: none that came of the turn itself, so that the event loop gets its time.
  let toTake = 0;
  /** @type {D | undefined} */
  let data;
  let made = 0;
  let isInRow = false;
  let isDropped = false;
  // How many things were opened by what still runs, which may be `load`: one that fails at once may say so too early.
  let fresh = 0;
  // What a turn before took is no event any more.
  const arrive = () => {
    if (events.length > 0) to.arrived();
  };
  /** @template R @param {() => R} f @returns {R} */
  const row = (f) => {
    isInRow = true;
    try {
      return f();
    } finally {
      isInRow = false;
    }
  };
  return {
    open,
    row,
    /** @param {number} id @param {number} kind @param {D} brought */
    add(id, kind, brought) {
      if (!open.has(id)) return;
      events.push({ event: id * 4 + kind, data: brought });
      if (isInRow) setTimeout(arrive, 0);
      else if (fresh === 0) arrive();
    },
    /** Gives a new thing its number, and begins it. @param {T} held @param {(id: number) => void} begin */
    make: (held, begin) =>
      row(() => {
        // std counts in `i32`, with the kind of an event beside the number.
        if (made === 2 ** 29) throw new VlLoadError(`the program has opened 536870912 ${many}, and can't open another`);
        const id = made++;
        if (isDropped) return id;
        open.set(id, held);
        to.opened();
        fresh++;
        setTimeout(() => {
          fresh--;
          arrive();
        }, 0);
        begin(id);
        return id;
      }),
    /** Forgets a thing, of which nothing more comes. @param {number} id */
    forget(id) {
      open.delete(id);
      to.closed();
    },
    /** A turn begins. */
    begin() {
      toTake = events.length;
    },
    /** Ends them all, tells nothing more of them, and opens none from now on. */
    drop() {
      isDropped = true;
      const all = [...open.values()];
      open.clear();
      events = [];
      for (const held of all) row(() => end(held));
    },
    /** Takes the next event, or gives -1. `data` has what it brought. */
    next() {
      const e = toTake > 0 ? events.shift() : undefined;
      if (!e) return -1;
      toTake--;
      data = e.data;
      if (e.event % 4 >= last) open.delete(Math.floor(e.event / 4));
      return e.event;
    },
    data: () => /** @type {D} */ (data),
  };
}

/** The page's or Node's own WebSockets, as `std:websocket` opens them by the floor's `__websocket_…__` rows. @param {ToProgram} to */
function hostSockets(to) {
  /** @typedef {{ ws: WebSocket | null, early: (string | Uint8Array)[], waiting: number, isClosing: boolean, why: string }} Held */
  const own = hostThings(to, "WebSockets", 3, (/** @type {Held} */ s) => s.ws?.close());
  const { open, row } = own;
  /** @param {number} id @param {number} kind @param {Uint8Array} [bytes] */
  const add = (id, kind, bytes = new Uint8Array(0)) => own.add(id, kind, bytes);
  /** @param {number} id @param {number} code @param {string} reason */
  const over = (id, code, reason) => {
    const s = enc.encode(reason);
    const b = new Uint8Array(s.length + 2);
    b[0] = code >> 8;
    b[1] = code & 255;
    b.set(s, 2);
    add(id, 3, b);
  };
  /** @param {number} id @param {string} url @param {Held} s */
  const begin = (id, url, s) => {
    if (typeof WebSocket === "undefined") return over(id, 1006, "this host has no WebSocket");
    try {
      s.ws = new WebSocket(url);
    } catch (e) {
      return over(id, 1006, e instanceof Error ? e.message : String(e));
    }
    const ws = s.ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      for (const m of s.early) ws.send(/** @type {any} */ (m));
      s.early = [];
      s.waiting = 0;
      add(id, 0);
    };
    ws.onmessage = (e) => (typeof e.data === "string" ? add(id, 1, enc.encode(e.data)) : add(id, 2, new Uint8Array(e.data)));
    // Node says here why a connection failed; a page doesn't.
    ws.onerror = (e) => {
      const why = /** @type {any} */ (e).message;
      if (typeof why === "string") s.why = why;
    };
    // Deno gives 0 for a connection that failed, where the standard has 1006.
    ws.onclose = (e) => {
      const code = e.code || 1006;
      over(id, code, e.reason || (code === 1006 ? s.why : ""));
    };
  };
  return {
    ...own,
    rows: {
      /** @param {unknown} url */
      __websocket_open__: (url) => {
        /** @type {Held} */
        const s = { ws: null, early: [], waiting: 0, isClosing: false, why: "" };
        return own.make(s, (id) => begin(id, utf8(false).decode(to.bytesOf(url)), s));
      },
      /** @param {number} id @param {unknown} list @param {number} isText */
      __websocket_send__: (id, list, isText) =>
        row(() => {
          const s = open.get(id);
          // One that the server has ended takes nothing more.
          if (!s?.ws || s.ws.readyState > 1) return 0;
          const b = to.bytesOf(list);
          const m = isText ? utf8(false).decode(b) : b;
          if (s.ws.readyState === 0) {
            s.early.push(m);
            s.waiting += b.length;
          } else s.ws.send(/** @type {any} */ (m));
          return 0;
        }),
      /** @param {number} id */
      __websocket_unsent__: (id) => {
        const s = open.get(id);
        if (!s?.ws || (s.ws.readyState > 1 && !s.isClosing)) return 0n;
        return BigInt(s.waiting + s.ws.bufferedAmount);
      },
      /** @param {number} id @param {number} code @param {unknown} reason */
      __websocket_close__: (id, code, reason) =>
        row(() => {
          const s = open.get(id);
          if (!s?.ws || (s.isClosing && code !== 1006)) return 0;
          const why = utf8(false).decode(to.bytesOf(reason));
          const ws = s.ws;
          s.isClosing = true;
          if (code !== 1006) {
            ws.close(code, why);
            return 0;
          }
          // What becomes of it is nobody's business any more.
          ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
          s.ws = null;
          s.waiting = 0;
          ws.close();
          over(id, code, why);
          return 0;
        }),
      __websocket_next__: () => own.next(),
      __websocket_data__: () => to.listOf(own.data()),
    },
  };
}

/** A text whose characters are the bytes `b`, as the host's headers have them. @param {Uint8Array} b */
const byteText = (b) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return s;
};
/** The same back. @param {string} s */
const textBytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Why a request failed, as far as the host says. @param {any} e @returns {string} */
const whyFailed = (e) => e?.cause?.message || e?.cause?.code || e?.message || String(e);

/** The whole body of `r`, or null as soon as more than `most` bytes have come. @param {Response} r @param {number} most */
async function bodyOf(r, most) {
  const parts = [];
  let size = 0;
  const from = r.body?.getReader();
  for (let p = await from?.read(); from && p && !p.done; p = await from.read()) {
    size += p.value.length;
    if (size > most) return null;
    parts.push(p.value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    body.set(p, at);
    at += p.length;
  }
  return body;
}

/** Requests by the page's or Node's own `fetch`, as `std:http` makes them by the floor's `__http_…__` rows. @param {ToProgram} to */
function hostRequests(to) {
  /** @typedef {{ head: Uint8Array, body: Uint8Array }} Came */
  const own = hostThings(to, "requests", 0, (/** @type {AbortController} */ stop) => stop.abort());
  const { open } = own;
  const NONE = new Uint8Array(0);
  /** @param {number} id @param {number} kind @param {Uint8Array} head @param {Uint8Array} [body] */
  const over = (id, kind, head, body = NONE) => own.add(id, kind, /** @type {Came} */ ({ head, body }));
  /** @param {number} id @param {string[]} asked @param {Uint8Array} sent @param {number} most @param {AbortController} stop */
  const begin = async (id, asked, sent, most, stop) => {
    /** @type {Request} */
    let q;
    try {
      const [method, url] = asked;
      const headers = new Headers();
      for (let k = 2; k < asked.length; k += 2) headers.append(asked[k], asked[k + 1]);
      // A `Blob`, since Node can't send a list of bytes again after a redirect.
      const body = sent.length > 0 ? new Blob([/** @type {BlobPart} */ (sent)]) : undefined;
      q = new Request(utf8(false).decode(textBytes(url)), { method, headers, body, signal: stop.signal });
      // Some hosts read files, too.
      if (!/^https?:/.test(q.url)) throw new TypeError("the address is not one of `http:` or `https:`");
    } catch (e) {
      return over(id, 1, enc.encode(whyFailed(e)));
    }
    let isAnswered = false;
    /** @type {[number, Uint8Array, Uint8Array?]} */
    let end;
    try {
      const r = await fetch(q);
      isAnswered = true;
      const lines = [String(r.status)];
      for (const [name, value] of r.headers) lines.push(name, value);
      const body = await bodyOf(r, most);
      end = body ? [0, textBytes(lines.join("\n")), body] : [3, NONE];
    } catch (e) {
      // A page's own words say neither that the server can't be reached nor that the browser withholds the answer.
      const isPage = typeof document !== "undefined" || typeof (/** @type {any} */ (globalThis).importScripts) === "function";
      end = [2, enc.encode(isPage && !isAnswered ? "" : whyFailed(e))];
    }
    // Before `over`, which runs the program.
    if (end[0] === 3) stop.abort();
    over(id, ...end);
  };
  return {
    ...own,
    rows: {
      /** @param {unknown} asked @param {unknown} sent @param {number} most */
      __http_begin__: (asked, sent, most) => {
        const stop = new AbortController();
        const lines = byteText(to.bytesOf(asked)).split("\n");
        const body = to.bytesOf(sent);
        return own.make(stop, (id) => void begin(id, lines, body, most, stop));
      },
      /** @param {number} id */
      __http_abort__: (id) =>
        own.row(() => {
          const stop = open.get(id);
          own.forget(id);
          stop?.abort();
          return 0;
        }),
      __http_next__: () => own.next(),
      __http_head__: () => to.listOf(own.data().head),
      __http_body__: () => to.listOf(own.data().body),
    },
  };
}

/**
 * The jobs that `background` of `std:thread` gives to helpers, each of which has one at a time and nothing in common with the
 * page. So they need none of its headers, and a job that is cancelled ends with its helper.
 * @param {ToProgram} to
 * @param {WebAssembly.Module} module
 * @param {() => WebAssembly.Memory} memory
 * @param {LoadOptions} options
 */
function hostJobs(to, module, memory, options) {
  /** @typedef {{ worker: any, job: number, isReady: boolean }} Helper */
  /** @typedef {{ entry: number, input: Uint8Array, by: Helper | null }} Job */
  let { most } = helpersGiven(module, options);
  /** @type {Set<Helper>} */
  const all = new Set();
  /** @type {number[]} the jobs that wait for a helper */
  let line = [];
  /** @param {Helper} h */
  const end = (h) => {
    all.delete(h);
    h.worker.terminate();
  };
  /** @type {ReturnType<typeof hostThings<Job, Uint8Array | null>>} */
  const own = hostThings(to, "jobs in the background", 0, (/** @type {Job} */ job) => {
    if (job.by) end(job.by);
  });
  const { open } = own;
  // An event of kind 0 has the result, and one of kind 1 none: then the program runs the job itself.
  /** @param {number} id @param {Uint8Array | null} result */
  const over = (id, result) => own.add(id, result ? 0 : 1, result ?? open.get(id)?.input ?? null);
  /** @param {Helper} h @param {unknown} result */
  const done = (h, result) => {
    if (!all.has(h)) return;
    if (result === "ready") {
      h.isReady = true;
      return;
    }
    const id = h.job;
    h.job = -1;
    // A program ends though its helpers wait.
    h.worker.unref?.();
    give();
    // The last, as it runs the program.
    over(id, /** @type {Uint8Array | null} */ (result));
  };
  /** @param {Helper} h */
  const lost = (h) => {
    if (!all.has(h)) return;
    end(h);
    const failed = h.job < 0 ? [] : [h.job];
    // One that never began says that none will.
    if (!h.isReady) {
      most = 0;
      failed.push(...line);
      line = [];
    }
    give();
    for (const id of failed) over(id, null);
  };
  const add = () => {
    /** @type {Helper} */
    const h = { worker: newHelper(options), job: -1, isReady: false };
    all.add(h);
    const { worker } = h;
    if (worker.on) worker.on("message", (/** @type {unknown} */ d) => done(h, d));
    else worker.onmessage = (/** @type {MessageEvent} */ e) => done(h, e.data);
    whenLost(worker, () => lost(h));
    // It looks again and again, since the word of a helper waits too while the program is busy: that time counts as one look.
    let looks = 0;
    /** @type {any} */
    const late = setInterval(() => {
      if (!h.isReady && all.has(h) && ++looks < LOOKS) return;
      clearInterval(late);
      if (!h.isReady) lost(h);
    }, LONGEST_START / LOOKS);
    late.unref?.();
    return h;
  };
  const give = () => {
    while (line.length > 0) {
      let h = [...all].find((h) => h.job < 0);
      const isNew = !h;
      if (!h) {
        if (all.size >= most) return;
        try {
          h = add();
        } catch {
          most = 0;
          const failed = line;
          line = [];
          for (const id of failed) over(id, null);
          return;
        }
      }
      const id = /** @type {number} */ (line.shift());
      const job = /** @type {Job} */ (open.get(id));
      h.job = id;
      job.by = h;
      h.worker.ref?.();
      h.worker.postMessage({ entry: job.entry, input: job.input, ...(isNew ? { module } : {}) });
    }
  };
  /** @type {((a: number, b: number, c: number) => number)[]} */
  const answers = [];
  answers[5] = (at) => {
    const bytes = own.data();
    if (bytes) new Uint8Array(memory().buffer).set(bytes, at);
    return 0;
  };
  answers[11] = (entry, at, size) => {
    if (most < 1) return 0;
    /** @type {Job} */
    const job = { entry, input: new Uint8Array(memory().buffer, at, size).slice(), by: null };
    return own.make(job, (id) => {
      line.push(id);
      give();
    }) + 1;
  };
  answers[12] = (id) =>
    own.row(() => {
      const job = open.get(id);
      own.forget(id);
      line = line.filter((x) => x !== id);
      if (job?.by?.job === id) end(job.by);
      give();
      return 0;
    });
  let came = 0;
  answers[13] = () => {
    came = own.next();
    return came < 0 ? 0 : Math.floor(came / 4) + 1;
  };
  answers[14] = () => {
    const size = own.data()?.length ?? 0;
    return came % 4 === 0 ? size : -1 - size;
  };
  return {
    ...own,
    drop() {
      own.drop();
      for (const h of all) end(h);
    },
    /** @type {(what: number, a: number, b: number, c: number) => number} */
    ask: (what, a, b, c) => answers[what](a, b, c),
  };
}

// ── load ─────────────────────────────────────────────────────────────────────

// A host-floor row's prefix and the std module it belongs to (host-floor's prefix convention), so a
// refusal names the module the program imported, not a row it never wrote (STD2.7).
const FLOOR_MODULE = { fs: "std:fs", args: "std:args", env: "std:env", proc: "std:process", io: "std:io", net: "std:net", timer: "std:timer", thread: "std:thread", websocket: "std:websocket", http: "std:http", tls: "std:http", sqlite: "std:sqlite", signature: "std:signature", library: "std:c" };
// Those that only a native program has.
const FLOOR_NATIVE = ["net", "tls", "sqlite", "signature", "library"];
const FLOOR = new RegExp(`^__(${Object.keys(FLOOR_MODULE).join("|")})_`);

/**
 * Loads a module `vl build` wrote and runs its program body.
 * @param {ArrayBuffer | ArrayBufferView} source the module's bytes
 * @param {LoadOptions} [options]
 * @returns {Promise<Loaded>}
 */
export async function load(source, options = {}) {
  const original = source instanceof Uint8Array
    ? source
    : ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);
  const abi = readAbi(original);
  const { bytes, startExport, delta } = options.deferStart === false
    ? { bytes: original, startExport: null, delta: 0 }
    : deferStart(original);
  const module = await WebAssembly.compile(/** @type {BufferSource} */ (bytes));
  const sink = options.print ?? ((/** @type {string} */ line) => console.log(line));
  const errSink = options.stderr ?? ((/** @type {string} */ line) => console.error(line));
  const trapTo = options.trap ?? ((/** @type {string} */ reason) => console.error(reason));
  // The program's output as bytes per stream (1 stdout, 2 stderr): the `write` option, else whole
  // lines to the `print` and `stderr` options, each stream decoded on its own and a partial line
  // held until its stream's next newline or the end of the program.
  const lineSinks = [sink, errSink];
  const decoders = [utf8(), utf8()];
  const pend = ["", ""];
  /** @param {number} fd @param {Uint8Array} b */
  const toLines = (fd, b) => {
    const i = fd - 1;
    const lines = (pend[i] + decoders[i].decode(b, { stream: true })).split("\n");
    pend[i] = /** @type {string} */ (lines.pop());
    for (const l of lines) lineSinks[i](l);
  };
  const write = options.write ?? toLines;
  /** @param {number} i */
  const flushPend = (i) => {
    if (options.write) return;
    const p = pend[i] + decoders[i].decode();
    pend[i] = "";
    if (p !== "") lineSinks[i](p);
  };
  // The length global back to -1, no index failed.
  const clearIndex = () => {
    const len = rawExports?.__vl_trap_length__;
    if (len instanceof WebAssembly.Global) len.value = -1;
  };
  /** @param {string} reason */
  const trapWith = (reason) => {
    clearIndex();
    flushPend(0);
    flushPend(1);
    trapTo(reason);
  };
  // The program's later calls: its `__vl_turn__` makes those that are due, called from the event loop alone, so never while
  // code of the program runs. Before it returns, and when the first timer changes, `turnIn` hears when to call it next.
  let isStarted = false;
  let isOver = false;
  // Why no export may be called now, or "". Until the start has ended a variable may have no value yet, which the
  // compiler rules out only for calls from an extern: `inExterns` counts those that run.
  let tooEarly = startExport ? "before the program's start has ended" : "";
  let inExterns = 0;
  /** @param {string} what */
  const mayUse = (what) => {
    if (inExterns === 0) throw new VlLoadError(`${what} was used ${tooEarly}`);
  };
  let nextIn = -1;
  /** @type {any} what `setTimeout` gives, which differs by host */
  let nextTurn;
  // `Loaded.ended`, which is a new promise when the program gets a timer while it has none, and what settles it.
  /** @type {Promise<void>} */
  let ended = Promise.resolve();
  /** @type {{ end: () => void, endWith: (e: unknown) => void } | null} */
  let waits = null;
  /** @param {number} ms */
  const turnIn = (ms) => {
    nextIn = ms;
    if (isStarted) setTurn();
    return 0;
  };
  const isLeft = () => nextIn >= 0 || things.some((t) => t.open.size > 0);
  const keepWaiting = () => {
    if (!waits && !isOver) ended = new Promise((end, endWith) => (waits = { end, endWith }));
  };
  const setTurn = () => {
    clearTimeout(nextTurn);
    if (isOver) return;
    if (nextIn >= 0) nextTurn = setTimeout(takeTurn, nextIn);
    if (!isLeft()) {
      // Code that runs now may make another timer.
      queueMicrotask(atRest);
      return;
    }
    keepWaiting();
  };
  // An error ends the later calls, since the program's data may be half changed.
  const takeTurn = () => {
    clearIndex();
    for (const t of things) t.begin();
    try {
      rawExports?.__vl_turn__();
    } catch (e) {
      isOver = true;
      clearTimeout(nextTurn);
      for (const t of things) t.drop();
      waits?.endWith(e);
      failed(e);
      atRest();
    } finally {
      drain();
    }
  };
  // Once nothing more is to come from the program by itself, a partial line goes out too.
  const atRest = () => {
    if (isLeft() && !isOver) return;
    waits?.end();
    waits = null;
    flushPend(0);
    flushPend(1);
  };
  // Reports an error of the top-level code or of a later call. A trap's stack offsets are into the rewritten bytes;
  // `codeOffsetDelta` maps them back.
  /** @param {unknown} e */
  const failed = (e) => {
    drain(1);
    failedIndex();
    if (e && typeof e === "object") Object.assign(e, { codeOffsetDelta: delta });
  };
  /** @type {ToProgram} */
  const toProgram = {
    bytesOf: (l) => cx.fromU8(l),
    listOf: (b) => cx.toU8(b),
    opened: () => {
      if (isStarted) keepWaiting();
    },
    // Code that runs now may make another.
    closed: () => queueMicrotask(atRest),
    arrived: takeTurn,
  };
  const sockets = hostSockets(toProgram);
  const requests = hostRequests(toProgram);
  // What the host's own rows have open: for each, what ends it.
  /** @type {Map<object, () => void>} */
  const waited = new Map();
  /** @type {{ open: Map<any, unknown>, begin: () => void, drop: () => void }[]} */
  const things = [sockets, requests, {
    open: waited,
    begin() {},
    drop() {
      for (const end of waited.values()) end();
      waited.clear();
    },
  }];
  /** @type {Record<string, Function>} */
  const thingRows = { ...sockets.rows, ...requests.rows };
  const prints = printImports(sink, trapWith, write);
  const ioWrite = ioWriteImport(write, () => ioMem());
  // `std:io`'s read: the `stdin` option's bytes (none unless given), handed out in order by both
  // modes, a line through its newline or all that is left; empty is the end. Any other fd is empty.
  const input = typeof options.stdin === "string" ? enc.encode(options.stdin) : options.stdin ?? new Uint8Array(0);
  let inputAt = 0;
  /** @param {number} fd @param {number} addr @param {number} cap */
  const ioRead = (fd, addr, cap) => {
    if (fd !== 0) return 0;
    const out = input.subarray(inputAt, Math.min(input.length, inputAt + cap));
    new Uint8Array(ioMem().buffer, addr, out.length).set(out);
    inputAt += out.length;
    return out.length;
  };
  /** @type {Record<string, any> | null} */
  let rawExports = null;
  // The module's one memory, as the loader resolved it: its export, or the `memory` option.
  const ioMem = () => {
    if (!memory) throw new VlLoadError("the module has no memory to write from");
    return memory.memory;
  };
  /** @type {ReturnType<typeof helpersFor> | null} */
  let jobs = null;
  let quietSend = false;
  /** @type {(fd: number, addr: number, len: number) => number} */
  let ioWriteBound = ioWrite;
  // The IO window (`io`) is empty whenever the host has control: what it holds goes, through the
  // module's own `__io_write__`, before any import runs and when a call into the module returns.
  // `quiet` before a trap's report: a host that would end the program on a failed send drops it.
  const drain = (quiet = 0) => {
    const g = rawExports?.__vl_io_window__;
    if (!(g instanceof WebAssembly.Global)) return;
    const base = g.value;
    if (!base) return;
    const dv = new DataView(ioMem().buffer);
    const n = dv.getInt32(base, true);
    if (n <= 0) return;
    quietSend = quiet === 1;
    try {
      ioWriteBound(dv.getInt32(base + 4, true), base + 8, n);
    } finally {
      quietSend = false;
    }
    dv.setInt32(base, 0, true);
  };
  // After a failed call: an index that failed (diagnostics.md D6.5) is the trap's reason. The
  // module leaves the index and the length it missed in two globals; a length of -1 is none.
  const failedIndex = () => {
    const at = rawExports?.__vl_trap_index__;
    const len = rawExports?.__vl_trap_length__;
    if (!(at instanceof WebAssembly.Global && len instanceof WebAssembly.Global) || len.value < 0) return;
    const reason = `index ${at.value} is out of range for length ${len.value}`;
    trapWith(reason);
  };
  /** @type {MemoryView | null} */
  let memory = null;
  /** @type {Record<string, any>} */
  const exports = {};
  /** The module's exports, for the helpers among them. */
  const helpers = () => {
    if (!rawExports) throw new VlLoadError("the module is not instantiated yet, so no text or bytes can cross; load it without `deferStart: false`");
    return rawExports;
  };
  /** Each reference handed out, with the type numbers it was handed out at. @type {WeakMap<object, Set<number>>} */
  const brand = new WeakMap();
  /** @type {ReturnType<typeof copierFor> | undefined} */
  let made;
  /** The bulk copier for `n` bytes, made at the first use. @param {number} n */
  const copier = (n) => (n < BULK_MIN ? null : (made === undefined ? (made = copierFor(helpers())) : made));
  const lives = liveObjects(abi, helpers, (kind, key, v, where) => outbound(kind, v, where, cx, key));
  const cx = {
    brand,
    shows: lives.shows,
    held: lives.held,
    /** What makes the null of each type that has it in a box, by type number. @type {(() => unknown)[]} */
    nulls: [],
    goes: abi?.goes,
    scalars: new WeakMap(),
    /** @param {Uint8Array} b */
    toU8(b) {
      const raw = helpers();
      const l = raw.__vl_u8_new__(b.length);
      for (let i = copier(b.length)?.in(b, l) ?? 0; i < b.length; i++) raw.__vl_u8_set__(l, i, b[i]);
      return l;
    },
    /** @param {string} s */
    toStr(s) {
      return helpers().__vl_str_of_u8__(cx.toU8(enc.encode(s)));
    },
    // A number that may be null is an object of the module's, which makes and reads it.
    /** @param {number} k @param {unknown} v */
    some: (k, v) => helpers()[`__vl_some_${KIND_NAMES[k]}__`](v),
    /** @param {number} k @param {unknown} v */
    value: (k, v) => helpers()[`__vl_value_${KIND_NAMES[k]}__`](v),
    /** @param {unknown} l */
    fromU8(l) {
      const raw = helpers();
      const n = raw.__vl_u8_len__(l);
      const out = new Uint8Array(n);
      for (let i = copier(n)?.out(l, out) ?? 0; i < n; i++) out[i] = raw.__vl_u8_get__(l, i);
      return out;
    },
    /** @param {unknown} s @param {string} where */
    fromStr(s, where) {
      const bytes = cx.fromU8(helpers().__vl_u8_of_str__(s));
      try {
        return utf8(true).decode(bytes);
      } catch {
        throw new VlLoadError(`${where}: the module's string is not UTF-8`);
      }
    },
  };
  /** @type {Handle} */
  const handle = {
    get memory() {
      return memory;
    },
    get exports() {
      return exports;
    },
    u8In: (b) => cx.toU8(b),
    u8Out: (l) => cx.fromU8(l),
    get quiet() {
      return quietSend;
    },
    waitFor: (end) => {
      const key = {};
      waited.set(key, end);
      toProgram.opened();
      return () => {
        if (waited.delete(key)) toProgram.arrived();
      };
    },
  };
  const supplied = typeof options.externs === "function" ? options.externs(handle) : options.externs;
  const hostImports = typeof options.imports === "function" ? options.imports(handle) : options.imports ?? {};
  const given = { ...defaultExterns, ...supplied };
  const externRows = new Map((abi?.externs ?? []).map((r) => [r.name, r]));
  const externGlobalRows = new Map((abi?.externGlobals ?? []).map((r) => [r.name, r]));
  /** @type {Record<string, Record<string, any>>} */
  const imports = { imports: {}, extern: {}, env: {} };
  const all = WebAssembly.Module.imports(module);
  for (const imp of all) {
    if (imp.module === "imports") {
      if (imp.name in prints) imports.imports[imp.name] = prints[/** @type {keyof typeof prints} */ (imp.name)];
      else if (imp.name in hostImports) imports.imports[imp.name] = hostImports[imp.name];
      // `std:io`'s rows, the floor rows with no host resource behind them: fd 1 to `print`'s
      // sink, fd 2 to `stderr` (`console.error` unless given), fd 0 from the `stdin` option.
      else if (imp.name === "__io_write__") imports.imports[imp.name] = ioWrite;
      else if (imp.name === "__io_read__") imports.imports[imp.name] = ioRead;
      else if (imp.name === "__io_terminal__") imports.imports[imp.name] = () => 0;
      else if (imp.name === "__timer_next__") imports.imports[imp.name] = turnIn;
      else if (imp.name === "__thread_jobs__") {
        const loops = (jobs = helpersFor(module, ioMem, options));
        const alone = hostJobs(toProgram, module, ioMem, options);
        things.push(alone);
        imports.imports[imp.name] = (/** @type {[number, number, number, number, number]} */ ...a) =>
          (a[0] === 5 || a[0] > 10 ? alone : loops).ask(...a);
      }
      else if (Object.hasOwn(thingRows, imp.name)) imports.imports[imp.name] = thingRows[imp.name];
      else if (FLOOR.test(imp.name)) {
        // One that only a native program has comes first, as no other advice would help.
        const row = all.find((i) => i.module === "imports" && FLOOR_NATIVE.includes(FLOOR.exec(i.name)?.[1] ?? ""));
        const prefix = FLOOR.exec((row ?? imp).name)?.[1] ?? "";
        const mod = FLOOR_MODULE[/** @type {keyof typeof FLOOR_MODULE} */ (prefix)];
        throw new VlLoadError(
          `the module imports \`${mod}\`, which this host does not provide; ${
            row ? "build it with `vl build --target=linux-x64`" : "run it with `vl run`"
          }`,
        );
      } else throw new VlLoadError(`the module imports \`${imp.name}\`, which this loader does not know`);
    } else if (imp.module === "extern") {
      const v = /** @type {Record<string, any>} */ (given)[imp.name];
      if (v === undefined) {
        throw new VlLoadError(`the module needs extern \`${imp.name}\`; pass it in \`externs\``);
      }
      if (imp.kind === "global") {
        if (!(v instanceof WebAssembly.Global)) {
          throw new VlLoadError(`extern global \`${imp.name}\` must be a WebAssembly.Global`);
        }
        const row = externGlobalRows.get(imp.name);
        if (row?.result === BOOL && v.value !== 0 && v.value !== 1) {
          throw new VlLoadError(`extern global \`${imp.name}\`: ${v.value} is not a boolean (0 or 1)`);
        }
        imports.extern[imp.name] = v;
      } else {
        const row = externRows.get(imp.name);
        imports.extern[imp.name] = row ? wrapExtern(imp.name, row, v, cx) : v;
      }
    } else if (imp.module === "env" && imp.name === "memory") {
      if (!options.memory) throw new VlLoadError("the module imports its memory; pass it as `memory`");
      imports.env.memory = options.memory;
    } else {
      throw new VlLoadError(`the module imports \`${imp.module}.${imp.name}\`, which this loader does not know`);
    }
  }
  for (const mod of [imports.imports, imports.extern]) {
    for (const [name, f] of Object.entries(mod)) {
      if (typeof f !== "function") continue;
      if (name === "__io_write__") {
        ioWriteBound = f;
        continue;
      }
      // A trap's reason streams through `__print_char__` before `__trap_flush__`; a print's line
      // follows its characters, so a failure dropped here meets the next send instead.
      const quiet = name === "__trap_flush__" || name === "__print_char__" ? 1 : 0;
      // The clocks and the entropy call nothing back, so the compiler lets them run before a variable has its value.
      const mayCallBack = mod === imports.extern && !Object.hasOwn(defaultExterns, name) ? 1 : 0;
      mod[name] = (/** @type {unknown[]} */ ...a) => {
        drain(quiet);
        inExterns += mayCallBack;
        // An index trap the import caught is over; one it lets through is still on its way.
        try {
          const r = f(...a);
          clearIndex();
          return r;
        } catch (e) {
          if (!(e instanceof WebAssembly.RuntimeError)) clearIndex();
          throw e;
        } finally {
          inExterns -= mayCallBack;
        }
      };
    }
  }
  const instance = await WebAssembly.instantiate(module, imports);
  rawExports = /** @type {Record<string, any>} */ (instance.exports);
  const raw = rawExports;
  for (let key = 1; key < (abi?.goes?.length ?? 0); key++) {
    const isNull = raw[`__vl_null${key}_is__`];
    if (!isNull) continue;
    cx.nulls[key] = raw[`__vl_null${key}_new__`];
    cx.shows[key] = (v) => (isNull(v) ? null : branded(v, cx, key));
  }
  memory = raw.memory instanceof WebAssembly.Memory
    ? memoryView(raw.memory)
    : options.memory ? memoryView(options.memory) : null;
  if (abi) {
    for (const row of abi.exports) {
      const f = raw[row.name];
      exports[row.name] = (/** @type {unknown[]} */ ...args) => {
        if (tooEarly) mayUse(`export \`${row.name}\``);
        if (args.length !== row.params.length) {
          throw new VlLoadError(`export \`${row.name}\` takes ${row.params.length} arguments, not ${args.length}`);
        }
        const ins = args.map((a, i) => inbound(row.params[i], a, `export \`${row.name}\` argument ${i}`, cx, row.keys[i], row.only[i]));
        // An extern may have caught an index trap from a raw export; it is not this call's.
        clearIndex();
        try {
          return outbound(row.result, f(...ins), `export \`${row.name}\``, cx, row.keys[row.params.length]);
        } catch (e) {
          drain(1);
          failedIndex();
          throw e;
        } finally {
          drain();
        }
      };
    }
    for (const row of abi.globals) {
      const g = raw[row.name];
      Object.defineProperty(exports, row.name, {
        enumerable: true,
        get: () => {
          if (tooEarly) mayUse(`global \`${row.name}\``);
          return outbound(row.result, g.value, `global \`${row.name}\``, cx, row.keys[0]);
        },
      });
    }
  } else {
    for (const [name, v] of Object.entries(raw)) {
      if (name !== startExport && !/^__vl_\w+__$/.test(name) && name !== "memory") exports[name] = v;
    }
  }
  await jobs?.ready();
  if (startExport) {
    try {
      raw[startExport]();
      tooEarly = "";
    } catch (e) {
      tooEarly = "after the program's start failed; load the program anew";
      isOver = true;
      for (const t of things) t.drop();
      failed(e);
      throw e;
    } finally {
      drain();
      atRest();
    }
  }
  isStarted = true;
  if (isLeft()) setTurn();
  return {
    exports,
    instance,
    memory,
    abi,
    get ended() {
      return ended;
    },
    codeOffsetDelta: delta,
  };
}

/**
 * An extern function the host supplied, wrapped so its arguments arrive as their kinds and its
 * result is checked against its kind's domain.
 * @param {string} name @param {AbiRow} row @param {any} f
 * @param {Parameters<typeof inbound>[3] & Parameters<typeof outbound>[3]} cx
 */
function wrapExtern(name, row, f, cx) {
  if (typeof f !== "function") throw new VlLoadError(`extern \`${name}\` must be a function`);
  const places = row.params.map((_, i) => `extern \`${name}\` argument ${i}`);
  const result = `extern \`${name}\` result`;
  return (/** @type {unknown[]} */ ...args) => {
    let r = f(...args.map((a, i) => outbound(row.params[i], a, places[i], cx)));
    if (row.result === VOID) return undefined;
    if ((row.result & ~OR_NULL) === BOOL && (r === 0 || r === 1)) r = r === 1;
    return inbound(row.result, r, result, cx, 0, row.only[row.params.length]);
  };
}

/**
 * A view of `memory` that is re-made when the memory grows.
 * @param {WebAssembly.Memory} memory
 * @returns {MemoryView}
 */
function memoryView(memory) {
  let view = new Uint8Array(memory.buffer);
  return {
    memory,
    u8() {
      if (view.buffer !== memory.buffer || view.byteLength !== memory.buffer.byteLength) {
        view = new Uint8Array(memory.buffer);
      }
      return view;
    },
  };
}
