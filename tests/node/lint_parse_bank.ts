// THE PARSE BANK'S INVARIANT — `lintSrc` after `checkSrc` reports exactly what `lintSrc`
// alone reports.
//
// WHY THIS EXISTS. `lintSrc` used to re-parse the entry from scratch, so what the check
// did to the arena could not reach it. It now replays the tree the check already built
// (driver.vl's `vcEpReplay`), which is sound only while every pass that rewrites a node in
// place either stamps `arenaEpochNow` — retiring the bank — or banks what it replaced.
// A new lowering that rewrites a node and does neither is invisible to every other gate:
// the corpus grades emitted bytes, the fixpoint grades the seed, and both are unmoved by
// a lint finding that quietly changed. This file asks the question directly.
//
// The programs below are chosen for what the check DOES to the arena, not for what they
// lint: a `match` and a template hole rewrite an arena slot, a literal-union annotation and
// an `as` over an alias rewrite a spelling in place, `__callsite__` appends nodes past the
// parse's tail, and a deep `is` runs a whole second pass over a generated fragment.
//
// GATING: the seed wasm, like the other native `vl_*` suites — the plain `ci` job builds
// none, so every case here is `ignored` there and runs under ci-native.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists } from "./support/tree.ts";

const ENABLED = exists(COMPILER);

type Exports = Record<string, (...args: number[]) => number>;

const module = ENABLED
  ? new WebAssembly.Module(readFileSync(COMPILER))
  : undefined;

const pushString = (push: (cp: number) => number, text: string) => {
  for (const ch of text) push(ch.codePointAt(0)!);
};

const readString = (len: number, at: (j: number) => number): string => {
  const b = new Uint8Array(len);
  for (let j = 0; j < len; j++) b[j] = at(j);
  return new TextDecoder().decode(b);
};

/** Every lint finding, as one comparable string. */
const findings = (exp: Exports, src: string, check: boolean): string => {
  exp.srcReset();
  pushString(exp.srcPush, src);
  if (check) exp.checkSrc();
  const n = exp.lintSrc();
  if (n < 0) return "PARSE ERROR";
  const rows: string[] = [];
  for (let i = 0; i < n; i++) {
    rows.push([
      readString(exp.lintCodeLen(i), (j) => exp.lintCodeByte(i, j)),
      readString(exp.lintSevLen(i), (j) => exp.lintSevByte(i, j)),
      exp.lintLine(i),
      exp.lintCol(i),
      exp.lintEnd(i),
      readString(exp.lintMsgLen(i), (j) => exp.lintMsgByte(i, j)),
    ].join("|"));
  }
  return rows.join("\n");
};

// Each case is a whole program; the name says which arena write it exercises.
const CASES: [string, string][] = [
  [
    "plain",
    `function f(a: i32): i32 { return a + 1 }\nlet unusedOne = 2\nprint(f(3))\n`,
  ],
  [
    "match desugar (a slot rewrite)",
    `type Move = { x: i32 }\ntype Stop = { why: string }\ntype Cmd = Move | Stop\n` +
    `function go(c: Cmd): i32 {\n  return match c {\n    Move{x} => x\n    Stop => 0\n  }\n}\n` +
    `print(go({ x: 7 }))\n`,
  ],
  [
    "int match desugar",
    `function pick(n: i32): string {\n  return match n {\n    1 => "one"\n    2 => "two"\n    _ => "many"\n  }\n}\n` +
    `print(pick(2))\n`,
  ],
  [
    "template hole (a slot rewrite)",
    'function name(): string { "vl" }\nprint(`hello ${name()}`)\n',
  ],
  [
    "literal union annotation (a spelling rewrite)",
    `type K = "a" | "b"\nconst k: K = "a"\nfunction take(v: K): string { return v }\nprint(take(k))\n`,
  ],
  [
    "alias cast (an `as` spelling rewrite)",
    `type W = f64\nconst w: W = 2.5\nprint((w as W) + 1.0)\n`,
  ],
  [
    "callsite default (appended nodes)",
    `function where(loc: { file: string, line: i32, col: i32 } = __callsite__): string {\n` +
    `  loc.file + ":" + i32ToStr(loc.line)\n}\nprint(where())\n`,
  ],
  [
    "fused generic close (the parser splits a token)",
    `type Box<T> = { v: T }\nconst b: Box<i32>= { v: 41 }\n` +
    `const c: Box<Box<i32>>= { v: b }\nlet unusedOne = 2\n` +
    `print(c.v.v + 1)\nprint(c is Box<Box<i32>>== true)\n`,
  ],
  // D18337: the checker's rewrites a replay must not lint. Each is a false finding on a bank
  // that survives them.
  [
    "ambient-name rename (a declaration renamed in place)",
    `type Foo = { v: i32 }\nfunction fromCodePoints(self: Foo) { return self.v + 100 }\n` +
    `const f: Foo = { v: 10 }\nprint(f.fromCodePoints())\n`,
  ],
  [
    "receiver-overload set (a callee renamed in place)",
    `type A = { x: i32 }\ntype B = { s: string }\n` +
    `function describe(self: A): string { return "A" }\n` +
    `function describe(self: B): string { return "B" }\n` +
    `const a: A = { x: 1 }\nprint(describe(a))\n`,
  ],
  [
    "record `is` content check (a child pointed at an appended row)",
    `type R = { v: string | null }\ntype Q = { v: "a" | "b" }\n` +
    `function onR(r: R): boolean { return r is Q }\nprint(onR({ v: "a" }))\n`,
  ],
  [
    "inline literal union (a declaration pushed onto the program)",
    `function at(n: i32): "a" | "b" { if n > 0 { return "a" } else { return "b" } }\n` +
    `const s = at(1)\nprint(s)\ns\n`,
  ],
  [
    "a generic instantiated at never (the checker's never-call marks)",
    `function fail(): never { __trap__("boom") }\n` +
    `function call<T>(f: () => T) {\n  f()\n  print("returned")\n}\ncall(fail)\n`,
  ],
  [
    "unused everything (a finding-heavy program)",
    `import { fmtI32 } from "std:fmt"\nfunction dead(a: i32): i32 { return a }\n` +
    `let never = 1\nlet used = 2\nprint(used)\n`,
  ],
];

for (const [name, src] of CASES) {
  test(`parse bank: lint after check == lint alone — ${name}`, { skip: !ENABLED }, () => {
      if (!module) throw new Error(`no seed at ${COMPILER}`);
      // ONE instance for both arms: a fresh instance per arm would also pass with the bank
      // permanently dead, which is the failure mode this file exists to see.
      const exp = new WebAssembly.Instance(module, {})
        .exports as unknown as Exports;
      const alone = findings(exp, src, false);
      const afterCheck = findings(exp, src, true);
      if (alone !== afterCheck) {
        throw new Error(
          `lint findings differ with a preceding checkSrc\n` +
            `--- lint alone ---\n${alone}\n--- after check ---\n${afterCheck}`,
        );
      }
    });
}

// The same question over a program the check REWRITES and one it does not, back to back on
// one instance: a bank that survived a second program's parse would answer here.
test("parse bank: a second program does not inherit the first's tree", { skip: !ENABLED }, () => {
    if (!module) throw new Error(`no seed at ${COMPILER}`);
    const exp = new WebAssembly.Instance(module, {})
      .exports as unknown as Exports;
    const want = CASES.map(([, src]) => findings(exp, src, false));
    const got: string[] = [];
    for (const [, src] of CASES) got.push(findings(exp, src, true));
    for (let i = 0; i < want.length; i++) {
      if (want[i] !== got[i]) {
        throw new Error(
          `program ${i} (${
            CASES[i][0]
          }) differs after a run of every other program\n` +
            `--- want ---\n${want[i]}\n--- got ---\n${got[i]}`,
        );
      }
    }
  });
