// One `WebAssembly.Instance` compiling many programs, graded against a fresh instance per program.
//
// Emitter state that one compile sets and the next does not reset makes the emitted bytes depend
// on what the instance compiled before: the editor's server, the playground, and an `-O` build
// whose first module the emitter refuses. The invariant names no particular
// state: a program compiles to the same bytes after any other program as on a fresh instance.
// Every fresh module is run on V8 once; a shared-instance module with equal bytes needs no run.
//
// Run: node --test tests/node/instance_state_leak.ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { nativeRun } from "./support/nativeRun.ts";
import { seedExports } from "./support/sharedInstance.ts";
import { stageGraph, stageWithStd } from "./support/stdGraph.ts";
import { assertEq, COMPILER, ROOT, SEED_SKIP } from "./support/vl.ts";

type Exports = ReturnType<typeof seedExports>;

const skip = SEED_SKIP;
const caseText = (path: string): string => readFileSync(join(ROOT, "tests/cases", path), "utf8");

/** `closures/record-field-written-in-two-scopes.vl` with its two writers named `main` and `set`. */
const fieldWriters = (main: string, set: string): string =>
  `function gA<U>(u: U) { print("A"); print(u) }
function gC<W>(w: W) { print("C"); print(w) }
function ${main}() {
  const y = { h: gC, n: 2 }
  if y.n > 1 { y.h = gA }
  y.h(3)
  const z = y
  z.h(4)
  print(y.n)
}
${main}()
const t = { h: gC }
function ${set}() { t.h = gA }
${set}()
t.h("x")
`;

const PICK = 'function pick(b: boolean): i32 | string {\n  if b { return 1 }\n  return "s"\n}\n';
const AFTER = 'const s = "hi"\nprint(s)\nprint(s.length)\n';

// Programs that each arm a family of emitter state, as [the state, a path under tests/cases or
// the program's text].
const MINTERS: [string, string][] = [
  ["ba8Used", "arrays/u8-nullable-list-literal-dest.vl"],
  ["ba8Used × uAtomBandTop", "arrays/u8-union-tag-band.vl"],
  ["ba8Used", "arrays/u8-for-in.vl"],
  ["fnUses.packedPush", "arrays/u8-packed-list.vl"],
  ["ba8Used via scanPrintUse", "strings/utf8-bytes.vl"],
  ["fa64Used", "arrays/f64-elems.vl"],
  ["fa64Used", "arrays/inferred-f64-array-return.vl"],
  ["fa32TypeIdx (minted on read)", "arrays/f32-array-literal-self-classifies.vl"],
  ["fa32TypeIdx + f32PushScratchBase", "arrays/global-f32-push.vl"],
  ["ia64Used", "arrays/i64-array.vl"],
  ["fnValUsed + raUsed/rlUsed", "closures/capture-ref-array-storage-classes.vl"],
  ["fnValUsed + union boxes", "closures/closure-result-union-composed-carrier.vl"],
  ["fnValUsed + mUsed", "closures/capture-nullable-map-shape-agreement.vl"],
  ["gLitUnionUsed", "literal-unions/is-litunion-arm-non-ident-receivers.vl"],
  ["gLitUnionUsed × union boxes", "literal-unions/atom-store-into-mixed-union.vl"],
  ["gLitUnionUsed", "literal-unions/union-of-litunions-flatten.vl"],
  ["uBoxIdx + vb*Used", "unions/variant-arm-ref-field-literal.vl"],
  ["uBoxIdx + mUsed", "unions/map-member-shapes.vl"],
  ["uBoxIdx × gLitUnionUsed", "unions/variant-litunion-field.vl"],
  ["fnUses.unionSink", PICK + "const v = pick(true)\nif v is i32 { print(v) }\n"],
  [
    "lazy union-as + num-cast rows",
    PICK + "const u = pick(false)\nconst s = u as? string\n" +
    'if s != null { print(s) } else { print("none") }\n' +
    "let d = 2.5\nconst n = d as? i32\nif n != null { print(n) } else { print(0) }\n",
  ],
  ["mUsed", "maps/nullable-value-map.vl"],
  ["fnUses.mapVals", "maps/forin-list-valued-values.vl"],
  ["mI32Used + raUsed", "maps/i32-keyed-ref-values.vl"],
  ["slUsed + literal pool", "strings/literal-pool.vl"],
  ["slUsed", "strings/slice.vl"],
  ["sTypeIdx + scalar-list fields", "structs/nul-distinct-scalar-list-field.vl"],
  ["sTypeIdx + mUsed", "structs/nullable-map-field.vl"],
  ["memUsed", "memory/store-narrow-widths-round-trip.vl"],
  ["memUsed", "memory/bulk-copy-and-fill.vl"],
  // One shape, other writer names: a names table carried over says the writers are never called.
  ["mono program tables", fieldWriters("main", "set")],
  ["mono program tables", fieldWriters("mn", "put")],
  // The first logs a labelled block's exits by node; the second's argument reads that record.
  ["lpExits (box record)", "closures/hole-fn-labelled-block-left-by-break.vl"],
  ["lpExits (box record)", "closures/nul-scalar-list-arm-closure-result.vl"],
  // The first banks its generics' annotations by node; the second's check reads the bank.
  ["cgpFieldNodes", "generics/capturing-hole-lambda-called-then-delivered-as-value.vl"],
  ["tyParamBareOnly via cgpFieldNodes", "generics/capturing-hole-to-two-params-of-one-type.vl"],
  // Its own walk reads the written sets before the pass clears them.
  ["psSet", "closures/record-field-written-through-hole-beside-unwritten-layout.vl"],
];

// Programs that mint nothing of those families: a flag left set by the program before adds a heap
// type or a scratch local none of them asked for.
const PLAIN: [string, string][] = [
  ["none", "print(1)\n"],
  ["none", AFTER],
  ["aUsed/lUsed only", "const xs = [1, 2, 3]\nprint(xs[0] + xs[2])\nprint(xs.length)\n"],
  ["sTypeIdx only", "type P = { x: i32 }\nconst p: P = { x: 7 }\nprint(p.x)\n"],
  [
    "union band, no u8",
    'type Tag = "a" | "b"\nconst t: Tag = "b"\nif t == "b" { print(1) } else { print(0) }\n',
  ],
];

type Program = { name: string; src: string };
const programs = (rows: [string, string][]): Program[] =>
  rows.map(([state, p]) =>
    p.endsWith(".vl")
      ? { name: `${p} (${state})`, src: caseText(p) }
      : { name: `${JSON.stringify(p.slice(0, 60))} (${state})`, src: p }
  );
const minters = programs(MINTERS);
const plain = programs(PLAIN);

/** The module's bytes, or the diagnostics of a program that did not compile. */
type Result = Uint8Array<ArrayBuffer> | string;

const diagsOf = (e: Exports): string => {
  const out: string[] = [];
  for (let i = 0; i < e.diagCount(); i++) {
    const msg = Uint8Array.from({ length: e.diagMsgLen(i) }, (_, j) => e.diagMsgAt(i, j));
    out.push(`${e.diagLine(i)}:${e.diagCol(i)} ${new TextDecoder().decode(msg)}`);
  }
  return out.join(" | ");
};

const compile = (e: Exports, src: string): Result => {
  stageWithStd(e, src);
  const rc = e.compileSrc();
  if (rc !== 0) return `rc ${rc}: ${diagsOf(e)}`;
  return Uint8Array.from({ length: e.rbyteLen() }, (_, i) => e.rbyteAt(i));
};

/** How `got` differs from `want`, or "". */
const difference = (got: Result, want: Result): string => {
  if (typeof got === "string" || typeof want === "string") {
    const show = (r: Result) => typeof r === "string" ? r : `${r.length} bytes`;
    return got === want ? "" : `want ${show(want)}, got ${show(got)}`;
  }
  const at = got.length === want.length ? got.findIndex((b, i) => b !== want[i]) : 0;
  if (at < 0) return "";
  return `other bytes (first at ${got.findIndex((b, i) => b !== want[i])}; want ${want.length}, ` +
    `got ${got.length}), ${WebAssembly.validate(got) ? "valid" : "which V8 REJECTS"}`;
};

const oracle = new Map<Program, Result>();
const fresh = (p: Program): Result => {
  if (!oracle.has(p)) oracle.set(p, compile(seedExports(), p.src));
  return oracle.get(p)!;
};

test("instance-leak oracle: every program compiles and runs on V8", { skip }, async () => {
  const bad: string[] = [];
  for (const p of [...minters, ...plain]) {
    const r = fresh(p);
    if (typeof r === "string") {
      bad.push(`${p.name}: ${r}`);
      continue;
    }
    const ran = await nativeRun(r, "node");
    if (ran.kind !== "ran") bad.push(`${p.name}: did not run: ${ran.message}`);
  }
  if (bad.length > 0) throw new Error(bad.join("\n"));
});

// The last order puts every minter right before every plain program: a leak is a function of what
// the previous program armed, so it can hide from the other two.
const ORDERS: [string, Program[]][] = [
  ["listed order", [...minters, ...plain]],
  ["reverse order", [...minters, ...plain].reverse()],
  ["each program twice", [...minters, ...plain].flatMap((p) => [p, p])],
  ["each minter before each plain program", minters.flatMap((m) => plain.flatMap((p) => [m, p]))],
];
for (const [order, steps] of ORDERS) {
  test(`instance-leak: ${order} matches a fresh instance`, { skip }, () => {
    const e = seedExports();
    const bad: string[] = [];
    steps.forEach((p, i) => {
      const d = difference(compile(e, p.src), fresh(p));
      if (d !== "") {
        bad.push(`step ${i}, ${p.name}\n  after ${steps[i - 1]?.name ?? "nothing"}\n  ${d}`);
      }
    });
    if (bad.length > 0) {
      throw new Error(`${bad.length} of ${steps.length} compiles differ:\n${bad.join("\n")}`);
    }
  });
}

test("instance-leak: a refused program is refused with the same message again", { skip }, () => {
  const src = 'const x: i32 = "no"\n';
  const e = seedExports();
  const first = compile(e, src);
  if (typeof first !== "string") throw new Error("the program compiles: pick another refused one");
  assertEq(compile(e, src), first, "second compile");
});

// `vl build`'s mode packs the token stream and drops the token banks before it emits.
test("instance-leak: a one-shot build leaves nothing the next compile or check reads", { skip }, () => {
  const e = seedExports();
  e.setOneShot(1);
  const lists = { name: "std import", src: 'import { startsWith } from "std:str"\nprint(startsWith("ab", "a"))\n' };
  for (const p of [minters[0], lists, plain[0], lists, minters[1], plain[1]]) {
    assertEq(difference(compile(e, p.src), fresh(p)), "", p.name);
  }
  e.srcReset();
  e.modReset();
  for (const ch of "print(1)\n\nprint(nope)\n") e.srcPush(ch.codePointAt(0)!);
  e.checkSrc();
  if (!/^3:6 /.test(diagsOf(e))) throw new Error(`want one diagnostic at 3:6, got: ${diagsOf(e)}`);
});

const checker = () => loadWasmChecker(COMPILER, () => {})!;

test("instance-leak: an earlier file does not change what the LSP checker answers", { skip }, async () => {
  const none = () => undefined;
  const ask = async (c: ReturnType<typeof checker>, src: string, key: string) => {
    const diags = await c.check(src, key, none);
    const { bytes } = await c.compile(src, key, none);
    return { diags: diags.map((d) => d.message), bytes: bytes && [...bytes] };
  };
  const shared = checker();
  await ask(shared, caseText("arrays/u8-union-tag-band.vl"), "/tmp/minter.vl");
  const want = await ask(checker(), AFTER, "/tmp/after.vl");
  assertEq(await ask(shared, AFTER, "/tmp/after.vl"), want, "after another file");
});

// The seed caches a module's scan per (key, source), and the LSP commits an unchanged dependency
// by key alone, so a stale entry answers with the dependency's old types. The edit catches a cache
// that never invalidates; the revert, one that cannot get the first answer back.
const IMPORTER = 'import { pick } from "./util"\nconst r: i32 = pick()\nprint(r)\n';
const editAndRevert = async (check: (dep: string) => Promise<string> | string) => {
  const dep = (ty: string, v: string) => `export function pick(): ${ty} {\n  return ${v}\n}\n`;
  assertEq(await check(dep("i32", "1")), "", "the importer starts clean");
  const broken = await check(dep("f64", "1.5"));
  if (!broken.includes("f64")) throw new Error(`want a diagnostic naming f64, got: ${broken}`);
  assertEq(await check(dep("i32", "1")), "", "clean again after the revert");
};

test("instance-leak: a dependency's edit and its revert reach the LSP checker", { skip }, async () => {
  const c = checker();
  await editAndRevert(async (dep) => {
    c.bumpReaderGeneration();
    const read = (key: string) => key.endsWith("util.vl") ? dep : undefined;
    const ds = await c.check(IMPORTER, "/proj/main.vl", read);
    return ds.map((d) => d.message).join(" | ");
  });
});

test("instance-leak: a dependency's edit and its revert reach the seed's own scan cache", { skip }, async () => {
  const e = seedExports();
  await editAndRevert((dep) => {
    stageGraph(e, "/proj/main.vl", IMPORTER, () => dep);
    e.checkSrc();
    return diagsOf(e);
  });
});

// The lint has no types, so a check banks per `+` link whether its left operand was a string. One
// entry text is checked where `Widget` has its own `+` and where it is a string alias; the editor's
// lint is paired with neither, so it judges only the chain a string literal opens (line 3).
test("instance-leak: the editor's lint never reuses another check's typed `+` links", { skip }, async () => {
  const entry = 'import { mk } from "./w"\nconst v = mk("x") + "a" + "bb" + "ccc"\nprint(v)\n' +
    'print("<" + "a" + "b" + "c" + ">")\n';
  const ownPlus = "export type Widget = new { s: string }\n" +
    "export function mk(s: string): Widget {\n  const r: Widget = { s: s }\n  return r\n}\n" +
    'function "+"(self: Widget, other: string): Widget {\n  const r: Widget = { s: other }\n  return r\n}\n';
  const alias = "export type Widget = string\nexport function mk(s: string): Widget { return s }\n";
  const c = checker();
  for (const [dir, dep] of [["/proj", ownPlus], ["/other", alias]]) {
    await c.check(entry, `${dir}/main.vl`, (key) => key.endsWith("w.vl") ? dep : undefined);
    const lines = c.lint(entry).filter((d) => d.code === "prefer-interpolation")
      .map((d) => d.range.start.line);
    assertEq(lines, [3], `lines linted after checking under ${dir}`);
  }
});

// ── pairs and a sample of the corpus ─────────────────────────────────────────

/** How each program of `steps` compiles on one instance, a crash as its message. */
const inTurn = (steps: string[]): Result[] => {
  const e = seedExports();
  const out: Result[] = [];
  for (const src of steps) {
    try {
      out.push(compile(e, src));
    } catch (x) {
      // No host uses an instance again after a crash.
      out.push(`crash: ${x}`);
      break;
    }
  }
  return out;
};

const SET_BESIDE_STRING = "unions/layout-family-literal-set-beside-string.vl";
// A declared union and a nullable constant of the module.
const NULLABLE = 'type Circle = { kind: "circle", r: f64 }\ntype Rect   = { kind: "rect", w: f64 }\n' +
  "type Shape  = Circle | Rect\nconst gn: Circle | null = null\n";
// Results that are unions of values and of records, where the program after it has nullable ones.
const UNION_RESULTS = "type Cat = { meow: i32 }\ntype Dog = { woof: i32 }\n" +
  "function pick(b: boolean) {\n  if b { return { meow: 3 } }\n  return { woof: 4 }\n}\n" +
  'function val(b: boolean) {\n  if b { return 5 }\n  return "s"\n}\n' +
  "const e = pick(true)\nif e is Cat { print(e.meow) }\nconst v = val(false)\nif v is string { print(v) }\n";
const SPREADS = "const s = [{ x: 1 }, null]\nconst v = [...s, { x: 2.5 }]\nprint((v[0] ?? { x: 0.0 }).x + 0.25)\n" +
  "print(v[1] == null)\nprint((s[0] ?? { x: 0.0 }).x + 0.25)\nprint((s[0] ?? { x: 0 }).x)\nconst e = s[0]\n" +
  "if e != null { print(e.x + 0.25) }\nconst a: { x: f64 } | null = { x: 2.5 }\nconst s2 = [{ x: 1 }, null]\n" +
  "const w = [a, ...s2]\nprint((w[1] ?? { x: 0.0 }).x + 0.25)\nconst s3 = [{ x: 1 }]\nconst u = [...s3, { x: 2.5 }]\n" +
  "print((s3.pop() ?? { x: 0.0 }).x + 0.25)\nprint(u.length)\n";

// A program, and one that compiled otherwise after it once: each a path under tests/cases or the program's text.
const PAIRS: [string, string][] = [
  [NULLABLE, "unions/paren-narrowed-receiver-read.vl"],
  ["unions/paren-narrowed-receiver-read.vl", NULLABLE],
  ["conditionals/tail-if-value-less-arm.vl", "eval-order/binary-operands.vl"],
  [UNION_RESULTS, "closures/closure-nullable-array-factory.vl"],
  [
    SET_BESIDE_STRING,
    'type A = { v: i32 }\ntype C = { v: i32, s: string }\nconst x: C = { v: 7, s: "a" }\nconst z: A = x\n' +
      "print(z.v)\nprint(x.s)\n",
  ],
  [
    SET_BESIDE_STRING,
    "type A = { v: i32 }\ntype B = { s: string }\ntype C = { v: i32, s: string }\n" +
      'function g(a: A | B): string { match a { A => { return "A" }, B => { return "B" } } }\n' +
      'const x: C = { v: 7, s: "a" }\nconst y: B = x\nconst z: A = x\nprint(g(y))\nprint(g(z))\nprint(g(x))\n',
  ],
  [
    "closures/record-seeded-by-hole-param-field-written-with-named-fn.vl",
    "closures/uncalled-hole-fn-param-written-in-closure.vl",
  ],
  [
    "std/generic-closure-forward.vl",
    "function k<T>(x: T): T { return x }\nfunction mk() { return k }\nconst r = { f: mk(), g: 7 }\n" +
      'function get() { return r }\nprint(r.f(1))\nprint(r.f("z"))\nprint(get().g)\nconst r2 = { f: mk(), g: 7 }\n' +
      "const xs = [r2]\n",
  ],
  ["index/operator-in-function-bodies.vl", "closures/empty-map-and-set-per-instance-of-hole-template.vl"],
  ["closures/conv-entry-record-row-shared-with-another-record-type.vl", "lists/list-get-sweep-nested-arg-record.vl"],
  [
    SPREADS,
    "type R = { k: f64[] }\ntype S = { k: f64[], m: f64 }\ntype T = { k: i32[], m: i32 }\ntype B = { k: boolean }\n" +
      'type I = { h: i32 }\ntype N = { k: string }\ntype K = "a" | "b"\ntype L = { j: K }\n' +
      "function assigned() {\n  let v: R = { k: [1.5] }\n  v = { k: [1, 2] }\n  return v.k[1] / 4.0\n}\n" +
      "function mk() { return { k: [1, 2] } }\n" +
      "function assignedTwo() {\n  let v: S = { k: [1.5], m: 1.5 }\n  v = { k: [3], m: 1 }\n  return v.k[0] / 2.0\n}\n" +
      "function mkT(): T { return { k: [5], m: 6 } }\n" +
      "function main() {\n  print(assigned())\n  const r: R = mk()\n  print(r.k[1] / 4.0)\n" +
      "  print(assignedTwo() + mkT().m - 6.0)\n  const b: B = { k: true }\n  const n = { k: 7 }\n  print(n.k)\n" +
      "  print(b.k)\n  const xs = [1, 2]\n  const li = { h: xs }\n}\nmain()\n",
  ],
  [
    "generics/hole-call-of-generic-at-its-own-instance.vl",
    "function add(a, b) { return a + b }\n" +
      'function apply2(g) {\n  print(g(1, 2))\n  print(g("x", "y"))\n}\n' +
      'function apply3(g) {\n  print(g(10, 20))\n  print(g("p", "q"))\n}\n' +
      "const fs = [apply2, apply3]\nlet i = 0\nwhile i < fs.length {\n  fs[i](add)\n  i = i + 1\n}\n",
  ],
];

test("instance-leak: each pair compiles its second program as a fresh instance does", { skip }, () => {
  const bad: string[] = [];
  for (const pair of PAIRS) {
    const [first, second] = programs([["first", pair[0]], ["second", pair[1]]]);
    for (const p of [first, second]) if (typeof fresh(p) === "string") bad.push(`${p.name}: ${fresh(p)}`);
    // The first one several times, as what it leaves may add up.
    const d = difference(inTurn([...Array(8).fill(first.src), second.src]).at(-1)!, fresh(second));
    if (d !== "") bad.push(`${second.name}\n  after ${first.name}\n  ${d}`);
  }
  if (bad.length > 0) throw new Error(bad.join("\n"));
});

/** The names a leak can meet again: `T:` the types that `src` declares, and `F:` the fields on the first line of each. */
const declaredNames = (src: string): string[] => {
  const out = new Set<string>();
  for (const [, type, body] of src.matchAll(/\btype\s+(\w+)\s*(?:<[^>]*>)?\s*=\s*([^\n]*)/g)) {
    out.add(`T:${type}`);
    for (const [, field] of body.matchAll(/(\w+)\s*\??:/g)) out.add(`F:${field}`);
  }
  return [...out];
};

// Each case after the two that share the most names with it, and after one other. `$VL_SHARED_EVERY=1` takes the whole
// corpus, for a change to state that an instance keeps.
test("instance-leak: a sample of the corpus after programs with the same names", { skip }, () => {
  const cases = join(ROOT, "tests/cases");
  const paths = readdirSync(cases, { recursive: true, encoding: "utf8" }).filter((p) => p.endsWith(".vl")).sort();
  const corpus = paths.map((name) => ({ name, src: caseText(name) }))
    .filter((p) => !/^\s*import\b/m.test(p.src) && !p.src.includes("// file:"));
  if (corpus.length < 1000) throw new Error(`want the corpus, got ${corpus.length} programs`);
  const holders = new Map<string, number[]>();
  const names = corpus.map((p, i) => {
    const ns = declaredNames(p.src);
    for (const n of ns) holders.set(n, [...holders.get(n) ?? [], i]);
    return ns;
  });
  const every = Number(process.env.VL_SHARED_EVERY ?? 80);
  const bad: string[] = [];
  for (let i = 0; i < corpus.length; i += every) {
    const shared = new Map<number, number>();
    for (const n of names[i]) for (const j of holders.get(n)!) if (j !== i) shared.set(j, (shared.get(j) ?? 0) + 1);
    const before = [...shared].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 2).map(([j]) => j);
    before.push((i + 1 + (i * 2654435761) % (corpus.length - 1)) % corpus.length);
    const [want] = inTurn([corpus[i].src]);
    for (const j of before) {
      const got = inTurn([corpus[j].src, corpus[i].src]);
      const d = got.length < 2 ? "" : difference(got[1], want);
      if (d !== "") bad.push(`${corpus[i].name}\n  after ${corpus[j].name}\n  ${d}`);
    }
  }
  if (bad.length > 0) throw new Error(bad.join("\n"));
});
