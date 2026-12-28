// A LONG `else if` CHAIN COSTS NO COMPILER STACK: the editor half.
//
// A `match` desugars to an if/else chain whose `else` holds the next `if`, so an N-arm match
// is an AST N levels deep, and a hand-written `else if` chain is the same shape. Every pass
// that recursed into the else ran out of stack past ~2,500 links under V8's stack, the LSP's
// and the playground's. Stays on Node: it drives the LSP's own `createWasmChecker` over the
// seed instantiated in V8. The native half is tests/vl-opt/deep_else_chain.test.vl.
//
// The new core walks each link inside the last one, so a chain of this length runs out of V8's stack
// there: its error names the chain, and the checker goes on answering.
//
// GATING: needs the seed; registers as ignored without it.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists } from "./support/tree.ts";
import { nativeRun } from "./support/nativeRun.ts";
import { checkerOf } from "./support/seed.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { NEW_CORE } from "./support/lsp.ts";

const N = 10_000;
const HAVE_SEED = exists(COMPILER);

// A dense integer `match` in return position: the shape the br_table lowering serves.
const genMatch = (n: number): string => {
  const arms: string[] = [];
  for (let i = 0; i < n; i++) arms.push(`${i} => ${i * 3 + 1}`);
  return `function f(x: i32): i32 {\n  return match x { ${arms.join(", ")}, _ => -1 }\n}\n`;
};

// The same dispatch as a hand-written statement chain, one link per line.
const genElseIf = (n: number): string => {
  const o = ["function f(x: i32): i32 {", "  if x == 0 { return 1 }"];
  for (let i = 1; i < n; i++) o.push(`  else if x == ${i} { return ${i * 3 + 1} }`);
  o.push("  else { return -1 }", "}");
  return o.join("\n") + "\n";
};

// An `if` expression chain in value position, which the value emitters lower.
const genIfExpr = (n: number): string => {
  const links: string[] = [];
  for (let i = 0; i < n; i++) links.push(`if x == ${i} { ${i * 3 + 1} } else`);
  return `function f(x: i32): i32 {\n  const r = ${links.join(" ")} { -1 }\n  return r\n}\n`;
};

const probes = (n: number) => `print(f(7))\nprint(f(${n - 1}))\nprint(f(${n + 5}))\n`;
const want = (n: number) => ["22", String((n - 1) * 3 + 1), "-1"];

// [name, generator, links under V8]
const PROGRAMS: [string, (n: number) => string, number][] = [
  ["match", genMatch, N],
  ["else-if statement chain", genElseIf, N],
  ["if-expression chain", genIfExpr, N],
];

// The editor half: the same seed under V8, whose stack is the LSP's and the playground's.
const checker = () => {
  return checkerOf(new WebAssembly.Module(readFileSync(COMPILER) as BufferSource));
};

for (const [name, gen, n] of PROGRAMS) {
  const src = gen(n) + probes(n);
  const WANT = want(n);
  test(`deep chain (V8): a ${n}-link ${name} checks, formats and compiles in the editor, and runs`, { skip: !HAVE_SEED || NEW_CORE }, async () => {
    const c = checker();
    const diags = await c.check(src, "/tmp/main.vl", () => undefined);
    const errs = diags.filter((d) => d.severity === "error");
    if (errs.length !== 0) throw new Error(`check: want no errors, got ${JSON.stringify(errs).slice(0, 600)}`);
    if (c.formatSrc(src) === undefined) throw new Error("formatSrc: want a rendering, got undefined");
    // The editor's compile; its module runs on the native host.
    const { bytes, diagnostics } = await c.compile(src, "/tmp/main.vl", () => undefined);
    if (bytes === undefined) throw new Error(`compile: want a module, got ${JSON.stringify(diagnostics).slice(0, 600)}`);
    const r = await nativeRun(bytes);
    if (r.kind !== "ran" || JSON.stringify(r.logs) !== JSON.stringify(WANT)) {
      throw new Error(`run: want ${WANT}, got ${JSON.stringify(r).slice(0, 600)}`);
    }
  });
}

const CHAIN = (what: string) => `the compiler ran out of stack, and the longest chain is ${what};`;
// As the language server makes one: an instance that stopped is given up for a new one.
const server = () => loadWasmChecker(COMPILER, () => {})!;
const told = (diags: { severity?: string; message: string; range: { start: unknown } }[]) =>
  diags.filter((d) => d.severity === "error").map((d) => [d.message.split(" split it")[0], d.range.start]);
const NEW = { skip: !HAVE_SEED || !NEW_CORE };

// What each program's error says, and where its chain starts.
const SAID: [string, (n: number) => string, string, { line: number; character: number }][] = [
  ["match", genMatch, `a \`match\` of ${N + 1} arms`, { line: 1, character: 9 }],
  ["else-if statement chain", genElseIf, `one of ${N - 1} \`else if\`s`, { line: 1, character: 2 }],
  ["if-expression chain", genIfExpr, `one of ${N - 1} \`else if\`s`, { line: 1, character: 12 }],
];

for (const [name, gen, what, at] of SAID) {
  test(`deep chain (V8, new core): the error names a ${N}-link ${name}, twice, and the next check answers`, NEW, async () => {
    const c = server();
    const src = gen(N) + probes(N);
    const want = [[CHAIN(what), at]];
    for (let round = 0; round < 2; round++) {
      assert.deepEqual(told(await c.check(src, "/tmp/main.vl", () => undefined)), want);
      const { bytes, diagnostics } = await c.compile(src, "/tmp/main.vl", () => undefined);
      assert.deepEqual([bytes, told(diagnostics)], [undefined, want]);
    }
    assert.deepEqual(told(await c.check(gen(400) + probes(400), "/tmp/main.vl", () => undefined)), []);
    assert.match((await c.check("nope\n", "/tmp/main.vl", () => undefined))[0].message, /nope/);
  });
}

test("deep chain (V8, new core): of a program's chains the longest is named, also in a module that it imports", NEW, async () => {
  const far = "export " + genMatch(N);
  const read = (key: string) => key.endsWith("far.vl") ? far : undefined;
  const near = `import { f } from "./far"\n${genElseIf(600).replaceAll("f(", "g(")}print(f(7) + g(7))\n`;
  const c = server();
  // Twice, with another file between: the module that has the chain stays known, so an edit of it checks this one again.
  for (let round = 0; round < 2; round++) {
    const diags = await c.check(near, "/tmp/main.vl", read);
    assert.deepEqual(told(diags).map((d) => d[0]), [CHAIN(`a \`match\` of ${N + 1} arms`)]);
    assert.ok(c.checkGraph().some((key) => key.endsWith("far.vl")), c.checkGraph().join(" "));
    await c.check("print(1)\n", "/tmp/other.vl", read);
  }
});

test("deep chain (V8, new core): the chain is named beside a mistake that the parser met", NEW, async () => {
  for (const bad of ["let q = = 3\n", "function h( {\n"]) {
    const diags = told(await server().check(genMatch(N) + bad, "/tmp/main.vl", () => undefined));
    assert.ok(diags.some((d) => d[0] === CHAIN(`a \`match\` of ${N + 1} arms`)), JSON.stringify(diags));
    assert.ok(diags.length > 1, "the mistake is told too");
  }
});

test("deep chain (V8, new core): files that are checked at once each hear of their own mistake", NEW, async () => {
  const c = server();
  const check = async (src: string, key: string) => {
    const diags = told(await c.check(src, key, () => undefined)).map((d) => d[0]);
    return [diags, c.checkGraph()[0]];
  };
  // The others start at each of the places where the first one waits.
  for (let turns = 0; turns < 40; turns++) {
    const long = check(genMatch(N + turns), "/tmp/a.vl");
    for (let i = 0; i < turns; i++) await undefined;
    const plain = check(`print(nope${turns})\n`, "/tmp/b.vl");
    const other = check(genElseIf(N + turns), "/tmp/c.vl");
    assert.deepEqual(await Promise.all([long, plain, other]), [
      [[CHAIN(`a \`match\` of ${N + turns + 1} arms`)], "/tmp/a.vl"],
      [[`undeclared identifier 'nope${turns}'`], "/tmp/b.vl"],
      [[CHAIN(`one of ${N + turns - 1} \`else if\`s`)], "/tmp/c.vl"],
    ]);
  }
});

test("deep chain (V8, new core): where no chain is long, what stopped the compiler is thrown", NEW, async () => {
  const nest = `function f(a: i32): i32 {\n  return ${"(1 + ".repeat(N)}a${")".repeat(N)}\n}\nprint(f(1))\n`;
  await assert.rejects(server().check(nest, "/tmp/main.vl", () => undefined), RangeError);
});
