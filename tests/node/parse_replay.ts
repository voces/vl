// A replayed parse is the parse (`compiler/parse_bank.vl`).
//
// A reused instance banks each module's clean parse by (key, source) and, when the module comes
// back unchanged, appends the banked image rebased onto the current arena ends. Each sequence of
// compiles runs on two instances, one with the bank on and one with it off, and every step's
// diagnostics, wasm, editor symbol rows and lint findings must agree; the lint on the bank-on side
// replays the parses that check banked. The sequences reorder lib.vl's predecessors, and edit one
// module in the middle of a slice of the compiler's own graph, so every later module replays at
// another offset. The hit counts are the control: a run that served nothing proves nothing.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Graph, graph, GRAPHS, LIB, LIB_KEY, readStr, sameText, type Seed, stage } from "./support/parseGraphs.ts";
import { assertSeed, seedExports } from "./support/sharedInstance.ts";
import { readStd } from "./support/stdGraph.ts";
import { ROOT } from "./support/tree.ts";

const skip = !assertSeed() && "no seed: run `bash scripts/refresh-compiler.sh`";

// `sym` is the editor's check: the symbol table on, read back as the occurrence and inlay rows
// go-to-definition and hover answer from. Those read token indices the diagnostics never do.
type Mode = "check" | "emit" | "sym";
type Step = { diags: string; wasm: string; syms: string; lint: string };

const instance = (replay: number): Seed => {
  const exp = seedExports("old");
  exp.parseReplaySet(replay);
  return exp;
};
const hits = (exp: Seed): number => exp.parseReplayStat(1);
const rows = (n: number, row: (i: number) => string): string => Array.from({ length: n }, (_, i) => row(i)).join("\n");

const lintRows = (exp: Seed): string => {
  exp.lintUseCheck(exp.checkGen());
  return rows(exp.lintGraph(), (i) => {
    const code = readStr(exp.lintGraphCodeLen(i), (j) => exp.lintGraphCodeByte(i, j));
    const msg = readStr(exp.lintGraphMsgLen(i), (j) => exp.lintGraphMsgByte(i, j));
    return `${exp.lintGraphModule(i)} ${exp.lintGraphLine(i)}:${exp.lintGraphCol(i)} ${code} ${msg}`;
  });
};

const symRows = (exp: Seed): string => {
  const occ = rows(exp.symOccCount(), (i) =>
    [exp.symOccTokAt, exp.symOccBinding, exp.symOccIsDeclAt, exp.symOccKindAt, exp.symOccStartLine, exp.symOccStartCol, exp.symOccEndCol]
      .map((f) => f(i)).join(" "));
  exp.symInlayScan();
  return occ + "\n" + rows(exp.symInlayCount(), (i) =>
    `inlay ${exp.symInlayLineAt(i)}:${exp.symInlayColAt(i)} ${readStr(exp.symInlayTypeLen(i), (j) => exp.symInlayTypeCharAt(i, j))}`);
};

const run = (exp: Seed, g: Graph, mode: Mode): Step => {
  stage(exp, g);
  const rc = mode === "emit" ? exp.compileSrc() : mode === "sym" ? exp.checkSrcSym() : exp.checkSrc();
  const diags = `rc ${rc}\n` + rows(exp.diagCount(), (i) =>
    `${exp.diagLine(i)}:${exp.diagCol(i)} ${readStr(exp.diagMsgLen(i), (j) => exp.diagMsgAt(i, j))}`);
  let wasm = "";
  if (mode === "emit" && rc === 0) {
    const b = Uint8Array.from({ length: exp.rbyteLen() }, (_, i) => exp.rbyteAt(i));
    if (!WebAssembly.validate(b)) throw new Error(`graph ${g.name}: invalid wasm`);
    wasm = Buffer.from(b).toString("hex");
  }
  const syms = mode === "sym" ? symRows(exp) : "";
  return { diags, wasm, syms, lint: mode === "emit" ? "" : lintRows(exp) };
};

/** Runs `seq` with the bank on and off, requires every step to agree, and answers the bank-on steps
 * and how many modules they replayed, which must be at least `least`. */
const agree = (seq: [Graph, Mode][], least: number): Step[] => {
  const [on, off] = [instance(1), instance(0)];
  const steps = seq.map(([g, mode]) => {
    const before = hits(on);
    const got = run(on, g, mode);
    const want = run(off, g, mode);
    const what = `graph ${g.name}, ${mode}: replayed`;
    sameText(`${what} symbol rows`, got.syms, want.syms);
    sameText(`${what} diagnostics`, got.diags, want.diags);
    sameText(`${what} lint findings`, got.lint, want.lint);
    if (got.wasm !== want.wasm) throw new Error(`${what} wasm differs`);
    if (mode === "emit" && !got.wasm) throw new Error(`graph ${g.name} did not compile:\n${got.diags}`);
    if (mode === "sym" && got.syms.length < 2) throw new Error(`CONTROL: graph ${g.name} has no symbol rows`);
    // The lint after a check replays what the check banked.
    if (mode !== "emit" && hits(on) === before) throw new Error(`CONTROL: graph ${g.name}'s lint replayed nothing`);
    return got;
  });
  if (hits(off) !== 0) throw new Error(`CONTROL: the bank-off instance served ${hits(off)} hits`);
  if (hits(on) < least) throw new Error(`CONTROL: want ${least} replayed modules, got ${hits(on)}`);
  return steps;
};

test("parse-replay: graphs A to D compile to the same wasm with the bank on and off", { skip }, () => {
  const [A, B, C, D] = GRAPHS;
  // lib.vl edited under its own key, then restored: the slot is replaced, never served stale.
  const A2 = graph("A, lib.vl edited", A.entry, {
    [LIB_KEY]: LIB + "export function more(n: i32): i32 { return n * 2 }\n",
  });
  // A clean parse that fails the check: its diagnostics' spans are read off replayed tokens.
  const E = graph("E", 'import { bad } from "./bad"\nprint(bad(1))\n', {
    "/proj/bad.vl": "export function bad(n: i32): i32 {\n  const s: string = n\n  return n\n}\n",
  });
  const steps = agree([
    [E, "check"], [A, "emit"], [B, "emit"], [C, "emit"], [D, "emit"], [A2, "emit"], [A, "emit"],
    [D, "check"], [C, "sym"], [E, "sym"], [B, "sym"],
  ], 6);
  if (!steps[0].diags.includes("\n2:")) throw new Error(`CONTROL: bad.vl must report on line 2:\n${steps[0].diags}`);
});

test("parse-replay: a slice of the compiler's own graph checks the same after a one-module edit", { skip }, () => {
  const EDITED = `${ROOT}/compiler/listutil.vl`;
  const file = (k: string) => k.startsWith("std:") ? readStd(k) : readFileSync(k, "utf8");
  // The entry is not a file: the closures of these modules hold every node kind.
  const orig: Graph = {
    name: "compiler",
    key: `${ROOT}/compiler/replay_slice.vl`,
    entry: `import { lintReset } from "./lint"
import { jwSetGenTokStart } from "./check_findings"
import { parseReplaySet } from "./parse_bank"
import { fmtSetSource } from "./format"
import { optPipeStart } from "./opt_pipe"
`,
    dep: file,
  };
  const edit = "\nexport function pbReplayEdit(n: i32): i32 { return n + 1 }\n";
  const edited = { ...orig, name: "compiler, edited", dep: (k: string) => file(k) + (k === EDITED ? edit : "") };
  const [first] = agree([[orig, "check"], [edited, "sym"]], 20);
  if (first.lint === "") throw new Error("CONTROL: the compiler slice has no lint findings");
});

// Each program reaches other std functions, and the parse leaves the rest out (lazy-check.md), so a
// std module's banked parse may be replayed only for a program that leaves out the same ones.
test("parse-replay: programs reaching different std functions compile to the same wasm with the bank on and off", { skip }, () => {
  const of = (name: string, entry: string): Graph => ({ name, key: "/proj/main.vl", entry, dep: readStd });
  const root = of("sqrt", "print((2.0).sqrt())\n");
  const hole = of("hole", 'print("\\{1.5} \\{[3, 1].count(1)}")\n');
  const pad = of("pad", 'import { padStart } from "std:str"\nprint(padStart("a", 3, "."))\n');
  const near = of("near name", pad.entry + 'print("a".trimStrt())\n');
  // These two leave out the same number of tokens.
  const pair = "export function one() { return 1 }\nexport function two() { return 2 }\nprint(0)\n";
  const [one, two] = ["one", "two"].map((f) => graph(f, `import { ${f} } from "std:pair"\nprint(${f}())\n`, { "std:pair": pair }));
  const steps = agree([
    [root, "emit"], [hole, "emit"], [pad, "emit"], [pad, "emit"], [near, "check"], [root, "emit"], [hole, "emit"],
    [one, "emit"], [two, "emit"],
  ], 1);
  if (!steps[4].diags.includes("did you mean '.trimStart'?")) {
    throw new Error(`the near name of an unreached std function is missing:\n${steps[4].diags}`);
  }
});

// The emitter drops the functions a program leaves unreached from its own root, so a later compile
// on the instance that reaches one of them must still find it.
test("parse-replay: a program reaching a function the one before it dropped compiles as on a fresh instance", { skip }, () => {
  const lib = {
    "/proj/arms.vl": `function half(x: f64): f64 { return x / 2.0 }
export function show(self: i32 | f64): string {
  if self is f64 { return if half(self) > 1.0 { "big" } else { "small" } }
  return "int"
}
`,
  };
  const of = (name: string, arg: string): Graph =>
    graph(name, `import { show } from "./arms"\nfunction spare(): string { return show(4.5) }\nprint(show(${arg}))\n`, lib);
  const [int, float] = [of("arm dropped", "1"), of("arm reached", "2.5")];
  const seq: [Graph, Mode][] = [
    [int, "emit"], [float, "emit"], [int, "emit"], [float, "sym"], [int, "check"], [float, "emit"],
  ];
  agree(seq, 1).forEach((step, i) => {
    const [g, mode] = seq[i];
    const fresh = run(instance(0), g, mode);
    if (fresh.wasm !== step.wasm) throw new Error(`step ${i}, ${g.name}: wasm differs from a fresh instance's`);
    sameText(`step ${i}, ${g.name}: diagnostics`, step.diags, fresh.diags);
  });
});

// A dependency binding with no annotation is typed by its uses, and the function holding the deciding
// one may be a function the parse leaves out. Each program reads such a binding, never names its
// writer, and must check as it does with std whole.
const PROBE = `print("row"); export const rowed = []
export function rowPush(s: string) { rowed.push(s) }
let seen = []
export function seenPush(s: string) { seen.push(s) }
export function seenAll() { return seen }
let total = 0
export function totalSet(v: i64) { total = v }
export function totalGet() { return total }
const held = { f: [] }
export function heldPush(s: string) { held.f.push(s) }
export function heldGet() { return held }
const sent = []
function sendTo(xs: string[], s: string) { xs.push(s) }
export function sentPush(s: string) { sendTo(sent, s) }
export function sentGet() { return sent }
export const lent = []
const fetched = sentGet()
export function fetchedPush(s: string) { fetched.push(s) }
export function lentGet() { return lent }
`;
const PROBE_ALIAS = `import { lent as mine } from "std:probe"
export { lentGet } from "std:probe"
const total = 5
export function lentPush(s: string) { mine.push(s) }
export function five() { return total }
`;
const PROBES: [string, string, string][] = [
  ["rowed", "rowed.push(1)", "expected string"],
  ["seenAll", "seenAll().push(1)", "expected string"],
  ["totalGet", "const n: i32 = totalGet()\nprint(n)", "expected i32, got i64"],
  ["heldGet", "heldGet().f.push(1)", "expected string"],
  ["sentGet", "sentGet().push(1)", "expected string"],
  ["lentGet", "lentGet().push(1)", "expected string"],
];

test("dependency reach: a binding an unreached function types keeps that type", { skip }, () => {
  for (const [name, body, want] of PROBES) {
    const entry = `import { ${name} } from "std:probe"\nimport { five } from "std:alias"\nprint(five())\n${body}\n`;
    const g = graph(name, entry, { "std:probe": PROBE, "std:alias": PROBE_ALIAS });
    const [lazy, whole] = [1, 0].map((on) => {
      const exp = instance(0);
      exp.setLazyCheck(on);
      return run(exp, g, "check").diags;
    });
    sameText(`${name}, std filtered`, lazy, whole);
    if (!whole.includes(want)) throw new Error(`${name}: want "${want}" in:\n${whole}`);
  }
});
