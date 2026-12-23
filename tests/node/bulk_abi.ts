// The bulk string channels between a host and the compiler, held to the per-element ones.
//
// In: `<name>Load(count)` takes `count` UTF-32 code points from the start of the exported memory,
// where `<name>Push(cp)` takes one. Out: `<name>Store(off, count)` puts `count` UTF-8 or module
// bytes there, where `<name>At(i)` answers one. A copy that drops, repeats or reorders an element
// compiles the wrong program or writes the wrong file, so payloads straddle the chunk seam, and
// the packing tail and the end of the payload are asked for on their own.
import { test } from "node:test";
import { assertSeed, seedExports } from "./support/sharedInstance.ts";
import { assertEq } from "./support/vl.ts";

const skip = !assertSeed() && "no seed: run `bash scripts/refresh-compiler.sh`";
const PAGE = 65536;
const CP_CHUNK = PAGE / 4;

type Exports = ReturnType<typeof seedExports>;
const bytesOf = (exp: Exports): ArrayBuffer =>
  (exp as unknown as { memory: WebAssembly.Memory }).memory.buffer;
const codePoints = (s: string) => Array.from(s, (c) => c.codePointAt(0)!);

const push = (f: (c: number) => number, s: string) => codePoints(s).forEach((c) => f(c));
/** What the native host's `StrIn::send` does: whole chunks, and nothing at all for "". */
const load = (exp: Exports, f: (n: number) => number, s: string) => {
  const cps = codePoints(s);
  for (let off = 0; off < cps.length; off += CP_CHUNK) {
    const part = cps.slice(off, off + CP_CHUNK);
    new Int32Array(bytesOf(exp)).set(part);
    f(part.length);
  }
};
const each = (n: number, at: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => at(i));

test("bulk ABI: every channel is exported over one 64 KiB page", { skip }, () => {
  const exp = seedExports();
  // The host sizes its chunks from the memory, and falls back to a call per element when a
  // channel is missing.
  assertEq(bytesOf(exp).byteLength, PAGE, "the staging page");
  const names = ["srcLoad", "modKeyLoad", "modSrcLoad", "cliResultLoad", "rbyteStore", "cliCmdDataStore"];
  assertEq(names.filter((n) => typeof exp[n] !== "function"), [], "missing channels");
});

/** `s` sent as a module key, the one intake the driver hands back verbatim. */
const roundTrip = (s: string, bulk: boolean): string => {
  const exp = seedExports();
  exp.modReset();
  if (bulk) load(exp, exp.modKeyLoad, s);
  else push(exp.modKeyPush, s);
  exp.modCommit(0);
  return new TextDecoder().decode(each(exp.modKeyAtLen(0), (j) => exp.modKeyAtCharAt(0, j)));
};

test("bulk ABI: text sent in chunks is the text", { skip }, () => {
  const letters = (n: number) => "abcdefghijklmnopqrstuvwxyz".repeat(n / 26 + 1).slice(0, n);
  const sizes = [0, 1, CP_CHUNK - 1, CP_CHUNK, CP_CHUNK + 1, 2 * CP_CHUNK, 2 * CP_CHUNK + 7];
  for (const s of [...sizes.map(letters), "kÿ→漢字🙂/emoji🚀.vl"]) {
    for (const bulk of [true, false]) {
      if (roundTrip(s, bulk) !== s) throw new Error(`bulk ${bulk}: ${s.length} units came back changed`);
    }
  }
});

test("bulk ABI: a program compiles to the same bytes through either intake", { skip }, () => {
  const src = "function f(a: i32, b: i32) { return a * b + 1 }\nprint(f(6, 7))\n";
  const [a, b] = [true, false].map((bulk) => {
    const exp = seedExports();
    exp.modReset();
    exp.srcReset();
    if (bulk) load(exp, exp.srcLoad, src);
    else push(exp.srcPush, src);
    assertEq(exp.compileSrc(), 0, "compileSrc");
    return each(exp.rbyteLen(), exp.rbyteAt);
  });
  assertEq([...a], [...b], "the module");
});

/** Holds `store` to `at` over a payload longer than two chunks, and answers the payload. */
const readBack = (
  exp: Exports,
  len: number,
  at: (i: number) => number,
  store: (off: number, n: number) => number,
): Uint8Array => {
  if (len <= 2 * PAGE) throw new Error(`CONTROL: a payload of ${len} bytes never reaches the second seam`);
  const want = each(len, at);
  const same = (off: number, count: number) => {
    const n = Math.max(0, Math.min(count, len - off));
    assertEq(store(off, count), n, `store(${off}, ${count})`);
    if (Buffer.compare(new Uint8Array(bytesOf(exp), 0, n), want.subarray(off, off + n))) {
      throw new Error(`store(${off}, ${count}) differs from the per-byte reads`);
    }
  };
  for (const off of [0, 1, 2, 3, 4, PAGE - 1, PAGE, PAGE + 1, 2 * PAGE, len - 3, len - 1, len, len + 99]) {
    for (const count of [0, 1, 2, 3, 4, 5, 7, 8, 16, PAGE - 1, PAGE]) same(off, count);
  }
  for (let off = 0; off < len; off += PAGE) same(off, PAGE);
  return want;
};

test("bulk ABI: a module reads back in chunks as it does byte by byte", { skip }, () => {
  const exp = seedExports();
  exp.modReset();
  exp.srcReset();
  load(exp, exp.srcLoad, `export function s(): string { return "${"abcdefghij".repeat(20000)}" }\n`);
  assertEq(exp.compileSrc(), 0, "compileSrc");
  const got = readBack(exp, exp.rbyteLen(), exp.rbyteAt, exp.rbyteStore);
  assertEq(WebAssembly.validate(got as BufferSource), true, "the bytes are a module");
});

test("bulk ABI: printed text reads back in chunks as it does byte by byte", { skip }, () => {
  // `vl fmt` of a file of comments, served from memory up to the command that prints it.
  const exp = seedExports();
  exp.cliArgReset();
  for (const arg of ["fmt", "generated.vl", "--color=never"]) {
    push(exp.cliArgPush, arg);
    exp.cliArgCommit();
  }
  const line = (_: unknown, i: number) => `// line ${String(i).padStart(6, "0")} 🚀漢字 xxxxxxxx\n`;
  const body = Array.from({ length: 5000 }, line).join("") + "function f(): i32 { return 1 }\n";
  const [LIST_DIR, READ_FILE, PRINT_OUT] = [1, 2, 4];
  for (let cmd = exp.cliNext(); cmd !== PRINT_OUT; cmd = exp.cliNext()) {
    if (cmd === LIST_DIR) exp.cliDirCommit(0);
    else if (cmd === READ_FILE) {
      load(exp, exp.cliResultLoad, body);
      exp.cliFileCommit(1);
    } else throw new Error(`command ${cmd} before the print`);
  }
  const got = readBack(exp, exp.cliCmdDataLen(), exp.cliCmdDataAt, exp.cliCmdDataStore);
  assertEq(new TextDecoder().decode(got) === body, true, "the formatted text is the file's");
});
