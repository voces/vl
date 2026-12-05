// A generator of well-typed VL programs over generic instances and union delivery: a generic or
// hole function instanced at one to three types, its value delivered into a union's place, and read
// back through `is`, `match` or a null test. Each program is one tuple of those axes, named by it.
// The oracle supplies every expectation, including which arm a record takes (DECISIONS.md, D17977:
// exact fit, then the static type it was delivered at, then the first width-conforming arm).
// Kind: generator
//
//   node scripts/oracle/gen_inst.ts <out-dir> [--set pairwise|all] [--list]

import { mkdirSync, writeFileSync } from "node:fs";
import process from "node:process";
import { pairwiseBy } from "./gen_fnval.ts";
import { fileURLToPath } from "node:url";

export const AXES = {
  generic: ["gdecl", "hole", "glist", "gmk", "gfnval", "glitw", "glitneg", "gjoin", "gnarrow", "gempty", "gemptymap"],
  instances: ["one", "two", "three", "same"],
  itype: ["i32", "f64", "string", "rec", "wide", "wider", "nom"],
  union: ["null", "prim", "width", "nominal", "three"],
  delivery: ["bind", "arg", "ret", "field", "elem", "ifjoin", "redeliver"],
  test: ["is", "match", "nullchk", "fieldread"],
  frame: ["top", "fn", "fn2"],
} as const;
export type Axis = keyof typeof AXES;
export type Tuple = { [K in Axis]: (typeof AXES)[K][number] };
const AXIS_NAMES = Object.keys(AXES) as Axis[];
type IType = Tuple["itype"];

// The record types every program declares: `P` and `W` a width pair, `C` wider than both, `N` a
// nominal twin of `P`, which never width-conforms and is built only at its own name.
const TYPES = [
  "type P = { a: i32 }",
  "type W = { a: i32, b: string }",
  "type C = { a: i32, b: string, c: i32 }",
  "type N = new { a: i32 }",
  "function mkN(a: i32): N {\n  const n: N = { a: a }\n  return n\n}",
];
// Each instance type's literal, and the static type a re-delivery names.
const LIT: Record<IType, string> = {
  i32: "7",
  f64: "2.5",
  string: '"s"',
  rec: "{ a: 1 }",
  wide: '{ a: 2, b: "w" }',
  wider: '{ a: 3, b: "c", c: 9 }',
  nom: "mkN(4)",
};
const STATIC: Record<IType, string> = { i32: "i32", f64: "f64", string: "string", rec: "P", wide: "W", wider: "C", nom: "N" };
const IS_REC: Record<IType, boolean> = { i32: false, f64: false, string: false, rec: true, wide: true, wider: true, nom: true };

// A union's arms for a value of instance type `t`, in declared order; [] where `t` cannot reach it.
// A record reaches a width union by any width-conforming arm; a nominal one only as itself. `P | N`
// is refused by the design (a newtype is erased to its base, so `is` cannot tell them apart), so the
// nominal union pairs `N` with a scalar.
function armsOf(u: Tuple["union"], t: IType): string[] {
  switch (u) {
    case "null": return [STATIC[t], "null"];
    case "prim": return t === "i32" || t === "string" ? ["i32", "string"] : [];
    case "width": return t === "rec" || t === "wide" || t === "wider" ? ["P", "W"] : [];
    case "nominal": return t === "nom" || t === "string" ? ["N", "string"] : [];
    case "three": return t === "i32" || t === "string" || t === "rec" ? ["i32", "string", "P"] : [];
  }
}

// The instance types a tuple calls its generic at, the first being its own `itype`; the rest
// are the next types (in AXES order) that reach the same union, so every instance is deliverable.
function instanceTypes(t: Tuple): IType[] {
  const all = AXES.itype.filter((x) => armsOf(t.union, x).length > 0);
  const i = all.indexOf(t.itype);
  const next = (k: number) => all[(i + k) % all.length];
  switch (t.instances) {
    case "one": return [t.itype];
    case "same": return [t.itype, t.itype];
    case "two": return [t.itype, next(1)];
    case "three": return [t.itype, next(1), next(2)];
  }
}

export function legal(t: Tuple): boolean {
  if (armsOf(t.union, t.itype).length === 0) return false;
  const ts = instanceTypes(t);
  if (t.instances !== "one" && t.instances !== "same" && new Set(ts).size < ts.length) return false;
  // A null test reads a nullable union; a field read needs a record arm.
  if (t.test === "nullchk" && t.union !== "null") return false;
  if (t.test === "fieldread" && !ts.some((x) => IS_REC[x])) return false;
  // `gmk`'s value is a record's field, `.v`: a nominal value is not a literal there.
  if (t.generic === "gmk" && ts.includes("nom")) return false;
  // A literal joins `[x, 7]` only at a numeric instance; `gjoin`'s value is `T | string`.
  if ((t.generic === "glitw" || t.generic === "glitneg") && !ts.every((x) => x === "i32" || x === "f64")) return false;
  if (t.generic === "gjoin" && !ts.every((x) => armsOf(t.union, x).includes("string"))) return false;
  // A re-delivery holds the value at its instance type first, which `T | string` is not.
  if (t.generic === "gjoin" && t.delivery === "redeliver") return false;
  return true;
}

// The last seven reach the template facts substitution cannot express, each named by its census
// group (inst-substitution-census-2026-11-30.md): a hole function value argument (A1), a literal
// beside `T` in one list (C2, and C5 under arithmetic), a valued join of `T[]` with `string[]` (C6),
// a narrowing over a hole list handed an unwritten `[]` (C7), and an unwritten `[]` or `Map()`
// beside an annotated twin at the same element.
const GENERIC: Record<Tuple["generic"], string> = {
  gdecl: "function g<T>(x: T): T { return x }",
  hole: "function g(x) { return x }",
  glist: "function g<T>(xs: T[]): T { return xs[0] }",
  gmk: "function g<T>(x: T): { v: T } { return { v: x } }",
  gfnval: "function g(f, x) { return f(x) }",
  glitw: "function g<T>(x: T) {\n  const l = [x, 7]\n  return l[0]\n}",
  glitneg: "function g(x) {\n  const l = [x, 7]\n  return -l[0]\n}",
  gjoin: "function g<T>(xs: T[], ys: string[], k: i32) {\n  return match k { 0 => ys, _ => xs }\n}",
  gnarrow: "function g(v, y) {\n  if v is string[] { if v.length > 0 { return y } }\n  return y\n}",
  gempty: "function g<T>(xs: T[], y: T): T {\n  if xs.length > 0 { return xs[0] }\n  return y\n}",
  gemptymap: "function g<T>(m: {[string]: T}, y: T): T { return m[\"k\"] ?? y }",
};
function valueOf(t: Tuple, ty: IType, k: number): string {
  const l = LIT[ty];
  switch (t.generic) {
    case "gdecl": case "hole": case "glitw": case "glitneg": return `g(${l})`;
    case "glist": return `g([${l}])`;
    case "gmk": return `g(${l}).v`;
    case "gfnval": return `g((a) => a, ${l})`;
    case "gjoin": return `g([${l}], ["j"], 1)[0]`;
    case "gnarrow": case "gempty": case "gemptymap": return `g(e${k}, g(f${k}, ${l}))`;
  }
}
// The statements a value needs first: the unwritten container and its written twin.
function preludeOf(t: Tuple, ty: IType, k: number): string[] {
  switch (t.generic) {
    case "gnarrow": return [`const e${k} = []`, `const f${k} = ["x"]`];
    case "gempty": return [`const e${k} = []`, `const f${k}: ${STATIC[ty]}[] = [${LIT[ty]}]`];
    case "gemptymap":
      return [`const e${k} = Map()`, `const f${k}: {[string]: ${STATIC[ty]}} = Map()`, `f${k}["k"] = ${LIT[ty]}`];
    default: return [];
  }
}

// The statements that read `u`, of union type with `arms`, and print the arm it takes.
function test(t: Tuple, u: string, arms: string[], ind: string): string[] {
  const name = (a: string) => `"${a}"`;
  switch (t.test) {
    case "is":
      return [ind + arms.map((a, i) => `${i ? "else " : ""}if ${u} is ${a} { print(${name(a)}) }`).join(" ")];
    case "match":
      return [`${ind}match ${u} {`, ...arms.map((a) => `${ind}  ${a} => print(${name(a)})`), `${ind}}`];
    case "nullchk":
      return [`${ind}if ${u} != null { print("some") } else { print("none") }`];
    case "fieldread": {
      // An instance with no record arm has no field to read: it prints its fallback directly.
      const rec = arms.filter((a) => a !== "null" && a !== "i32" && a !== "string" && a !== "f64");
      if (rec.length === 0) return [`${ind}print(${name("other")})`];
      return [ind + [...rec.map((a, i) => `${i ? "else " : ""}if ${u} is ${a} { print(${u}.a) }`), `else { print(${name("other")}) }`].join(" ")];
    }
  }
}

// One instance's delivery into its union and the test, as statements and any declarations.
function block(t: Tuple, ty: IType, k: number, ind: string): { decls: string[]; body: string[] } {
  const arms = armsOf(t.union, ty);
  const U = arms.join(" | ");
  const v = valueOf(t, ty, k);
  const u = `u${k}`;
  const decls: string[] = [];
  const pre = preludeOf(t, ty, k);
  // A returned value's prelude is the returning function's; every other one precedes its use.
  const body: string[] = t.delivery === "ret" ? [] : pre.map((l) => ind + l);
  switch (t.delivery) {
    case "bind": body.push(`${ind}const ${u}: ${U} = ${v}`, ...test(t, u, arms, ind)); break;
    case "arg":
      decls.push(`function use${k}(${u}: ${U}) {`, ...test(t, u, arms, "  "), "}");
      body.push(`${ind}use${k}(${v})`);
      break;
    case "ret":
      decls.push(pre.length ? [`function mk${k}(): ${U} {`, ...pre.map((l) => "  " + l), `  return ${v}`, "}"].join("\n") : `function mk${k}(): ${U} { return ${v} }`);
      body.push(`${ind}const ${u} = mk${k}()`, ...test(t, u, arms, ind));
      break;
    case "field":
      body.push(`${ind}const r${k}: { u: ${U} } = { u: ${v} }`, `${ind}const ${u} = r${k}.u`, ...test(t, u, arms, ind));
      break;
    case "elem":
      body.push(`${ind}const xs${k}: (${U})[] = [${v}]`, `${ind}for ${u} in xs${k} {`, ...test(t, u, arms, ind + "  "), `${ind}}`);
      break;
    case "ifjoin":
      body.push(`${ind}const ${u}: ${U} = if ${k} >= 0 { ${v} } else { ${v} }`, ...test(t, u, arms, ind));
      break;
    // Tier 2: the value is held at its instance type's static name first, then delivered.
    case "redeliver":
      body.push(`${ind}const y${k}: ${STATIC[ty]} = ${v}`, `${ind}const ${u}: ${U} = y${k}`, ...test(t, u, arms, ind));
      break;
  }
  return { decls, body };
}

export function tupleName(t: Tuple): string {
  return AXIS_NAMES.map((a) => t[a]).join("-");
}

export function program(t: Tuple): string {
  const top: string[] = [`// ${tupleName(t)}`, ...TYPES, GENERIC[t.generic]];
  const decls: string[] = [];
  const body: string[] = [];
  const ind = t.frame === "top" ? "" : "  ";
  instanceTypes(t).forEach((ty, k) => {
    const b = block(t, ty, k, ind);
    decls.push(...b.decls);
    body.push(...b.body);
  });
  if (t.frame === "top") return [...top, ...decls, ...body].join("\n") + "\n";
  // `fn2` calls the frame at two keys, so the frame itself has two instances.
  const head = t.frame === "fn2" ? "function run(k) {" : "function run() {";
  const calls = t.frame === "fn2" ? ["run(1)", 'run("k")'] : ["run()"];
  return [...top, ...decls, head, ...body, "}", ...calls].join("\n") + "\n";
}

export function allTuples(): Tuple[] {
  let acc: Partial<Tuple>[] = [{}];
  for (const a of AXIS_NAMES) acc = acc.flatMap((p) => AXES[a].map((v) => ({ ...p, [a]: v })));
  return (acc as Tuple[]).filter(legal);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args[0];
  const flag = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const set = flag("--set", "pairwise");
  const all = allTuples();
  const tuples = set === "all" ? all : set === "pairwise" ? pairwiseBy(all, AXIS_NAMES) : (() => { throw new Error(`--set: want pairwise|all, got ${set}`); })();
  if (args.includes("--list")) {
    for (const t of tuples) console.log(tupleName(t));
    console.error(`gen_inst: ${tuples.length} of ${all.length} legal tuples`);
    process.exit(0);
  }
  mkdirSync(dir, { recursive: true });
  for (const t of tuples) writeFileSync(`${dir}/gi_${tupleName(t)}.vl`, program(t));
}
