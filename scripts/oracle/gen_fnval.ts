// A generator of well-typed VL programs over one function-holding place: where the value is held,
// which members reach it, how it is rewritten, where it is read and at how many signatures. Each
// program is one tuple of those axes; the file name carries the tuple, so a verdict groups by it.
// Like gen_hof.ts the programs carry no expectation; the oracle supplies it.
// Kind: generator
//
//   node scripts/oracle/gen_fnval.ts <out-dir> [--set pairwise|all|none] [--seed S]
//                                           [--compose N] [--list]
// `--set pairwise` (the default) writes a fixed set covering every pair of axis values; `all` the
// whole filtered product; `none` neither. `--compose N` adds N programs whose holder is a path of
// two or three field and element steps (`[{ f: m }]` read as `a[0].f`), the other axes drawn at
// random from the legal tuples; `--seed` picks them. `--list` prints the tuples and writes nothing.

import { mkdirSync, writeFileSync } from "node:fs";
import process from "node:process";
import { Rng } from "./gen_hof.ts";
import { fileURLToPath } from "node:url";

export const AXES = {
  holder: ["param", "copy", "local", "modlet", "field", "elem"],
  members: ["one", "two", "mixed2", "mixed3", "same"],
  kind: ["hole", "generic", "closed", "lambda", "capture", "encl"],
  write: ["none", "direct", "closure", "nested", "twoclos", "after", "value", "pushbound", "pushcap", "pushlit", "pushnamed", "idxbound", "fieldbound"],
  delivery: ["call", "bind", "index", "forin", "field", "fields2", "nested", "map", "ret", "handed", "nullable", "accum", "hpush", "hset", "hfield", "hcall", "hsetd"],
  consumer: ["sig1", "sig2", "inert"],
  frame: ["top", "fn", "fn2"],
} as const;
export type Axis = keyof typeof AXES;
export type Tuple = { [K in Axis]: (typeof AXES)[K][number] };
const AXIS_NAMES = Object.keys(AXES) as Axis[];

// Two members of each kind, so "two" hands in different functions of one kind.
const KINDS = AXES.kind;
type Kind = (typeof KINDS)[number];
const MEMBERS: Record<Kind, [string, string]> = {
  hole: ["hdbl", "hinc"],
  generic: ["gid", "gsame"],
  closed: ["cdbl", "cinc"],
  lambda: ["(x: i32) => x * 3", "(x: i32) => x - 4"],
  capture: ["(x: i32) => x + kc", "(x: i32) => x * kc"],
  // A lambda capturing its maker's parameter, the maker instanced at two keys (a hole and a
  // generic argument), so one lifted lambda has two envs (fnrep-design §1.3's `env` column).
  encl: ["mk(hdbl)", "mk(gid)"],
};
const LIB = [
  "function hdbl(x) { return x + x }",
  "function hinc(x) { return x + 1 }",
  "function gid<A>(x: A): A { return x }",
  // Prints, so a write that swaps `gid` for it is seen: two identities would hide a lost write.
  "function gsame<A>(x: A): A {\n  print(\"g\")\n  return x\n}",
  "function cdbl(x: i32): i32 { return x * 2 }",
  "function cinc(x: i32): i32 { return x + 10 }",
  "function hcall(f, x) { return f(x) }",
  "function mk(g) { return (x: i32) => g(x) }",
];
// The helpers a handed-holder delivery hands its holder to, each with un-annotated parameters so
// the store or call is decided at the call's own types. Only that delivery's programs carry them.
const HANDED_LIB: Record<string, string[]> = {
  hpush: ["function putL(xs, g) { xs.push(g) }"],
  hset: ["function putM(m, g) { m.set(\"b\", g) }"],
  hfield: ["function putF(r, g) { r.f = g }"],
  hcall: ["function callL(xs, x) { return xs[0](x) }"],
};
// A kind is legal at f64 only if every member of it is.
const AT_F64: Record<Kind, boolean> = {
  hole: true,
  generic: true,
  closed: false,
  lambda: false,
  capture: false,
  encl: false,
};

// The members a tuple hands in, then the members its writes use, as source expressions.
function kindsOf(t: Tuple): Kind[] {
  const i = KINDS.indexOf(t.kind);
  const rot = (k: number) => KINDS[(i + k) % KINDS.length];
  switch (t.members) {
    case "one": case "two": case "same": return [t.kind];
    case "mixed2": return [t.kind, rot(1)];
    case "mixed3": return [t.kind, rot(1), rot(2)];
  }
}
function membersOf(t: Tuple): string[] {
  const ks = kindsOf(t);
  switch (t.members) {
    case "one": return [MEMBERS[t.kind][0]];
    case "two": return [MEMBERS[t.kind][0], MEMBERS[t.kind][1]];
    case "same": return [MEMBERS[t.kind][0], MEMBERS[t.kind][0]];
    default: return ks.map((k) => MEMBERS[k][0]);
  }
}
// A write's member is the second of the next kind the tuple already uses, or of its own kind.
function writeKind(t: Tuple): Kind {
  const ks = kindsOf(t);
  return ks[ks.length > 1 ? 1 : 0];
}
function writeMembers(t: Tuple): string[] {
  return [MEMBERS[writeKind(t)][1], MEMBERS[t.kind][1]];
}

// The design's own constraints, so every tuple left is a program `vl check` should accept.
export function legal(t: Tuple): boolean {
  if (t.consumer === "sig2" && !kindsOf(t).every((k) => AT_F64[k])) return false;
  // A holder that takes its members as arguments is a function; the frame is that function.
  const viaArgs = t.holder === "param" || t.holder === "copy" || t.holder === "field" || t.holder === "elem";
  if (viaArgs && t.frame !== "fn") return false;
  // A local holder starts from one member; more reach it only through a write.
  if ((t.holder === "local") && t.members !== "one") return false;
  // A write into the slot of the container a parameter holds needs that container: a list for
  // the list writes, a record for the field write.
  if (SLOT_LIST.has(t.write) && t.holder !== "elem") return false;
  if (t.write === "fieldbound" && t.holder !== "field") return false;
  // The direct set takes the holder as `run`'s own parameter, beside the map it sets into.
  if (t.delivery === "hsetd" && t.holder !== "param") return false;
  // An inert consumer reads nothing, so where it would read is not an axis.
  if (t.consumer === "inert" && t.delivery !== "call") return false;
  // An annotated destination carries one signature, so it cannot be read at two.
  if (t.consumer === "sig2" && t.delivery === "nullable") return false;
  // A `let` initialised from a generic keeps its generic type: what is written to it is generic too.
  if ((t.holder === "local" || t.holder === "modlet") && t.kind === "generic") {
    const later = [...kindsOf(t).slice(1), ...(t.write === "none" ? [] : [writeKind(t)])];
    if (later.some((k) => k !== "generic")) return false;
  }
  return true;
}

const ARGS = { sig1: ["3"], sig2: ["3", "2.5"], inert: [] as string[] } as const;

// The statements that read holder `h` and print, one block per consumer signature.
function deliver(t: Tuple, h: string, ind: string, fresh: () => string): string[] {
  const out: string[] = [];
  if (t.consumer === "inert") return [`${ind}print("inert")`];
  const args = ARGS[t.consumer];
  for (const x of args) {
    const v = fresh();
    const zero = x.includes(".") ? "0.0" : "0";
    switch (t.delivery) {
      case "call": out.push(`${ind}print(${h}(${x}))`); break;
      case "bind": out.push(`${ind}const ${v} = ${h}`, `${ind}print(${v}(${x}))`); break;
      case "index": out.push(`${ind}const ${v} = [${h}]`, `${ind}print(${v}[0](${x}))`); break;
      case "forin": out.push(`${ind}for f in [${h}] { print(f(${x})) }`); break;
      case "field": out.push(`${ind}const ${v} = { f: ${h} }`, `${ind}print(${v}.f(${x}))`); break;
      case "fields2": out.push(`${ind}const ${v} = { f: ${h}, g: ${h} }`, `${ind}print(${v}.f(${x}) + ${v}.g(${x}))`); break;
      case "nested": out.push(`${ind}const ${v} = { o: { f: ${h} } }`, `${ind}print(${v}.o.f(${x}))`); break;
      case "map": out.push(`${ind}const ${v} = Map()`, `${ind}${v}["a"] = ${h}`, `${ind}for k, f in ${v} { print(f(${x})) }`); break;
      case "ret": out.push(`${ind}const ${v} = () => ${h}`, `${ind}print(${v}()(${x}))`); break;
      case "handed": out.push(`${ind}print(hcall(${h}, ${x}))`); break;
      case "nullable": {
        const ty = x.includes(".") ? "f64" : "i32";
        out.push(`${ind}const ${v}: ((x: ${ty}) => ${ty}) | null = ${h}`, `${ind}if ${v} != null { print(${v}(${x})) }`);
        break;
      }
      case "accum": out.push(`${ind}let ${v} = ${zero}`, `${ind}${v} = ${v} + ${h}(${x})`, `${ind}print(${v})`); break;
      // The holder is handed to a helper that stores the member into it, or calls through it.
      case "hpush": out.push(`${ind}const ${v} = [${h}]`, `${ind}putL(${v}, ${h})`, `${ind}print(${v}[1](${x}))`); break;
      case "hset": out.push(`${ind}const ${v} = Map()`, `${ind}${v}["a"] = ${h}`, `${ind}putM(${v}, ${h})`, `${ind}for k, f in ${v} { print(f(${x})) }`); break;
      case "hfield": out.push(`${ind}const ${v} = { f: ${h} }`, `${ind}putF(${v}, ${h})`, `${ind}print(${v}.f(${x}))`); break;
      case "hcall": out.push(`${ind}const ${v} = [${h}]`, `${ind}print(callL(${v}, ${x}))`); break;
      // The frame's own map parameter `m` takes the holder by a direct `.set` (D18122's shape).
      case "hsetd": out.push(`${ind}m.set("b", ${h})`, `${ind}for k, f in m { print(f(${x})) }`); break;
    }
  }
  return out;
}

// The writes into the slot of the container the parameter `a` holds, then read back from that slot
// (D18071's class): a bound hole lambda, a capturing one, a lambda literal, a named member, and the
// same bound lambda written at an index or a field.
const SLOT_LIST = new Set<string>(["pushbound", "pushcap", "pushlit", "pushnamed", "idxbound"]);

// The write, and whether it runs before the read (`after` runs it between a snapshot and the read).
function rewrite(t: Tuple, h: string, ind: string, fresh: () => string): { pre: string[]; snap?: string; post: string[] } {
  const [w1, w2] = writeMembers(t);
  switch (t.write) {
    case "none": return { pre: [], post: [] };
    case "direct": return { pre: [`${ind}${h} = ${w1}`], post: [] };
    case "closure": { const s = fresh(); return { pre: [`${ind}const ${s} = () => { ${h} = ${w1} }`, `${ind}${s}()`], post: [] }; }
    case "nested": {
      const s = fresh();
      return { pre: [`${ind}const ${s} = () => {`, `${ind}  const inner = () => { ${h} = ${w1} }`, `${ind}  inner()`, `${ind}}`, `${ind}${s}()`], post: [] };
    }
    case "twoclos": {
      const s1 = fresh(), s2 = fresh();
      return { pre: [`${ind}const ${s1} = () => { ${h} = ${w1} }`, `${ind}const ${s2} = () => { ${h} = ${w2} }`, `${ind}${s2}()`, `${ind}${s1}()`], post: [] };
    }
    // The read sees the value held before the write: the snapshot is a binding taken first.
    case "after": { const s = fresh(); return { pre: [`${ind}const ${s} = ${h}`], snap: s, post: [`${ind}${h} = ${w1}`] }; }
    case "value": { const s = fresh(); return { pre: [`${ind}const ${s} = (${h} = ${w1})`], snap: s, post: [] }; }
    case "pushbound": case "pushcap": case "idxbound": case "fieldbound": {
      const w = fresh(), s = fresh();
      const lam = t.write === "pushcap" ? "(x) => x + kc" : "(x) => x * 3";
      const write = t.write === "idxbound" ? `a[0] = ${w}` : t.write === "fieldbound" ? `a.f = ${w}` : `a.push(${w})`;
      const slot = t.write === "idxbound" ? "a[0]" : t.write === "fieldbound" ? "a.f" : "a[1]";
      return { pre: [`${ind}const ${w} = ${lam}`, `${ind}${write}`, `${ind}const ${s} = ${slot}`], snap: s, post: [] };
    }
    case "pushlit": case "pushnamed": {
      const s = fresh();
      return { pre: [`${ind}a.push(${t.write === "pushlit" ? "(x) => x * 3" : w1})`, `${ind}const ${s} = a[1]`], snap: s, post: [] };
    }
  }
}

export function tupleName(t: Tuple): string {
  return AXIS_NAMES.map((a) => t[a]).join("-");
}

// A composed holder: the steps from the argument to the place, `f` a field and `i` an element.
export type Path = ("f" | "i")[];

// The argument that puts member `m` at the end of `path`, and the read of it off `a`.
function pathArg(path: Path, m: string): string {
  let e = m;
  for (let i = path.length - 1; i >= 0; i--) e = path[i] === "f" ? `{ f: ${e} }` : `[${e}]`;
  return e;
}
function pathRead(path: Path): string {
  return "a" + path.map((st) => st === "f" ? ".f" : "[0]").join("");
}

export function program(t: Tuple, path: Path = []): string {
  let n = 0;
  const fresh = () => `v${n++}`;
  const body: string[] = [];
  const top: string[] = [`// ${tupleName(t)}`, ...LIB, ...(HANDED_LIB[t.delivery] ?? []), "const kc = 5"];
  const ms = membersOf(t);
  // `inner` is the frame's indentation; the holder is `h` throughout.
  const block = (ind: string): string[] => {
    const w = rewrite(t, "h", ind, fresh);
    const read = w.snap ?? "h";
    return [...w.pre, ...w.post, ...deliver(t, read, ind, fresh)];
  };
  switch (t.holder) {
    case "param": case "copy": case "field": case "elem": {
      const p = t.holder === "param" ? "h" : "a";
      // A field or element holder is the one-step path; a composed one is longer.
      const steps: Path = path.length > 0 ? path : t.holder === "field" ? ["f"] : t.holder === "elem" ? ["i"] : [];
      const head = t.holder === "copy" ? ["  let h = a"] : steps.length > 0 ? [`  let h = ${pathRead(steps)}`] : [];
      // The direct-set delivery hands `run` a map of its own per call, seeded with that call's member.
      const direct = t.delivery === "hsetd";
      body.push(`function run(${p}${direct ? ", m" : ""}) {`, ...head, ...block("  "), "}");
      if (direct) {
        ms.forEach((m, i) => body.push(`const m${i} = Map()`, `m${i}["a"] = ${m}`, `run(${m}, m${i})`));
        break;
      }
      for (const m of ms) body.push(`run(${steps.length > 0 ? pathArg(steps, m) : m})`);
      break;
    }
    case "local": {
      const lines = [`let h = ${ms[0]}`, ...block("")];
      if (t.frame === "top") body.push(...lines);
      else {
        body.push("function run() {", ...lines.map((l) => "  " + l), "}", "run()");
        if (t.frame === "fn2") body.push("run()");
      }
      break;
    }
    case "modlet": {
      // The module let is re-pointed to each member in turn, and the frame reads it.
      top.push(`let h = ${ms[0]}`);
      if (t.frame === "top") {
        ms.forEach((m, i) => { if (i > 0) body.push(`h = ${m}`); body.push(...block("")); });
      } else {
        body.push("function run() {", ...block("  "), "}");
        ms.forEach((m, i) => {
          if (i > 0) body.push(`h = ${m}`);
          body.push("run()");
          if (t.frame === "fn2") body.push("run()");
        });
      }
      break;
    }
  }
  return [...top, ...body].join("\n") + "\n";
}

// `n` composed programs from seed `seed`: a legal field or element tuple, its holder replaced by a
// random path of two or three steps. Named by the tuple with the holder spelled as its path.
export function composed(seed: number, n: number): { name: string; src: string }[] {
  // The slot writes stay out of the pool, so a seed composes the programs it always has.
  const pool = allTuples().filter((t) => (t.holder === "field" || t.holder === "elem") && !SLOT_LIST.has(t.write) && t.write !== "fieldbound");
  const out: { name: string; src: string }[] = [];
  for (let i = 0; i < n; i++) {
    const r = new Rng(seed * 1000003 + i);
    const t = r.pick(pool);
    const path: Path = Array.from({ length: 2 + r.int(2) }, () => r.pick<"f" | "i">(["f", "i"]));
    const name = [`nest${path.join("")}`, ...AXIS_NAMES.slice(1).map((a) => t[a])].join("-");
    out.push({ name: `s${seed}_${String(i).padStart(4, "0")}-${name}`, src: program(t, path) });
  }
  return out;
}

export function allTuples(): Tuple[] {
  let acc: Partial<Tuple>[] = [{}];
  for (const a of AXIS_NAMES) acc = acc.flatMap((p) => AXES[a].map((v) => ({ ...p, [a]: v })));
  return (acc as Tuple[]).filter(legal);
}

// The default set: the cover of the deliveries that hand the holder to nobody, unchanged by the
// handed-holder axis, then a cover of that axis alone, so adding it moves no existing cell.
const HANDED = new Set<string>(Object.keys(HANDED_LIB));
export function pairwiseSet(all: Tuple[]): Tuple[] {
  return [
    ...pairwise(all.filter((t) => !HANDED.has(t.delivery) && t.delivery !== "hsetd")),
    ...pairwise(all.filter((t) => HANDED.has(t.delivery))),
    ...pairwise(all.filter((t) => t.delivery === "hsetd")),
  ];
}

// Greedy pairwise cover: each step takes, from a sample of legal tuples, the one covering the most
// pairs not yet covered, until every pair some legal tuple has is covered. Deterministic.
export function pairwise(legalSet: Tuple[]): Tuple[] {
  return pairwiseBy(legalSet, AXIS_NAMES);
}

// `pairwise` over any tuples keyed by axis names `names`; shared by the oracle's matrix generators.
export function pairwiseBy<T extends Record<string, string>>(legalSet: T[], names: readonly string[]): T[] {
  type Tuple = T;
  const key = (t: Tuple, i: number, j: number) => `${i}=${t[names[i]]}|${j}=${t[names[j]]}`;
  const pairsOf = (t: Tuple) => {
    const ks: string[] = [];
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) ks.push(key(t, i, j));
    return ks;
  };
  const left = new Set(legalSet.flatMap(pairsOf));
  // Each pair's tuples, so a step can start from a pair still open.
  const byPair = new Map<string, Tuple[]>();
  for (const t of legalSet) for (const k of pairsOf(t)) (byPair.get(k) ?? byPair.set(k, []).get(k)!).push(t);
  const r = new Rng(1);
  const out: Tuple[] = [];
  while (left.size > 0) {
    const open = [...left].sort()[0];
    const cands = byPair.get(open)!;
    let best = cands[0], bestN = -1;
    for (let s = 0; s < Math.min(64, cands.length); s++) {
      const c = s === 0 ? cands[0] : r.pick(cands);
      const n = pairsOf(c).filter((k) => left.has(k)).length;
      if (n > bestN) { best = c; bestN = n; }
    }
    for (const k of pairsOf(best)) left.delete(k);
    out.push(best);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args[0];
  const flag = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const set = flag("--set", "pairwise");
  const all = allTuples();
  const tuples = set === "all" ? all : set === "pairwise" ? pairwiseSet(all) : set === "none" ? [] : (() => { throw new Error(`--set: want pairwise|all|none, got ${set}`); })();
  const compose = Number(flag("--compose", "0"));
  const seed = Number(flag("--seed", "1"));
  if (args.includes("--list")) {
    for (const t of tuples) console.log(tupleName(t));
    console.error(`gen_fnval: ${tuples.length} of ${all.length} legal tuples`);
    process.exit(0);
  }
  mkdirSync(dir, { recursive: true });
  for (const t of tuples) writeFileSync(`${dir}/fv_${tupleName(t)}.vl`, program(t));
  for (const c of composed(seed, compose)) writeFileSync(`${dir}/fc_${c.name}.vl`, c.src);
}
