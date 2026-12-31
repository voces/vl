// The JS loader (`runtime/loader.js`) over the `vl-abi` section a built module carries
// (docs/architecture/js-embed.md). TypeScript, not VL: it tests the loader's JS API,
// which a VL program cannot call.
//
//   1. Every crossing kind both ways, at the default build and at -O3 (whose closed world
//      assumes the module allocated every GC value it is handed).
//   2. Each value outside its kind, refused by name.
//   3. The program body runs after instantiation, so an extern it calls can read `memory`.
//   4. A module with no section loads raw; an unknown generation is refused; a foreign opaque
//      value is refused; the memory view follows growth.
//   5. The default externs are the native host's registry.
//   6. `std:io`'s writes on the line sinks: call order, partial lines, flush on return and throw.
//   7. `std:io`'s reads from the `stdin` option: lines then the rest in order, bytes kept, and
//      the end of input when it is not given.
//      A module without the bulk helpers crosses the same values, a byte a call.
//   8. A leading byte order mark is kept in every text the loader decodes.
//
// @test-timing native

import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { defaultExterns, load, printImports, VlLoadError } from "../../runtime/loader.js";
import { assertEq, binaryen, build, ROOT, SKIP } from "./support/vl.ts";

const KINDS = `
export function add(a: i32, b: i32): i32 { return a + b }
export function wide(a: i64): i64 { return a * 2 }
export function half(a: f64): f64 { return a / 2.0 }
export function narrow(a: f32): f32 { return a }
export function not(b: boolean): boolean { return !b }
export function isPos(x: i32) { return x > 0 }
export function shout(s: string): string { return s + "!" }
export function len(s: string): i32 { return s.length }
export function rev(b: u8[]): u8[] {
  const out: u8[] = []
  let i = b.length - 1
  while i >= 0 {
    out.push(b[i])
    i = i - 1
  }
  return out
}
export function next(b: u8) { return b + 1 }
export function same(b: i8, w: i16) { return if b == 0 { w } else { b } }
export function first(s: string) { return s[0] }
export const top: u16 = 65535
export function plus(a: u32, b: u32): u32 { return a + b }
export function less(a: u64): u64 { return a - 1 }
export const all: u64 = 0xFFFFFFFFFFFFFFFF
type Box = { v: i32 }
export function box(v: i32): Box { return { v: v } }
export function unbox(b: Box): i32 { return b.v }
export let flag = true
print("loaded")
`;

const refused = async (what: string, f: () => unknown, has: string) => {
  try {
    await f();
  } catch (e) {
    if (!(e instanceof VlLoadError) || !e.message.includes(has)) {
      throw new Error(`${what}: want a VlLoadError naming \`${has}\`, got ${e}`);
    }
    return;
  }
  throw new Error(`${what}: want a VlLoadError naming \`${has}\`, got no error`);
};

const WASM_OPT = binaryen("wasm-opt");
if (WASM_OPT) process.env.VL_WASM_OPT ??= WASM_OPT;
for (const flags of [[], ...(WASM_OPT ? [["-O3"]] : [])]) {
  test(`loader: every crossing kind both ways ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const lines: string[] = [];
    const vl = await load(build(KINDS, flags), { print: (l) => lines.push(l) });
    const x = vl.exports;
    assertEq(lines, ["loaded"], "the program body printed");
    assertEq(x.add(2, 3), 5, "i32");
    assertEq(x.wide(21n), 42n, "i64");
    assertEq(x.half(3), 1.5, "f64");
    assertEq(x.narrow(0.5), 0.5, "f32");
    assertEq([x.next(255), x.same(-128, 0), x.same(0, -32768), x.first("a"), x.top], [256, -128, -32768, 97, 65535], "small integers");
    assertEq([x.plus(4294967295, 0), x.plus(2 ** 31, 0), x.plus(4294967295, 2)], [4294967295, 2 ** 31, 1], "u32 both ways");
    assertEq([x.less(2n ** 64n - 1n), x.less(0n), x.all], [2n ** 64n - 2n, 2n ** 64n - 1n, 2n ** 64n - 1n], "u64 both ways");
    assertEq(x.not(false), true, "boolean both ways");
    assertEq(x.isPos(3), true, "an inferred boolean result");
    assertEq(x.shout("héllo"), "héllo!", "string both ways");
    assertEq(x.len("héllo"), 6, "a string's UTF-8 length");
    assertEq([...x.rev(Uint8Array.of(1, 2, 3))], [3, 2, 1], "u8[] both ways");
    assertEq(x.unbox(x.box(7)), 7, "an opaque reference round trip");
    assertEq(x.flag, true, "an exported boolean global");
    // A long list crosses in bulk, a page of eight-byte words at a time, and its last bytes singly.
    for (const n of [0, 1, 63, 64, 65, 71, 72, 65535, 65536, 65537, 65543, 65544, 131073]) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 7 + (i >> 8)) & 255);
      if (Buffer.compare(x.rev(b), b.toReversed())) throw new Error(`u8[] of ${n} bytes both ways`);
    }
    const long = "héllo 🚀 漢字 ".repeat(9000);
    assertEq(x.shout(long) === long + "!", true, "a long string both ways");
  });
}

test("loader: a module without the word helpers crosses a long list a byte a call", { skip: SKIP }, async () => {
  const bytes = Buffer.from(build(KINDS));
  const at = bytes.indexOf("__vl_u8_load8__");
  if (at < 0) throw new Error("CONTROL: the module exports no `__vl_u8_load8__`");
  bytes.write("__xx", at);
  const x = (await load(bytes, { print: () => {} })).exports;
  const b = Uint8Array.from({ length: 1000 }, (_, i) => i & 255);
  assertEq(Buffer.compare(x.rev(b), b.toReversed()), 0, "u8[] both ways");
});

test("loader: a value outside its kind is refused by name", { skip: SKIP }, async () => {
  const x = (await load(build(KINDS), { print: () => {} })).exports;
  await refused("i32 1.5", () => x.add(1.5, 1), "export `add` argument 0");
  await refused("i32 2^31", () => x.add(2 ** 31, 1), "export `add` argument 0");
  await refused("u8 256", () => x.next(256), "256 is not a u8");
  await refused("i8 -129", () => x.same(-129, 0), "-129 is not a i8");
  await refused("i16 0.5", () => x.same(0, 0.5), "export `same` argument 1");
  await refused("u32 -1", () => x.plus(0, -1), "export `plus` argument 1");
  await refused("u32 2^32", () => x.plus(2 ** 32, 0), "export `plus` argument 0");
  await refused("u64 -1", () => x.less(-1n), "export `less` argument 0");
  await refused("u64 2^64", () => x.less(2n ** 64n), "export `less` argument 0");
  await refused("i64 number", () => x.wide(1), "export `wide` argument 0");
  await refused("i64 2^63", () => x.wide(2n ** 63n), "export `wide` argument 0");
  await refused("boolean 1", () => x.not(1), "export `not` argument 0");
  await refused("lone surrogate", () => x.shout("\ud800"), "lone surrogate");
  await refused("u8[] array", () => x.rev([1]), "export `rev` argument 0");
  await refused("foreign object", () => x.unbox({ v: 1 }), "not one this instance handed out");
  const other = (await load(build(KINDS), { print: () => {} })).exports;
  await refused("another instance's value", () => x.unbox(other.box(1)), "not one this instance handed out");
  await refused("arity", () => x.add(1), "takes 2 arguments");
});

test("loader: a type the module holds as a scalar but that is not one crosses as a token", { skip: SKIP }, async () => {
  const x = (await load(build(`
export function isNull(b: boolean | null): boolean { return b == null }
export function nul(f: boolean): boolean | null {
  if f { return null }
  return true
}
export function lit(s: "a" | "b"): string { return s }
export function pick(f: boolean): "a" | "b" {
  if f { return "a" }
  return "b"
}
export function idb<T>(x: T): T { return x }
print(idb(true))
export function lit3(): "a" | "b" | "c" { return "c" }
function inc(x: i32): i32 { return x + 1 }
function dbl(x: i32): i32 { return x * 2 }
export function mk(f: boolean) {
  if f { return inc }
  return dbl
}
export function same(f: (x: i32) => i32): i32 { return f(1) }
`), { print: () => {} })).exports;
  assertEq([x.isNull(x.nul(true)), x.isNull(x.nul(false))], [true, false], "boolean | null round trip");
  assertEq(x.lit(x.pick(false)), "b", "a literal union round trip");
  assertEq(x.idb(true), true, "a generic export typed at its instance");
  assertEq(x.isNull(null), true, "a raw null for boolean | null");
  await refused("a raw number for a literal union", () => x.lit(2), "export `lit` argument 0");
  await refused("a boolean | null token for a literal union", () => x.lit(x.nul(true)), "export `lit` argument 0");
  await refused("a wider literal union's token", () => x.lit(x.lit3()), "export `lit` argument 0");
  await refused("a literal-union token for boolean | null", () => x.isNull(x.pick(true)), "export `isNull` argument 0");
});

test("loader: a literal text goes back in, and one that raw JavaScript made equals the program's own", { skip: SKIP }, async () => {
  const { exports: x, instance } = await load(build(`
type K = "a" | "b"
export function first(): K { return "a" }
export function isB(k: K): boolean { return k == "b" }
export function flip(k: K): K { return if k == "b" { "a" } else { "b" } }
export function word(s: string): string { return s }
`));
  const b = x.flip(x.first());
  assertEq([x.isB(b), x.isB(x.flip(b))], [true, false], "what the module handed out");
  const raw = instance.exports as Record<string, (...a: unknown[]) => unknown>;
  const text = (c: number) => {
    const bytes = raw.__vl_u8_new__(1);
    raw.__vl_u8_set__(bytes, 0, c);
    return raw.__vl_str_of_u8__(bytes);
  };
  assertEq([raw.isB(text(98)), raw.isB(text(97))], [1, 0], "a text of its own");
});

test("loader: externs are checked, defaulted and run after the instance exists", { skip: SKIP }, async () => {
  const src = `
import { Buffer, Buf } from "std:buffer"
extern function seen(base: i32, n: i32): void
extern function ok(): boolean
const io: Buf = Buffer(16)
io.storeBytes(0, "hey".bytes())
seen(io.base, 3)
print(ok())
`;
  const bytes = build(src);
  await refused("a missing extern", () => load(bytes, { print: () => {}, externs: { ok: () => true } }), "`seen`");
  let got = "";
  const lines: string[] = [];
  await load(bytes, {
    print: (l) => lines.push(l),
    externs: (vl) => ({
      seen: (base: number, n: number) => {
        got = new TextDecoder().decode(vl.memory!.u8().subarray(base, base + n));
      },
      ok: () => true,
    }),
  });
  assertEq(got, "hey", "an extern called by the program body read memory");
  assertEq(lines, ["true"], "a boolean extern result");
  await refused(
    "a bad extern result",
    () => load(bytes, { print: () => {}, externs: { seen: () => {}, ok: () => 7 } }),
    "extern `ok` result",
  );
});

test("loader: a host passes the floor rows it implements, and crosses u8[] through the handle", { skip: SKIP }, async () => {
  const bytes = build(`
import { programArgs } from "std:args"
const a = programArgs()
if a is string[] { print(a[0] + a[1]) }
`);
  await refused("the floor without a host", () => load(bytes, { print: () => {} }), "`std:args`");
  const lines: string[] = [];
  await load(bytes, {
    print: (l) => lines.push(l),
    imports: (vl) => ({
      __args_count__: () => 2,
      __fs_errno__: () => 0,
      __args_get__: (i: number) => vl.u8In(new TextEncoder().encode(i === 0 ? "hé" : "!")),
    }),
  });
  assertEq(lines, ["hé!"], "two arguments built through the module's own helpers");
});

test("loader: a leading byte order mark is kept in a line, a trap's reason and a returned string", { skip: SKIP }, async () => {
  const bytes = build(`
import { stderr, writeLine } from "std:io"
export function marked(s: string): string { return "\\u{feff}" + s }
print("\\u{feff}a")
stderr.writeLine("\\u{feff}b")
`);
  const lines: string[] = [];
  const push = (l: string) => lines.push(l);
  const vl = await load(bytes, { print: push, stderr: push });
  lines.push(vl.exports.marked("\u{feff}c"));
  const by = printImports(push, push);
  for (const flush of ["__print_str_flush__", "__trap_flush__"]) {
    for (const b of new TextEncoder().encode("\u{feff}d")) by.__print_char__(b);
    by[flush]();
  }
  assertEq(
    lines,
    ["\u{feff}a", "\u{feff}b", "\u{feff}\u{feff}c", "\u{feff}d", "\u{feff}d"],
    "each text as the program wrote it",
  );
});

test("loader: entropyU64 never hands out a word twice across its pool's refills", () => {
  const words = Array.from({ length: 5000 }, () => defaultExterns.entropyU64());
  assertEq(new Set(words).size, words.length, "distinct words");
  assertEq(words.some((w) => w < 0n) && words.some((w) => w > 0n), true, "the whole i64 range");
});

test("loader: std:io reads the `stdin` option in order, keeps its bytes, and is at its end without it", { skip: SKIP }, async () => {
  const bytes = build(`
import { readAll, readLine, stdin, stdout } from "std:io"
const a = stdin.readLine()
print(a ?? "null")
const b = stdin.readLine()
if b is string { print(b.length) } else { print("null") }
const rest = stdin.readAll()
print(rest.length)
print(stdin.readLine() == null)
print(stdout.readAll() == "")
`);
  const lines: string[] = [];
  await load(bytes, { print: (l) => lines.push(l), stdin: "one\r\ntwo\nthree\nfour" });
  assertEq(lines, ["one", "3", "10", "true", "true"], "readLine strips \\n and \\r\\n, then readAll takes the rest");
  lines.length = 0;
  await load(bytes, { print: (l) => lines.push(l), stdin: Uint8Array.of(0x41, 0x0a, 0xff, 0xfe, 0x0a, 0x42) });
  assertEq(lines, ["A", "2", "1", "true", "true"], "a Uint8Array is read as bytes, ill-formed ones kept");
  lines.length = 0;
  await load(bytes, { print: (l) => lines.push(l) });
  assertEq(lines, ["null", "null", "0", "true", "true"], "no `stdin` is the end of input");
});

test("loader: std:io is the one floor row the loader serves itself, on line sinks per stream", { skip: SKIP }, async () => {
  const bytes = build(`
import { stderr, stdout, write, writeLine } from "std:io"
stdout.write("a")
stdout.write(1)
print("b")
stdout.write("c")
stderr.write("err ")
stderr.writeLine("é")
stdout.writeLine("d")
stderr.write("e")
stdout.write("tail")
`);
  const events: string[] = [];
  await load(bytes, { print: (l) => events.push("out:" + l), stderr: (l) => events.push("err:" + l) });
  assertEq(
    events,
    ["out:a1b", "err:err é", "out:cd", "out:tail", "err:e"],
    "each stream's partial line waits for that stream's newline, and the start's return flushes both",
  );
  const errs: string[] = [];
  const orig = console.error;
  console.error = (l: string) => errs.push(l);
  try {
    await load(build(`
import { stderr, writeLine } from "std:io"
stderr.writeLine("to console.error")
`), { print: () => {} });
  } finally {
    console.error = orig;
  }
  assertEq(errs, ["to console.error"], "stderr defaults to console.error");
});

test("loader: the write option gets each stream's bytes as written, in call order", { skip: SKIP }, async () => {
  const bytes = build(`
import { decodeUtf8Unchecked } from "std:bytes"
import { stderr, stdout, write, writeLine } from "std:io"
const b: u8[] = [65, 255]
stdout.write("a")
stderr.writeLine("E")
print(decodeUtf8Unchecked(b, 0, 2))
stdout.writeLine("c")
`);
  const got: string[] = [];
  await load(bytes, { write: (fd: number, b: Uint8Array) => got.push(fd + ":" + Array.from(b).join(",")) });
  assertEq(
    got,
    ["1:97", "2:69,10", "1:65,255,10", "1:99,10"],
    "stdout's held bytes go before stderr's, and a print's string arrives as its own bytes",
  );
});

test("loader: a std:io partial line is flushed before a trap's reason and when the start throws", { skip: SKIP }, async () => {
  const bytes = build(`
import { stderr, stdout, write } from "std:io"
const xs: i32[] = [1]
stdout.write("partial")
stderr.write("half")
let k = 3
print(xs[k])
`);
  const events: string[] = [];
  let threw = false;
  try {
    await load(bytes, {
      print: (l) => events.push("out:" + l),
      stderr: (l) => events.push("err:" + l),
      trap: (r) => events.push("trap:" + r),
    });
  } catch {
    threw = true;
  }
  assertEq(threw, true, "the out-of-bounds read traps");
  assertEq(events, ["out:partial", "err:half", "trap:index 3 is out of range for length 1"], "both pending lines are emitted when the start throws");
  events.length = 0;
  await load(build(`
import { panic } from "std:panic"
import { stdout, write } from "std:io"
stdout.write("partial")
panic("boom")
`), { print: (l) => events.push("out:" + l), trap: (r) => events.push("trap:" + r) }).catch(() => {});
  assertEq(events.length, 2, "a panic's reason follows the pending line: " + events.join(" | "));
  assertEq(events[0], "out:partial", "the pending stdout line comes before the reason");
});

test("loader: no section loads raw; an unknown generation is refused; memory follows growth", { skip: SKIP }, async () => {
  const bytes = build(`export function f(x: i32): i32 { return x + 1 }`);
  const stripped = stripCustom(bytes, "vl-abi");
  const raw = await load(stripped, { print: () => {} });
  assertEq(raw.abi, null, "no section");
  assertEq(raw.exports.f(1), 2, "a raw export");
  const future = bumpGeneration(bytes);
  await refused("generation 2", () => load(future), "vl-abi generation is 2");
  const mem = await load(build(`
import { Buffer } from "std:buffer"
export function grow(): i32 { return Buffer(200000).base }
`), { print: () => {} });
  const before = mem.memory!.u8().byteLength;
  mem.exports.grow();
  if (mem.memory!.u8().byteLength <= before) throw new Error(`want the view to follow growth past ${before}`);
});

/** `b` without its custom section `name`. */
function stripCustom(b: Uint8Array, name: string): Uint8Array {
  const out: number[] = [...b.subarray(0, 8)];
  let p = 8;
  while (p < b.length) {
    const start = p++;
    let size = 0, shift = 0, byte;
    do {
      byte = b[p++];
      size |= (byte & 0x7f) << shift;
      shift += 7;
    } while (byte & 0x80);
    const end = p + size;
    const n = b[p];
    const isIt = b[start] === 0 && new TextDecoder().decode(b.subarray(p + 1, p + 1 + n)) === name;
    if (!isIt) out.push(...b.subarray(start, end));
    p = end;
  }
  return Uint8Array.from(out);
}

/** `b` with its `vl-abi` generation byte set to 2. */
function bumpGeneration(b: Uint8Array): Uint8Array {
  const out = Uint8Array.from(b);
  const tag = new TextEncoder().encode("\x06vl-abi");
  for (let i = 0; i + tag.length < out.length; i++) {
    if (tag.every((t, k) => out[i + k] === t)) {
      out[i + tag.length] = 2;
      return out;
    }
  }
  throw new Error("want a vl-abi section");
}

test("loader: the default externs are the native host's `EXTERN_FNS`", () => {
  const src = readFileSync(join(ROOT, "scripts/vl-host/src/main.rs"), "utf8");
  const m = /const EXTERN_FNS: &\[&str\] = &\[([^\]]*)\]/.exec(src);
  if (!m) throw new Error("want `EXTERN_FNS` in scripts/vl-host/src/main.rs");
  const native = [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1]).sort();
  assertEq(Object.keys(defaultExterns).sort(), native, "the loader's defaults vs EXTERN_FNS");
});

test("loader: a failed list index reaches the `trap` sink once, and a later trap has no index", { skip: SKIP }, async () => {
  for (const flags of [[], ...(WASM_OPT ? [["-O3"]] : [])]) {
    const bytes = build(
      `const xs = [1, 2]
export function at(i: i32): i32 { return xs[i] }
extern function swallow(i: i32): i32
export function nest(i: i32): i32 { return swallow(i) ~/ (i - i) }
export function div(a: i32, b: i32): i32 { return a ~/ b }
`,
      flags,
    );
    const said: string[] = [];
    let raw: Record<string, (i: number) => number> = {};
    const swallow = (i: number) => {
      try {
        return raw.at(i);
      } catch {
        return 1;
      }
    };
    const { exports, instance } = await load(bytes, { trap: (r: string) => said.push(r), externs: { swallow } });
    const throws = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof WebAssembly.RuntimeError;
      }
      return false;
    };
    assertEq(throws(() => exports.at(5)), true, "the index traps");
    assertEq(throws(() => exports.div(1, 0)), true, "the division traps");
    assertEq(exports.at(1), 2, "the instance still answers");
    assertEq(said, ["index 5 is out of range for length 2"], "the reasons");
    assertEq(Object.keys(exports).some((n) => n.startsWith("__vl_")), false, "the globals stay hidden");
    raw = instance.exports as typeof raw;
    assertEq(throws(() => raw.at(9)), true, "a raw call traps past the loader");
    assertEq(throws(() => exports.div(1, 0)), true, "the division traps");
    assertEq(said.length, 1, "the raw call's index is not the division's reason");
    assertEq(throws(() => exports.nest(9)), true, "the division after a caught index traps");
    assertEq(said.length, 1, "nor is one an extern caught during the call");
  }
});
