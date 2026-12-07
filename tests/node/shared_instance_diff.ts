// A program compiles the same on a reused instance as on a fresh one (the LSP, the playground and
// the case suite reuse one). Two arms: PINNED pairs a leak was once found on, each a predecessor and
// a victim; and a SAMPLE of the corpus (every 80th import-free case), each after its colliding
// predecessors and one random one (tests/support/sharedInstanceDiff.ts). The whole corpus runs on
// the sweep (`scripts/shared-instance-diff.ts`). Loads the real seed; absent, the suite self-ignores.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists, ROOT } from "./support/tree.ts";
import {
  compileSig,
  corpus,
  diffAfter,
  predecessors,
  type Prog,
} from "./support/sharedInstanceDiff.ts";

const ignore = !exists(COMPILER);
const module = ignore
  ? undefined
  : new WebAssembly.Module(readFileSync(COMPILER));

// D18108: the record storage rule's flag, left set by the first program, refused the second's lift.
// Instance registry: the elaboration read the first program's instances before `monomorphize`
// refilled them, so the second's uncalled hole functions lost their stub.
// D18242: the fresh-container tables a hole template's later calls read, keyed by
// callee node, outlived the first program, so the second's `bound` shared one `Map()` across calls.
// Open-argument instances: `monoArgInstFe`, cleared only when the emit passes began, was read by the
// second program's elaboration at the first program's call nodes; its emit refused a ref type.
// Spread links: `elabSpreadInner`, cleared only by `elabRun`, kept the first program's minted
// spread runs, so the second's literal at one of their node indices was built at a record row
// (alone rc=0, shared rc=3 "convert list -> record"). Both inline: the collision is index-exact.
// D18870: the conversion entries, cleared only where the representation decision ran, kept the first
// program's thunks for a second program with no closure decision (alone rc=0, shared rc=3 "the IR
// did not build a conversion thunk").
// Carried set reps: `elabSetRepCarried`, cleared only when the emit passes prepared a program, was
// read by the second program's check-time instance keys (`psArgKey` < `elabKeyStrFor`) at the
// first program's set ids; the stale type index trapped `tyAt` (alone rc=0, shared trap).
const PINNED: { name: string; before: string; beforeSrc?: string; victim: string }[] = [
  {
    name: "D18108",
    before: "tests/cases/unions/layout-family-literal-set-beside-string.vl",
    victim: `type A = { v: i32 }
type C = { v: i32, s: string }
const x: C = { v: 7, s: "a" }
const z: A = x
print(z.v)
print(x.s)
`,
  },
  {
    name: "instance registry",
    before:
      "tests/cases/closures/record-seeded-by-hole-param-field-written-with-named-fn.vl",
    victim: readFileSync(
      `${ROOT}/tests/cases/closures/uncalled-hole-fn-param-written-in-closure.vl`, "utf8",
    ),
  },
  {
    name: "open-argument instances",
    before: "tests/cases/std/generic-closure-forward.vl",
    victim: `function k<T>(x: T): T { return x }
function mk() { return k }
const r = { f: mk(), g: 7 }
function get() { return r }
print(r.f(1))
print(r.f("z"))
print(get().g)
const r2 = { f: mk(), g: 7 }
const xs = [r2]
`,
  },
  {
    name: "D18242",
    before: "tests/cases/index/operator-in-function-bodies.vl",
    victim: readFileSync(
      `${ROOT}/tests/cases/closures/empty-map-and-set-per-instance-of-hole-template.vl`, "utf8",
    ),
  },
  {
    name: "D18870",
    before: "tests/cases/closures/conv-entry-record-row-shared-with-another-record-type.vl",
    victim: readFileSync(
      `${ROOT}/tests/cases/lists/list-get-sweep-nested-arg-record.vl`, "utf8",
    ),
  },
  {
    name: "spread links",
    before: "spread links before",
    beforeSrc: `const s = [{ x: 1 }, null]
const v = [...s, { x: 2.5 }]
print((v[0] ?? { x: 0.0 }).x + 0.25)
print(v[1] == null)
print((s[0] ?? { x: 0.0 }).x + 0.25)
print((s[0] ?? { x: 0 }).x)
const e = s[0]
if e != null { print(e.x + 0.25) }
const a: { x: f64 } | null = { x: 2.5 }
const s2 = [{ x: 1 }, null]
const w = [a, ...s2]
print((w[1] ?? { x: 0.0 }).x + 0.25)
const s3 = [{ x: 1 }]
const u = [...s3, { x: 2.5 }]
print((s3.pop() ?? { x: 0.0 }).x + 0.25)
print(u.length)
`,
    victim: `type R = { k: f64[] }
type S = { k: f64[], m: f64 }
type T = { k: i32[], m: i32 }
type B = { k: boolean }
type I = { h: i32 }
type N = { k: string }
type K = "a" | "b"
type L = { j: K }
function assigned() {
  let v: R = { k: [1.5] }
  v = { k: [1, 2] }
  return v.k[1] / 4.0
}
function mk() { return { k: [1, 2] } }
function assignedTwo() {
  let v: S = { k: [1.5], m: 1.5 }
  v = { k: [3], m: 1 }
  return v.k[0] / 2.0
}
function mkT(): T { return { k: [5], m: 6 } }
function main() {
  print(assigned())
  const r: R = mk()
  print(r.k[1] / 4.0)
  print(assignedTwo() + mkT().m - 6.0)
  const b: B = { k: true }
  const n = { k: 7 }
  print(n.k)
  print(b.k)
  const xs = [1, 2]
  const li = { h: xs }
}
main()
`,
  },
  {
    name: "set-rep-carried",
    before: "tests/cases/generics/hole-call-of-generic-at-its-own-instance.vl",
    victim: `// @run
// @log 3
// @log xy
// @log 30
// @log pq
// A second delivery: the list read at a computed index, the argument called at \`i32\` and at
// \`string\` (D7183).
function add(a, b) { return a + b }
function apply2(g) {
  print(g(1, 2))
  print(g("x", "y"))
}
function apply3(g) {
  print(g(10, 20))
  print(g("p", "q"))
}
const fs = [apply2, apply3]
let i = 0
while i < fs.length {
  fs[i](add)
  i = i + 1
}
`,
  },
];

test("shared instance: each pinned pair compiles its victim as a fresh instance does", { skip: ignore }, () => {
    const bad: string[] = [];
    for (const p of PINNED) {
      const progs: Prog[] = [
        {
          path: p.before,
          src: p.beforeSrc ?? readFileSync(`${ROOT}/${p.before}`, "utf8"),
          names: new Set(),
        },
        { path: `${p.name} victim`, src: p.victim, names: new Set() },
      ];
      const fresh = new WebAssembly.Instance(module!, {})
        .exports as unknown as Record<
          string,
          (...a: number[]) => number
        >;
      if (!compileSig(fresh, p.victim).startsWith("rc=0")) {
        throw new Error(
          `want: ${p.name}'s victim compiles alone; got: it does not`,
        );
      }
      bad.push(...diffAfter(module!, progs, 1, [0]));
    }
    if (bad.length > 0) {
      throw new Error(`want: no disagreement; got:\n${bad.join("\n")}`);
    }
  });

test("shared instance: a corpus sample compiles as on a fresh instance after colliding programs", { skip: ignore }, () => {
    const progs = corpus(`${ROOT}/tests/cases`);
    if (progs.length < 1000) {
      throw new Error(`want: the corpus; got: ${progs.length} programs`);
    }
    const bad: string[] = [];
    for (let i = 0; i < progs.length; i += 80) {
      bad.push(...diffAfter(module!, progs, i, predecessors(progs, i, 3, 1)));
    }
    if (bad.length > 0) {
      throw new Error(`want: no disagreement; got:\n${bad.join("\n")}`);
    }
  });
