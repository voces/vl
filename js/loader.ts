// Loads a module `vl build` wrote, in any JavaScript host: wires the print sinks, fills the `extern`
// namespace, keeps memory views current across growth and moves UTF-8 text in and out. The API is
// docs/guide/js-loader.md; the import ABI it provides is docs/guide/extern.md. Erasable TypeScript
// with no dependency outside this directory, so Node, Deno, Bun and bundlers take it unchanged.

import { renderF32 } from "./renderF32.ts";

/** A value an `extern` import takes: a function for `extern function`, a global for `extern let`/`const`. */
export type ExternValue = ((...args: never[]) => unknown) | WebAssembly.Global;

export type LoadOptions<X = Record<string, ExternValue>> = {
  /** One entry per declared extern; `nowMillis`, `monotonicNanos` and `entropyU64` default. */
  externs?: X;
  /** Each line `print` writes. Default `console.log`. */
  stdout?: (line: string) => void;
  /** Each line of a trap's or panic's reason. Default `console.error`. */
  stderr?: (line: string) => void;
  /** The memory a module built with `--import-memory` imports as `env.memory`. */
  memory?: WebAssembly.Memory;
};

export type Loaded<E = WebAssembly.Exports> = {
  module: WebAssembly.Module;
  instance: WebAssembly.Instance;
  exports: E;
  /** The imported or exported linear memory, or `undefined` for a module with none. */
  memory: WebAssembly.Memory | undefined;
  /** Views of the whole memory, rebuilt on read when the memory has grown. */
  readonly u8: Uint8Array;
  readonly i32: Int32Array;
  readonly f64: Float64Array;
  readonly view: DataView;
  /** Decodes `length` bytes of UTF-8 at `at`. */
  readString(at: number, length: number): string;
  /** Encodes `text` as UTF-8 at `at` and returns the byte count; throws, writing nothing, past `capacity`. */
  writeString(at: number, text: string, capacity?: number): number;
  /** A copy of `length` bytes at `at`. */
  readBytes(at: number, length: number): Uint8Array;
  writeBytes(at: number, bytes: ArrayLike<number>): void;
};

const enc = new TextEncoder();
const dec = new TextDecoder();

// The externs `vl run` provides, filled in when a module declares one and the caller does not.
const stdExterns: Record<string, ExternValue> = {
  nowMillis: () => BigInt(Date.now()),
  monotonicNanos: () => BigInt(Math.round(performance.now() * 1e6)),
  entropyU64: () => {
    const b = new BigUint64Array(1);
    crypto.getRandomValues(b);
    return BigInt.asIntN(64, b[0]);
  },
};

// The sinks under `imports`. A string arrives as UTF-8 bytes through `__print_char__` and ends at
// `__print_str_flush__` (a printed line) or `__print_err_flush__` (a trap's or panic's reason).
const printSinks = (line: (s: string) => void, err: (s: string) => void): Record<string, ExternValue> => {
  let bytes = new Uint8Array(64);
  let n = 0;
  const take = () => {
    const s = dec.decode(bytes.subarray(0, n));
    n = 0;
    return s;
  };
  return {
    __print_i32__: (v: number) => line(String(v)),
    __print_i64__: (v: bigint) => line(v.toString()),
    __print_f32__: (v: number) => line(renderF32(v)),
    __print_f64__: (v: number) => line(String(v)),
    __print_bool__: (v: number) => line(v ? "true" : "false"),
    __print_char__: (b: number) => {
      if (n === bytes.length) {
        const grown = new Uint8Array(n * 2);
        grown.set(bytes);
        bytes = grown;
      }
      bytes[n++] = b;
    },
    __print_str_flush__: () => line(take()),
    __print_err_flush__: () => err(take()),
  };
};

/**
 * Compiles and instantiates `source`. The program's top level runs during the call, so its output
 * reaches `stdout` first and a trap there rejects. A declared import nobody provides rejects with
 * one `LinkError` naming every such import.
 */
export const instantiate = async <E = WebAssembly.Exports, X = Record<string, ExternValue>>(
  source: BufferSource | WebAssembly.Module,
  options: LoadOptions<X> = {},
): Promise<Loaded<E>> => {
  const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source);
  const user = (options.externs ?? {}) as Record<string, ExternValue>;
  const sinks = printSinks(options.stdout ?? ((s) => console.log(s)), options.stderr ?? ((s) => console.error(s)));
  const provided: Record<string, Record<string, ExternValue>> = {};
  const missing: string[] = [];
  for (const { module: ns, name } of WebAssembly.Module.imports(module)) {
    const value = ns === "imports"
      ? sinks[name]
      : ns === "extern"
      ? (Object.hasOwn(user, name) ? user[name] : stdExterns[name])
      : ns === "env" && name === "memory"
      ? options.memory
      : undefined;
    if (value === undefined) missing.push(`${ns}.${name}`);
    else (provided[ns] ??= {})[name] = value as ExternValue;
  }
  if (missing.length > 0) {
    throw new WebAssembly.LinkError(`the module imports what was not provided: ${missing.join(", ")}`);
  }
  const instance = await WebAssembly.instantiate(module, provided as WebAssembly.Imports);
  const exp = instance.exports;
  const memory = exp.memory instanceof WebAssembly.Memory ? exp.memory : options.memory;

  let buf: ArrayBuffer | undefined;
  let u8 = new Uint8Array(0), i32 = new Int32Array(0), f64 = new Float64Array(0);
  let view = new DataView(new ArrayBuffer(0));
  // A grown memory detaches its old buffer; every view is rebuilt from the current one.
  const fresh = () => {
    if (memory === undefined) throw new Error("the module exports no memory");
    if (memory.buffer !== buf) {
      buf = memory.buffer;
      u8 = new Uint8Array(buf);
      i32 = new Int32Array(buf);
      f64 = new Float64Array(buf);
      view = new DataView(buf);
    }
  };
  return {
    module,
    instance,
    exports: exp as E,
    memory,
    get u8() {
      fresh();
      return u8;
    },
    get i32() {
      fresh();
      return i32;
    },
    get f64() {
      fresh();
      return f64;
    },
    get view() {
      fresh();
      return view;
    },
    readString(at, length) {
      fresh();
      if (at < 0 || length < 0 || at + length > u8.length) {
        throw new RangeError(`${length} bytes at ${at} are outside the ${u8.length}-byte memory`);
      }
      return dec.decode(u8.subarray(at, at + length));
    },
    writeString(at, text, capacity) {
      const bytes = enc.encode(text);
      if (capacity !== undefined && bytes.length > capacity) {
        throw new RangeError(`${bytes.length} bytes of UTF-8 do not fit in ${capacity}`);
      }
      fresh();
      u8.set(bytes, at);
      return bytes.length;
    },
    readBytes(at, length) {
      fresh();
      return u8.slice(at, at + length);
    },
    writeBytes(at, bytes) {
      fresh();
      u8.set(bytes, at);
    },
  };
};
