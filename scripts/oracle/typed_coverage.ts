// How often gen_typed's pinned set reaches each axis value of the generators it replaces
// (gen_fnval.ts, gen_inst.ts). An axis value is reached by a program when its predicate over the
// program's productions (gen_typed's tags) or its text holds. The retirement of those generators
// waits on every value being reached at least 5 times (coordinator ruling, 2026-12-04).
//
//   node scripts/oracle/typed_coverage.ts [--seeds "1 2 3"] [--count 200] [--check]
// `--check` exits 1 while any value is under 5. A value with no predicate is one gen_typed has no
// production for: it reads `none` and counts as 0.

import process from "node:process";
import { generate, renderProgram } from "./gen_typed.ts";
import * as fnval from "./gen_fnval.ts";
import * as inst from "./gen_inst.ts";

type Cell = { tags: Set<string>; src: string };
type Pred = ((c: Cell) => boolean) | null;
const tag = (...ts: string[]) => (c: Cell) => ts.some((t) => c.tags.has(t));
const re = (r: RegExp) => (c: Cell) => r.test(c.src);

// gen_fnval's axes: where a function value is held, how it is written, read and called.
const FNVAL: Record<string, Record<string, Pred>> = {
  holder: {
    param: tag("holder:param"), copy: re(/^\s*(const|let) \w+ = [vx]\d+$/m), local: tag("holder:local"),
    modlet: tag("holder:modlet"), field: tag("holder:field"), elem: tag("holder:elem"),
  },
  members: {
    one: tag("delivery:named", "fn:lambda"), two: re(/\(if [^\n]*\{ \(?\(?[pq]\d+[^\n]*\} else \{ \(?\(?[pq]\d+/),
    mixed2: re(/\{ [gh]\d+ \} else \{ \(\(?[pq]\d+/), mixed3: re(/\(if [^\n]*\(if (?=[^\n]*\{ [fgh]\d+ \})(?=[^\n]*=>)/), same: re(/(\b[gh]\d+\b)[^\n]*\1[^\n]*\1/),
  },
  kind: {
    hole: tag("delivery:hole-generic-value", "fn:hole-numeric"), generic: tag("delivery:generic-value"),
    closed: tag("delivery:named"), lambda: tag("fn:lambda", "fn:lambda-block"), capture: tag("fn:capture"), encl: tag("fn:encl"),
  },
  write: {
    none: () => true, direct: tag("write:reassign"), closure: tag("write:closure"), nested: tag("write:nested"), twoclos: tag("write:twoclos"),
    after: tag("write:reassign"), value: tag("write:field-fn", "write:mapset-fn"), pushbound: tag("write:push-fn"),
    pushcap: tag("write:push-capture"), pushlit: tag("write:push-literal"), pushnamed: tag("write:push-named"), idxbound: tag("write:index-fn"), fieldbound: tag("write:field-fn"),
  },
  delivery: {
    call: tag("delivery:call"), bind: tag("bind:inferred"), index: tag("delivery:index"), forin: tag("delivery:forin"),
    field: tag("delivery:field"), fields2: tag("delivery:fields2"), nested: re(/\)\(/), map: tag("delivery:map"),
    ret: tag("holder:ret"), handed: tag("holder:param"), nullable: tag("delivery:nullable"), accum: tag("delivery:accum"),
    hpush: tag("write:push-handed"), hset: tag("delivery:hset"), hfield: tag("delivery:hfield"), hcall: tag("delivery:hcall"), hsetd: tag("delivery:hsetd"),
  },
  consumer: { sig1: () => true, sig2: tag("instances:2", "instances:3"), inert: tag("consumer:inert") },
  frame: { top: tag("frame:top"), fn: tag("frame:fn"), fn2: tag("frame:fn2") },
};

// gen_inst's axes: a generic or hole function instanced, its value delivered into a union, tested.
const INST: Record<string, Record<string, Pred>> = {
  generic: {
    gdecl: tag("fn:generic"), hole: tag("fn:hole"), glist: re(/^function g\d+[^\n]*\b\w+: A\[\]/m), gmk: re(/return \{ a: x\d+/),
    gfnval: re(/^function g\d+[^\n]*\(p0: A\) =>/m), glitw: tag("num:literal-list"), glitneg: tag("num:negated-list"), gjoin: tag("gen:gjoin"), gnarrow: tag("test:is-var"),
    gempty: tag("empty:arg"), gemptymap: tag("empty:map"),
  },
  instances: { one: tag("instances:1"), two: tag("instances:2"), three: tag("instances:3"), same: tag("instances:same") },
  itype: {
    i32: () => true, f64: re(/\b\d+\.\d+\b/), string: re(/"/), rec: tag("holder:field"), wide: tag("itype:wide"), wider: tag("itype:wider"), nom: tag("itype:nom"),
  },
  union: { null: tag("holder:opt", "delivery:nullable"), prim: tag("deliver:union"), width: tag("union:width"), nominal: tag("union:nominal"), three: re(/\w \| \w[^\n|]* \| \w/) },
  delivery: {
    bind: tag("bind:inferred"), arg: tag("call:generic", "call:hole-generic"), ret: tag("holder:ret"), field: tag("delivery:field"),
    elem: tag("delivery:index"), ifjoin: tag("join:if"), redeliver: tag("deliver:union-redeliver"),
  },
  test: { is: tag("test:is-var", "test:is-union"), match: tag("test:match"), nullchk: re(/!= null/), fieldread: tag("delivery:field") },
  frame: { top: tag("frame:top"), fn: tag("frame:fn"), fn2: tag("frame:fn2") },
};

const args = process.argv.slice(2);
const flag = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const seeds = flag("--seeds", "1 2 3").split(/\s+/).filter(Boolean).map(Number);
const count = Number(flag("--count", "200"));
const cells: Cell[] = [];
for (const s of seeds) for (let k = 0; k < count; k++) {
  const { tree, tags } = generate(s, k);
  cells.push({ tags: new Set(tags), src: renderProgram(tree) });
}

let short = 0, values = 0;
for (const [gen, axes, own] of [["gen_fnval", FNVAL, fnval.AXES], ["gen_inst", INST, inst.AXES]] as const) {
  console.log(`${gen} (${cells.length} gen_typed cells, seeds ${seeds.join(" ")})`);
  for (const [axis, vs] of Object.entries(own)) {
    const row = (vs as readonly string[]).map((v) => {
      const p = (axes as Record<string, Record<string, Pred>>)[axis]?.[v];
      const n = p ? cells.filter(p).length : 0;
      values++;
      if (n < 5) short++;
      return `${v} ${p ? n : "none"}${n < 5 ? "!" : ""}`;
    });
    console.log(`  ${axis.padEnd(10)} ${row.join("  ")}`);
  }
}
console.log(`typed coverage: ${values - short} of ${values} axis values reached at least 5 times`);
if (args.includes("--check") && short) process.exit(1);
