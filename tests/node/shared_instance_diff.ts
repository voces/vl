// A program compiles the same on a reused instance as on a fresh one (the LSP, the playground and
// the case suite reuse one). Two arms: PINNED pairs a leak was once found on, each a predecessor and
// a victim; and a SAMPLE of the corpus (every 40th import-free case), each after its colliding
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
const PINNED: { name: string; before: string; victim: string }[] = [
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
];

test("shared instance: each pinned pair compiles its victim as a fresh instance does", { skip: ignore }, () => {
    const bad: string[] = [];
    for (const p of PINNED) {
      const progs: Prog[] = [
        {
          path: p.before,
          src: readFileSync(`${ROOT}/${p.before}`, "utf8"),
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
    for (let i = 0; i < progs.length; i += 40) {
      bad.push(...diffAfter(module!, progs, i, predecessors(progs, i, 3, 1)));
    }
    if (bad.length > 0) {
      throw new Error(`want: no disagreement; got:\n${bad.join("\n")}`);
    }
  });
