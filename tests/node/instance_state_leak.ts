// One `WebAssembly.Instance` compiling many programs, graded against a fresh instance per program.
//
// Emitter state that one compile sets and the next does not reset makes the emitted bytes depend
// on what the instance compiled before: the editor's server, the playground, and an `-O` build
// whose first module the emitter refuses. The invariant names no particular
// state: a program compiles to the same bytes after any other program as on a fresh instance.
// Every fresh module is run on V8 once; a shared-instance module with equal bytes needs no run.
// The audit of the emitter's module-scope state is docs/internals/emitter-module-state.md.
//
// Run: node --test tests/node/instance_state_leak.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { nativeRun } from "./support/nativeRun.ts";
import { seedExports } from "./support/sharedInstance.ts";
import { readStd, stageGraph } from "./support/stdGraph.ts";
import { assertEq, COMPILER, ROOT, SEED_SKIP } from "./support/vl.ts";
import { NEW_CORE } from "./support/lsp.ts";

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
  e.modReset();
  if (/^import /m.test(src)) stageGraph(e, "entry.vl", src, readStd);
  e.srcReset();
  for (const ch of src) e.srcPush(ch.codePointAt(0)!);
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
  const src = NEW_CORE ? 'const x: i32 = "no"\n' : caseText("known/D18639-two-unions-record-arms-differ-literal.vl");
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
