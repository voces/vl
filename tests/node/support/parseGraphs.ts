// Four module graphs around one `lib.vl`, for the suites that hold a module's parse apart from
// the graph it is parsed in. lib.vl is parsed first in A; after `other.vl`, which links the extern
// `hostTick` first, in B; after two modules in C; and after `flag.vl`, which sets every parse
// flag and lib.vl none, in D.
import { stageGraph } from "./stdGraph.ts";

export type Seed = Record<string, (...a: number[]) => number>;
export type Graph = { name: string; key: string; entry: string; dep: (k: string) => string | undefined };

export const LIB_KEY = "/proj/lib.vl";
export const FLAG_KEY = "/proj/flag.vl";

export const LIB = `extern function hostTick(a: i32): i32
extern let hostFlag: i32

type Box<T> = { v: T }
type Circle = { r: f64 }
type Square = { s: f64 }
export type Shape = Circle | Square

export function area(s: Shape): f64 {
  return match s {
    Circle => 3.0 * s.r * s.r
    Square => s.s * s.s
  }
}

export function wrap<T>(x: T): Box<T> { return { v: x } }

export function tick(n: i32): i32 {
  type Local = { k: i32 }
  const l: Local = { k: n }
  const xs: i32[] = [1, 2, ...[3]]
  let t = 0
  for x in xs { t = t + x }
  return hostTick(l.k + t + hostFlag) + wrap<i32>(n).v
}
`;

const FLAG = `export function flagged(n: i32): i32 {
  const f: (x: i32) => i32 = (k) => k + 1
  const v = @B {
    if f(n) > 0 { break @B 7 }
    0
  }
  return v + n
}
`;

const OTHER = `extern function hostTick(a: i32): i32
type Pair = { a: i32, b: i32 }
export function twice(n: i32): i32 {
  const p: Pair = { a: n, b: n }
  return hostTick(p.a + p.b)
}
`;

const MID = `import { zz } from "./zed"
import { tick, area } from "./lib"
export function both(n: i32): i32 { return zz(n) + tick(n) }
`;

const ZED = `extern let hostFlag: i32
export function zz(n: i32): i32 {
  let s = 0
  for i in 0 to n { s = s + i + hostFlag }
  return s
}
`;

/** The graph of `/proj/main.vl`, whose imports resolve to `deps`. */
export const graph = (name: string, entry: string, deps: Record<string, string>): Graph => (
  { name, key: "/proj/main.vl", entry, dep: (k) => deps[k] }
);

const lib = { [LIB_KEY]: LIB };
export const GRAPHS: Graph[] = [
  graph("A", 'import { tick } from "./lib"\nprint(tick(1))\n', lib),
  graph(
    "B",
    'import { twice } from "./other"\nimport { tick } from "./lib"\nprint(twice(tick(2)))\n',
    { ...lib, "/proj/other.vl": OTHER },
  ),
  graph("C", 'import { both } from "./mid"\nprint(both(3))\n', {
    ...lib,
    "/proj/mid.vl": MID,
    "/proj/zed.vl": ZED,
  }),
  graph(
    "D",
    'import { flagged } from "./flag"\nimport { tick } from "./lib"\nprint(tick(flagged(1)))\n',
    { ...lib, [FLAG_KEY]: FLAG },
  ),
];

/** Stages `g` on `exp`; every import must resolve. */
export const stage = (exp: Seed, g: Graph): void =>
  stageGraph(exp, g.key, g.entry, (k) => {
    const src = g.dep(k);
    if (src === undefined) throw new Error(`graph ${g.name}: no source for ${k}`);
    return src;
  });

/** The UTF-8 text of `len` bytes read one at a time. */
export const readStr = (len: number, at: (j: number) => number): string =>
  new TextDecoder().decode(Uint8Array.from({ length: len }, (_, j) => at(j)));

/** Throws with the first line where `got` leaves `want`. */
export const sameText = (what: string, got: string, want: string): void => {
  if (got === want) return;
  const [g, w] = [got.split("\n"), want.split("\n")];
  const at = [...w, ""].findIndex((l, i) => l !== g[i]);
  throw new Error(`${what}, line ${at + 1}: want ${w[at]} / got ${g[at]}`);
};
