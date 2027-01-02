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
//   9. A string and a `u8[]` cross an extern both ways as copies, and a wrong answer is refused.
//  10. A number of each width, a choice of written values, and each of these beside null cross exports and externs.
//
// @test-timing native

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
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
export function seen(b: readonly u8[]): readonly u8[] { return b }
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
    assertEq([...x.seen(Uint8Array.of(1, 2))], [1, 2], "readonly u8[] both ways");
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
export function mix(f: boolean): "a" | 1 { return if f { "a" } else { 1 } }
export function isA(v: "a" | 1): boolean { return v == "a" }
export function wide(): "a" | 1 | 2 { return 2 }
export function idb<T>(x: T): T { return x }
print(idb(true))
function inc(x: i32): i32 { return x + 1 }
function dbl(x: i32): i32 { return x * 2 }
export function mk(f: boolean) {
  if f { return inc }
  return dbl
}
export function same(f: (x: i32) => i32): i32 { return f(1) }
`), { print: () => {} })).exports;
  assertEq([x.isA(x.mix(true)), x.isA(x.mix(false))], [true, false], "a mixed choice round trip");
  assertEq(x.idb(true), true, "a generic export typed at its instance");
  await refused("a raw value for a mixed choice", () => x.isA("a"), "export `isA` argument 0");
  await refused("a wider mixed choice's token", () => x.isA(x.wide()), "export `isA` argument 0");
  await refused("a function's token for a mixed choice", () => x.isA(x.mk(true)), "export `isA` argument 0");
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

test("loader: an export is refused before the start has ended and after it failed, but not in an extern", { skip: SKIP }, async () => {
  const src = `
import { panic } from "std:panic"
extern function ask(): i32
function made(n: i32): i32[] {
  if n > 0 { panic("no") }
  return [1]
}
let early: i32[] = [7, 8]
export function size(): i32 { return early.length }
export let top = 3
const got = ask()
print("line")
let late: i32[] = made(got)
late.push(got)
`;
  const said = (f: () => unknown) => {
    try {
      return f();
    } catch (e) {
      return e instanceof VlLoadError ? e.message : "other: " + e;
    }
  };
  for (const flags of [[], ["-O"]]) {
    // deno-lint-ignore no-explicit-any
    let h: any;
    const seen: unknown[] = [];
    const use = () => {
      seen.push(said(() => h.exports.size()), said(() => h.exports.top));
      return 2;
    };
    let ended = "loaded";
    try {
      await load(build(src, flags), { imports: (x) => (h = x, {}), externs: { ask: use }, print: use, trap: () => {} });
    } catch {
      ended = "failed";
    }
    assertEq(ended, "failed", "the start");
    use();
    const early = "was used before the program's start has ended";
    const failed = "was used after the program's start failed; load the program anew";
    assertEq(seen, [2, 3, `export \`size\` ${early}`, `global \`top\` ${early}`, `export \`size\` ${failed}`, `global \`top\` ${failed}`], "each use");
  }
});

test("loader: no section loads raw; an unknown generation is refused; memory follows growth", { skip: SKIP }, async () => {
  const bytes = build(`export function f(x: i32): i32 { return x + 1 }`);
  const stripped = stripCustom(bytes, "vl-abi");
  const raw = await load(stripped, { print: () => {} });
  assertEq(raw.abi, null, "no section");
  assertEq(raw.exports.f(1), 2, "a raw export");
  assertEq(generationOf(bytes), 1, "a file with no text in an extern keeps the first generation");
  assertEq(generationOf(build(`export function f(x: i32 | null): i32 | null { return x }`)), 2, "one with null beside a number doesn't");
  const future = Uint8Array.from(bytes);
  future[generationAt(future)] = 3;
  await refused("generation 3", () => load(future), "update `@voces/vl-runtime` (vl-abi generation 3; this loader reads 1 to 2)");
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

/** Where `b` has its `vl-abi` generation byte. */
function generationAt(b: Uint8Array): number {
  const at = Buffer.from(b).indexOf("\x06vl-abi");
  if (at < 0) throw new Error("want a vl-abi section");
  return at + 7;
}

const generationOf = (b: Uint8Array): number => b[generationAt(b)];

const TEXT_EXTERNS = `
import { decodeUtf8Unchecked } from "std:bytes"
extern function ask(question: string): string
extern function save(name: string, data: u8[], on: boolean): boolean
extern function flip(data: readonly u8[]): readonly u8[]
extern function say(s: string): void
const own: u8[] = [1, 2, 255]
const fixed: readonly u8[] = [5, 6]
print(ask("Näme?") + "!")
print(save("a.bin", own, true))
print(own.length + own[0])
print(["a", "b"].map(ask).join(","))
const first = flip([1, 2, 3])
const second = flip([4])
print(first[0] * 10 + second[0])
function views(held: { data: readonly u8[] }): i32 {
  const by = flip
  return flip(fixed).length + by(fixed).length + flip(held.data).length
}
print(views({ data: own }))
export function again(q: string): string { return ask(q) }
export function bytes(b: u8[]): u8[] {
  const out: u8[] = []
  for x in flip(b) { out.push(x) }
  return out
}
export function broken() { say(decodeUtf8Unchecked([65, 255], 0, 2)) }
`;

for (const flags of [[], ...(WASM_OPT ? [["-O"], ["-O3"]] : [])]) {
  test(`loader: strings and bytes cross an extern both ways, as copies ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const bytes = build(TEXT_EXTERNS, flags);
    assertEq(generationOf(bytes), 2, "a loader that would pass raw references refuses the file");
    const lines: string[] = [];
    const saved: unknown[] = [];
    // One array for every answer: the program keeps a copy of each.
    const shared = new Uint8Array(1);
    let answer: (q: string) => unknown = (q) => q.toUpperCase();
    const vl = await load(bytes, {
      print: (l) => lines.push(l),
      externs: {
        ask: (q: string) => answer(q),
        save: (name: string, data: Uint8Array, on: boolean) => {
          saved.push(name, [...data], on);
          data[0] = 9;
          return true;
        },
        flip: (data: Uint8Array) => {
          if (data.length > 3) return data.toReversed();
          shared[0] = data.length;
          return shared;
        },
        say: () => {},
      },
    });
    assertEq(saved, ["a.bin", [1, 2, 255], true], "what the host was given");
    assertEq(lines, ["NÄME?!", "true", "4", "A,B", "31", "3"], "what the program was given");
    const long = "héllo 🚀 漢字 ".repeat(9000);
    for (const s of ["", "\u{feff}a", "a\0b", long]) assertEq(vl.exports.again(s) === s.toUpperCase(), true, "a string both ways");
    const list = Uint8Array.from({ length: 65543 }, (_, i) => (i * 7) & 255);
    assertEq(Buffer.compare(vl.exports.bytes(list), list.toReversed()), 0, "a long list both ways");
    answer = (q) => (q.length > 3 ? "end" : vl.exports.again(q + "a") + q);
    assertEq(vl.exports.again("a"), "endaaaaaa", "an extern that calls back");
    for (const [v, has] of [
      [undefined, "undefined is not a string"],
      [null, "null is not a string"],
      [5, "5 is not a string"],
      [Object.create(null), "an object is not a string"],
      [Promise.resolve("a"), "[object Promise] is not a string"],
      ["\ud83d", "lone surrogate"],
    ] as const) {
      answer = () => v;
      await refused(has, () => vl.exports.again("a"), "extern `ask` result: ");
      await refused(has, () => vl.exports.again("a"), has);
    }
    await refused("bytes that are not UTF-8", () => vl.exports.broken(), "extern `say` argument 0: the module's string is not UTF-8");
  });
}

/** For each type, its name in the program, a value, and values that don't fit it. */
const ALONE: [string, unknown[], unknown[]][] = [
  ["i8", [-128, 127], [128, 0.5, "1"]],
  ["u8", [0, 255], [256, -1]],
  ["i16", [-32768, 32767], [32768]],
  ["u16", [0, 65535], [65536, 1n]],
  ["i32", [-(2 ** 31), 7], [2 ** 31]],
  ["u32", [0, 2 ** 32 - 1], [-1, 2 ** 32]],
  ["i64", [-(2n ** 63n), 7n], [7, 2n ** 63n]],
  ["u64", [0n, 2n ** 64n - 1n], [-1n, 1]],
  ["f32", [0.5, -Infinity], ["1", 1n]],
  ["f64", [0.1, NaN], [true]],
  ["boolean", [true, false], ["true"]],
  ["string", ["", "hé"], [5, new Uint8Array(1)]],
  ["u8[]", [Uint8Array.of(), Uint8Array.of(1, 255)], ["a", [1]]],
  ["Byte", [200], [256]],
  ["Color", ["red", "blue"], ["green", 0]],
  ["1 | 2 | 300", [1, 300], [3, "1", 1n]],
  ["5000000000 | 6000000000", [5000000000n], [5000000000, 1n]],
  ["true", [true], [false]],
];

for (const flags of [[], ...(WASM_OPT ? [["-O"], ["-O3"]] : [])]) {
  test(`loader: each type crosses alone and beside null ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const types = ALONE.flatMap(([t, ok, bad]) => [
      { t, ok, bad: [...bad, null, undefined] },
      { t: `${t} | null`, ok: [...ok, null], bad: [...bad, undefined] },
    ]);
    const src = `type Color = "red" | "blue"\ntype Byte = u8\n` + types.map(({ t }, i) => `
extern function host${i}(x: ${t}): ${t}
export function own${i}(x: ${t}): ${t} { return x }
export function both${i}(x: ${t}): ${t} { return host${i}(x) }
`).join("") + `
export function code(c: Color | null): i32 { return match c { "red" => 1, "blue" => 2, null => 3 } }
`;
    let give: (x: unknown) => unknown = (x) => x;
    const externs = Object.fromEntries(types.map((_, i) => [`host${i}`, (x: unknown) => give(x)]));
    const x = (await load(build(src, flags), { externs })).exports;
    for (const [i, { t, ok, bad }] of types.entries()) {
      for (const v of ok) {
        give = (got) => (assertEq(got, v, `${t} to the host`), v);
        assertEq(x[`own${i}`](v), v, `${t} through an export`);
        assertEq(x[`both${i}`](v), v, `${t} through an extern`);
      }
      for (const v of bad) {
        await refused(`${String(v)} for ${t}`, () => x[`own${i}`](v), `export \`own${i}\` argument 0: `);
        give = () => v;
        // An extern may answer a boolean as wasm has it.
        await refused(`${String(v)} from the host for ${t}`, () => x[`both${i}`](ok[0]), `extern \`host${i}\` result: `);
      }
    }
    assertEq(["red", "blue", null].map((c) => x.code(c)), [1, 2, 3], "a choice from the host is the program's own");
    await refused("the values a choice has", () => x.code("green"), '"green" is not one of "blue", "red" or null');
  });
}

test("loader: an extern that takes text is refused while the start function runs inside instantiation", { skip: SKIP }, async () => {
  const bytes = build(TEXT_EXTERNS);
  const none = () => {};
  const externs = { ask: none, save: none, flip: none, say: none };
  await refused("deferStart: false", () => load(bytes, { print: none, externs, deferStart: false }), "not instantiated yet");
});

const TIMERS = `
import { Timer, after, cancel, every } from "std:timer"
import { stdout, write } from "std:io"
let n = 0
every(3, (t) => {
  n += 1
  print("tick \\{n}")
  if n == 2 { t.cancel() }
})
after(0, (_) => { print("soon") })
after(-5, (_) => { print("never") }).cancel()
let own: Timer | null = null
export function start(ms: i32, text: string) { own = after(ms, (_) => { print(text) }) }
export function stop() { own?.cancel() }
const few = [1]
export function fail(ms: i32, i: i32) {
  after(ms, (_) => { stdout.write("part"); print(few[i]) })
  after(ms + 1, (_) => { print("after an error") })
}
print("top")
`;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const flags of [[], ...(WASM_OPT ? [["-O3"]] : [])]) {
  test(`loader: timers run on the event loop ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const bytes = build(TIMERS, flags);
    const begun = async (top: (x: Record<string, any>) => void) => {
      const lines: string[] = [];
      const reasons: string[] = [];
      const vl = await load(bytes, { print: (l) => lines.push(l), trap: (r) => reasons.push(r) });
      assertEq(lines, ["top"], "nothing is called before `load` has returned");
      top(vl.exports);
      return { vl, lines, reasons };
    };
    const own = ["top", "soon", "tick 1", "tick 2"];
    const plain = await begun((x) => x.start(30, "from an export"));
    await plain.vl.ended;
    assertEq(plain.lines, [...own, "from an export"], "the order of timers");
    // One that an export makes and cancels once the others have gone.
    plain.vl.exports.start(20, "cancelled");
    plain.vl.exports.stop();
    plain.vl.exports.start(1, "again");
    await plain.vl.ended;
    assertEq(plain.lines.slice(5), ["again"], "timers of a program at rest");
    plain.vl.exports.fail(1, 1);
    const late = await plain.vl.ended.then(() => null, (e: unknown) => e);
    assertEq(late instanceof WebAssembly.RuntimeError, true, "`ended` of timers that an export made");

    const waits = await begun((x) => x.start(2 ** 31 - 1, "never"));
    await pause(20);
    waits.vl.exports.stop();
    await waits.vl.ended;
    assertEq(waits.lines, own, "the last timer cancelled by an export");

    const bad = await begun((x) => x.fail(20, 3));
    const e = await bad.vl.ended.then(() => null, (e: unknown) => e);
    assertEq(e instanceof WebAssembly.RuntimeError, true, "`ended` rejects with a timer's error");
    await pause(20);
    assertEq(bad.lines, [...own, "part"], "nothing is called after an error");
    assertEq(bad.reasons, ["index 3 is out of range for length 1"], "the reason");
  });
}

test("loader: `ended` rejects also when the `trap` option throws", { skip: SKIP }, async () => {
  const bytes = build(`import { after } from "std:timer"\nconst a = [1]\nlet n = 3\nafter(1, (_) => { print(a[n]) })\n`);
  const thrown: unknown[] = [];
  // What the event loop would report.
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((f: () => void, ms: number) =>
    real(() => {
      try {
        f();
      } catch (e) {
        thrown.push(e);
      }
    }, ms)) as typeof setTimeout;
  const vl = await load(bytes, { print: () => {}, trap: () => { throw new Error("from trap"); } });
  const e = await vl.ended.then(() => null, (e: unknown) => e);
  globalThis.setTimeout = real;
  assertEq([e instanceof WebAssembly.RuntimeError, String(thrown)], [true, "Error: from trap"], "both errors");
});

// A server that sends back what comes, and ends a socket that sends "end". `open` has those that stand.
async function echoServer() {
  const open = new Set<Socket>();
  const frame = (kind: number, body: Buffer) =>
    Buffer.concat([
      Buffer.from(body.length < 126 ? [0x80 | kind, body.length] : [0x80 | kind, 126, body.length >> 8, body.length & 255]),
      body,
    ]);
  const server = createServer((_, r) => r.writeHead(403).end());
  server.on("upgrade", (q, s: Socket) => {
    open.add(s);
    const isSilent = q.url === "/silent";
    s.on("close", () => open.delete(s));
    s.on("error", () => {});
    const accept = createHash("sha1").update(`${q.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    s.write(`HTTP/1.1 101 x\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);
    let had = Buffer.alloc(0);
    s.on("data", (b: Buffer) => {
      had = Buffer.concat([had, b]);
      for (;;) {
        const long = (had[1] & 127) === 126 ? 2 : 0;
        if (had.length < 6 + long) return;
        const n = long ? had.readUInt16BE(2) : had[1] & 127;
        const at = 6 + long;
        if (had.length < at + n) return;
        const body = Buffer.from(had.subarray(at, at + n).map((x, k) => x ^ had[at - 4 + (k & 3)]));
        const kind = had[0] & 15;
        had = had.subarray(at + n);
        if (isSilent) continue;
        if (kind === 8) return void s.end(frame(8, body));
        if (body.toString() === "end") s.write(frame(8, Buffer.concat([Buffer.from([4001 >> 8, 4001 & 255]), Buffer.from("enough")])));
        else s.write(frame(kind, body));
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const seen = (f: () => void) => server.on("upgrade", f);
  return { seen, at: `127.0.0.1:${(server.address() as AddressInfo).port}`, open, close: () => server.close() };
}

const SOCKETS = `
import { Socket, connect } from "std:websocket"
const few = [1]
let s: Socket | null = null
let inside = false
function shown(m: string | u8[]): string { return if m is string { m } else { "\\{m.length} bytes" } }
export function open(url: string, most: i32) {
  s = connect(url, (own) => ({
    open: () => { print("open \\{inside}") },
    message: (m) => {
      print("\\{shown(m)} \\{inside}")
      if m == "fail" { print(few[3]) }
      if m == "flood" {
        own.send([1, 2, 3])
        own.send("lost")
        print("waits \\{own.unsent()}")
      }
    },
    close: (c) => { print("closed \\{c.code} \\{c.reason} \\{inside}") },
  }), { unsentBytes: most })
}
export function send(text: string) { inside = true; s?.send(text); inside = false }
export function bytes(n: i32) {
  const b: u8[] = []
  for i in 0 until n { b.push((i & 255) as! u8) }
  s?.send(b)
}
export function unsent(): i64 { return s?.unsent() ?? -1 }
export function close(code: i32, reason: string) { inside = true; s?.close(code, reason); inside = false }
`;

// An event that comes of the turn itself waits for the next turn, and a new socket leaves the timers as they are.
test("loader: sockets that fail at once, and new ones, leave the timers their time", { skip: SKIP || typeof WebSocket === "undefined" }, async () => {
  const bytes = build(`
import { connect } from "std:websocket"
import { after } from "std:timer"
let isLate = false
let n = 0
export function again() {
  n += 1
  connect("ws://a:b/", (_) => ({ close: (_) => { if !isLate && n < 100000 { again() } } }))
}
export function other(url: string) { connect(url, (_) => ({})) }
export function fails() { connect("ws://127.0.0.1:1/", (_) => { const few = [1]; print(few[n + 1]); return {} }) }
after(60, (_) => { isLate = true })
export function late(): boolean { return isLate }
`);
  const busy = await load(bytes, { print: () => {} });
  busy.exports.again();
  const from = performance.now();
  await busy.ended;
  assertEq([busy.exports.late(), performance.now() - from < 2000], [true, true], "the timer came between the sockets");

  const many = await load(bytes, { print: () => {}, trap: () => {} });
  for (let k = 0; k < 10; k++) {
    many.exports.other("ws://127.0.0.1:1/");
    await pause(20);
  }
  assertEq(many.exports.late(), true, "a timer that is due while sockets are opened");
  await many.ended;
  try {
    many.exports.fails();
  } catch {
    // The index.
  }
  await many.ended;
});

const hasWebSocket = typeof WebSocket !== "undefined";
for (const flags of [[], ...(WASM_OPT ? [["-O3"]] : [])]) {
  test(`loader: WebSockets ${flags.join(" ")}`, { skip: SKIP || !hasWebSocket }, async () => {
    const bytes = build(SOCKETS, flags);
    const server = await echoServer();
    const url = `ws://${server.at}/`;
    const begun = async (to: string, most = 1000) => {
      const lines: string[] = [];
      const vl = await load(bytes, { print: (l) => lines.push(l), trap: () => {} });
      vl.exports.open(to, most);
      return { vl, x: vl.exports, lines };
    };
    try {
      const a = await begun(url);
      a.x.send("früh");
      a.x.bytes(300);
      assertEq(a.x.unsent(), 305n, "what waits before the socket is open");
      a.x.send("end");
      await a.vl.ended;
      assertEq(a.lines, ["open false", "früh false", "300 bytes false", "closed 4001 enough false"], "what came");
      a.x.send("late");
      a.x.open(url, 1000);
      a.x.close(4000, "x");
      a.x.close(4002, "y");
      assertEq(a.x.unsent(), 0n, "closed before it was open");
      await a.vl.ended;
      assertEq(a.lines.slice(4), ["closed 1006 closed before it was open false"], "only its end");

      const b = await begun(url);
      b.x.send("one");
      while (b.lines.length < 2) await pause(5);
      b.x.send("unheard");
      b.x.close(4000, "é".repeat(70));
      const from = performance.now();
      await b.vl.ended;
      assertEq(performance.now() - from < 900, true, "`ended` comes with the end of the last socket");
      assertEq(b.lines.slice(2), [`closed 4000 ${"é".repeat(61)} false`], "a long reason is cut, and no message comes");

      const slow = await begun(url, 2);
      slow.x.send("flood");
      await slow.vl.ended;
      assertEq(slow.lines.slice(2), ["waits 0", "closed 1006 more than 2 bytes unread false"], "a server that is too slow");

      for (const [to, why] of [["http://a/", "the address doesn't begin with `ws://` or `wss://`"], ["ws://a/#b", "the address has a `#`"]]) {
        const bad = await begun(to);
        bad.x.send("lost");
        assertEq(bad.lines, [], "nothing is called inside `connect`");
        await bad.vl.ended;
        assertEq(bad.lines, [`closed 1006 ${why} false`], to);
      }
      for (const to of ["ws://a:b/", "ws://127.0.0.1:1/"]) {
        const bad = await begun(to);
        await bad.vl.ended;
        assertEq(bad.lines.map((l) => l.slice(0, 11)), ["closed 1006"], to);
      }

      // A server that never answers the goodbye.
      const silent = await begun(`${url}silent`);
      while (silent.lines.length < 1) await pause(5);
      silent.x.close(4000, "x");
      await silent.vl.ended;
      assertEq(silent.lines.slice(1), ["closed 1006 no answer to the goodbye false"], "a goodbye without an answer");
      // Node can't cut the connection itself.
      for (const s of server.open) s.destroy();

      const own = await begun(url);
      let threw = false;
      try {
        own.x.close(1001, "");
      } catch {
        threw = true;
      }
      own.x.close(1000, "");
      await own.vl.ended;
      assertEq([threw, ...own.lines], [true, "closed 1006 closed before it was open false"], "a code that only a server sends");

      const c = await begun(url);
      c.x.send("fail");
      const e = await c.vl.ended.then(() => null, (e: unknown) => e);
      assertEq(e instanceof WebAssembly.RuntimeError, true, "`ended` rejects with the error of a socket's function");
      while (server.open.size > 0) await pause(5);
      c.x.open(url, 1000);
      await pause(50);
      assertEq(c.lines, ["open false", "fail false"], "its sockets are closed, and nothing is called after an error");

      const failing = build(`import { connect } from "std:websocket"\nconst a = [1]\nlet n = 3\nconnect("${url}", (_) => ({}))\nprint(a[n])\n`, flags);
      let tried = 0;
      server.seen(() => tried++);
      await load(failing, { print: () => {}, trap: () => {} }).then(() => assertEq(1, 0, "want an error"), () => {});
      await pause(50);
      assertEq([server.open.size, tried], [0, 0], "no socket stays of a program that failed at its start, or after an error");
    } finally {
      server.close();
    }
  });
}

test("loader: a socket that the host ends with the code 0 has failed, and says why", { skip: SKIP }, async () => {
  const own = globalThis.WebSocket;
  class Failing {
    readyState = 0;
    onerror = (_: unknown) => {};
    onclose = (_: unknown) => {};
    constructor() {
      setTimeout(() => {
        this.readyState = 3;
        this.onerror({ message: "refused" });
        this.onclose({ code: 0, reason: "" });
      }, 0);
    }
  }
  const lines: string[] = [];
  try {
    (globalThis as { WebSocket: unknown }).WebSocket = Failing;
    const bytes = build(`import { connect } from "std:websocket"\nconnect("ws://a/", (_) => ({ close: (c) => { print("\\{c.code} \\{c.reason}") } }))\n`);
    await (await load(bytes, { print: (s: string) => lines.push(s) })).ended;
  } finally {
    globalThis.WebSocket = own;
  }
  assertEq(lines, ["1006 refused"], "what `close` gets");
});

// A server with an answer of each kind. `cut` has the path of each request that ended before its whole answer.
async function answeringServer() {
  const seen = { asked: 0, cut: [] as string[] };
  const server = createServer((q, r) => {
    seen.asked++;
    r.on("close", () => {
      if (!r.writableFinished) seen.cut.push(q.url ?? "");
    });
    if (q.url === "/echo") {
      r.setHeader("x-sent", Buffer.from(String(q.headers["x-sent"] ?? "-"), "latin1").toString("latin1"));
      r.setHeader("set-cookie", ["a=1", "b=2"]);
      const parts: Buffer[] = [Buffer.from(`${q.method} `)];
      q.on("data", (b: Buffer) => parts.push(b));
      q.on("end", () => r.end(Buffer.concat(parts)));
    } else if (q.url === "/zip") {
      r.setHeader("content-encoding", "gzip");
      r.end(gzipSync(Buffer.alloc(5000, 65)));
    } else if (q.url === "/drip") {
      r.write("a");
      const t = setInterval(() => r.write("a"), 10);
      r.on("close", () => clearInterval(t));
    } else if (q.url === "/cut") {
      r.write("a");
      setTimeout(() => r.destroy(), 20);
    } else if (q.url === "/moved") r.writeHead(302, { location: "/echo" }).end();
    else if (q.url === "/kept") r.writeHead(307, { location: "/echo" }).end();
    else if (q.url === "/some") setTimeout(() => r.end("some"), 20);
    else if (q.url !== "/never") r.writeHead(404).end("none");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  return { seen, at: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close };
}

const REQUESTS = `
import { IoError, Response, fetch } from "std:http"
import { Task } from "std:task"
import { decodeUtf8Lossy } from "std:utf8"
let inside = false
let last: Task<Response | IoError> | null = null
export let answers = 0
export function ask(url: string, method: string, body: string, most: i32, seconds: i32) {
  inside = true
  const headers = Map<string, string>()
  headers["x-sent"] = "früh"
  const t = fetch(url, method: method, headers: headers, body: body, limits: { bodyBytes: most, requestSeconds: seconds })
  t.onEnd(() => { print("end") })
  t.onDone((r) => {
    answers += 1
    if r is IoError { print("\\{r.code} \\{r.msg} \\{inside}"); return }
    const text = if r.body.length > 100 { "\\{r.body.length} bytes" } else { r.body.decodeUtf8Lossy() }
    print("\\{r.status} \\{r.headers["x-sent"] ?? "-"} \\{r.cookies.length} \\{text} \\{inside}")
  })
  last = t
  inside = false
}
export function cancel() { inside = true; last?.cancel(); inside = false }
`;

for (const flags of [[], ...(WASM_OPT ? [["-O3"]] : [])]) {
  test(`loader: requests ${flags.join(" ")}`, { skip: SKIP }, async () => {
    const bytes = build(REQUESTS, flags);
    const server = await answeringServer();
    const begun = async (path: string, method = "GET", body = "", most = 10000, seconds = 30) => {
      const lines: string[] = [];
      const vl = await load(bytes, { print: (l) => lines.push(l), trap: () => {} });
      vl.exports.ask(path.startsWith("/") ? server.at + path : path, method, body, most, seconds);
      return { vl, x: vl.exports, lines };
    };
    const answer = async (...a: Parameters<typeof begun>) => {
      const b = await begun(...a);
      await b.vl.ended;
      assertEq(b.lines[0], "end", "`onEnd` comes first");
      return b.lines.slice(1).join("|");
    };
    const until = async (f: () => boolean) => {
      for (let k = 0; !f(); k++) {
        if (k > 1000) throw new Error("it never came");
        await pause(5);
      }
    };
    try {
      assertEq(await answer("/echo"), "200 früh 2 GET  false", "an answer, its headers and cookies");
      assertEq(await answer("/echo", "POST", "hé"), "200 früh 2 POST hé false", "a body");
      assertEq(await answer("/echo", "HEAD"), "200 früh 2  false", "an answer without a body");
      assertEq(await answer("/gone"), "404 - 0 none false", "a status is an answer");
      assertEq(await answer("/moved"), "200 früh 2 GET  false", "a redirect is followed");
      assertEq(await answer("/kept", "POST", "b".repeat(9)), "200 früh 2 POST bbbbbbbbb false", "a redirect that keeps the body");
      assertEq(await answer("/zip", "GET", "", 5000), "200 - 0 5000 bytes false", "a body as large as the limit, unpacked");
      assertEq(await answer("/zip", "GET", "", 4999), "22 an answer longer than the limit `bodyBytes: 4999` false", "one that is larger");
      assertEq((await answer("/cut")).startsWith("29 "), true, "a connection that is lost");
      assertEq((await answer("http://127.0.0.1:9/")).startsWith("29 "), true, "no server");
      assertEq((await answer("/echo", "A B")).startsWith("28 "), true, "a method that is none");
      assertEq((await answer("/echo", "GET", "x")).startsWith("28 "), true, "a body that GET can't have");
      for (const other of ["file:///etc/passwd", " data:,hi", "DATA:,hi"]) {
        assertEq(await answer(other), "28 the address is not one of `http:` or `https:` false", other);
      }
      for (const other of ["/a\nb", "fi\tle:///etc/passwd", "da\tta:,hi"]) {
        assertEq(await answer(other), "28 an address with a control character false", other);
      }

      const cut = (path: string) => server.seen.cut.filter((p) => p === path).length;
      assertEq(await answer("/drip", "GET", "", 10000, 1), "73 no whole answer within the limit `requestSeconds: 1` false", "one that never ends");
      await until(() => cut("/drip") === 1);
      for (const path of ["/never", "/drip"]) {
        const before = cut(path);
        const asked = server.seen.asked;
        const b = await begun(path);
        await until(() => server.seen.asked > asked);
        await pause(30);
        b.x.cancel();
        assertEq(b.lines, ["end"], "`onEnd` runs inside `cancel`");
        await b.vl.ended;
        await until(() => cut(path) === before + 1);
        assertEq(b.lines, ["end"], "no answer comes after `cancel`");
      }

      const many = await begun("/some");
      for (let k = 1; k < 1000; k++) many.x.ask(`${server.at}/some`, "GET", "", 4, 30);
      await many.vl.ended;
      assertEq([many.x.answers, new Set(many.lines)], [1000, new Set(["end", "200 - 0 some false"])], "a thousand at once");
    } finally {
      server.close();
    }
  });
}

test("loader: an error ends the requests, and a socket and a request go together", { skip: SKIP || !hasWebSocket }, async () => {
  const server = await answeringServer();
  try {
    const both = build(`
import { connect } from "std:websocket"
import { fetch } from "std:http"
const few = [1]
let n = 0
connect("ws://127.0.0.1:1/", (_) => ({ close: (_) => { print("closed") } }))
fetch("${server.at}/some").onDone((_) => { print("answer"); connect("ws://127.0.0.1:1/", (_) => ({ close: (_) => { print("closed") } })) })
export function fail() {
  fetch("${server.at}/never").detach()
  fetch("${server.at}/some").onDone((_) => { n = 7; print(few[n]) })
}
`);
    const lines: string[] = [];
    const vl = await load(both, { print: (l) => lines.push(l), trap: () => {} });
    await vl.ended;
    assertEq(lines, ["closed", "answer", "closed"], "each hears of its own");
    vl.exports.fail();
    const e = await vl.ended.then(() => null, (e: unknown) => e);
    assertEq(e instanceof WebAssembly.RuntimeError, true, "`ended` rejects with the error");
    for (let k = 0; server.seen.cut.length === 0; k++) {
      if (k > 200) throw new Error("the other request goes on");
      await pause(5);
    }
  } finally {
    server.close();
  }
});

test("loader: a request that passes its limit is ended also where the program's output fails", { skip: SKIP }, async () => {
  const server = await answeringServer();
  try {
    const bytes = build(`
import { fetch } from "std:http"
const t = fetch("${server.at}/drip", limits: { bodyBytes: 3 })
t.onEnd(() => { print("end") })
`);
    const vl = await load(bytes, { print: () => { throw new Error("no output") }, trap: () => {} });
    assertEq(String(await vl.ended.then(() => null, (e: unknown) => e)), "Error: no output", "the error");
    for (let k = 0; server.seen.cut.length === 0; k++) {
      if (k > 200) throw new Error("the request goes on");
      await pause(5);
    }
  } finally {
    server.close();
  }
});

test("loader: where a page hears no reason, the error says what it may be", { skip: SKIP }, async () => {
  const own = globalThis.fetch;
  const g = globalThis as unknown as { document?: unknown; fetch: unknown };
  const lines: string[] = [];
  try {
    g.document = {};
    g.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
    const vl = await load(build(REQUESTS), { print: (l) => lines.push(l) });
    vl.exports.ask("http://a.example/", "GET", "", 1, 1);
    await vl.ended;
  } finally {
    delete g.document;
    g.fetch = own;
  }
  assertEq(
    lines[1],
    "29 no connection, or the browser withholds the answer, as the server doesn't allow this page's site to read it (CORS) false",
    "what it says",
  );
});

test("loader: a program without timers has ended once it is loaded", { skip: SKIP }, async () => {
  const vl = await load(build("print(1)\n"), { print: () => {} });
  await vl.ended;
  assertEq("__vl_turn__" in vl.instance.exports, false, "no export for timers");
});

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
