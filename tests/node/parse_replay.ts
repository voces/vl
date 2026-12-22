// A REPLAYED PARSE IS THE PARSE (S5's replay step, `compiler/parse_bank.vl`).
//
// A reused instance banks each module's clean parse by (key, source) and, when the module comes
// back unchanged, appends the banked image rebased onto the current arena ends instead of
// parsing it again. This suite drives two instances through one sequence of compiles, one with
// the bank on and one with it off, and holds every step's diagnostics, wasm and editor symbol
// rows identical. After every check it also runs the module-graph lint, which on the bank-on
// side replays the parses that check banked, and holds its findings identical too.
// The pair isolates the bank: any other per-instance state is the same on both sides. The
// sequences reorder lib.vl's predecessors (graphs A–D of the parse-image suite), then check a
// slice of the compiler's own module graph, edit one module in the middle of it, and check
// again, so every module after the edit replays at a different offset. The slice is the closure
// of five compiler modules, a tenth of the whole graph's cost, and kills every rebase mutant
// the whole graph killed. The control is the hit count: a run that served nothing proves nothing.
//
// GATING: needs the seed.

import { readFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { COMPILER as TREE_COMPILER, exists, ROOT } from "./support/tree.ts";
import { readStd, stageGraph } from "./support/stdGraph.ts";

// `VL_PARSE_REPLAY_COMPILER` grades another seed (the mutation check uses it).
const COMPILER = process.env.VL_PARSE_REPLAY_COMPILER ?? TREE_COMPILER;

const ENABLED = exists(COMPILER);
if (!ENABLED) {
  console.warn("[parse-replay] skipped — missing the seed");
}

type Exports = {
  modReset(): number;
  modKeyPush(cp: number): number;
  modSrcPush(cp: number): number;
  modCommit(n: number): number;
  modPendingCount(): number;
  modPendingLen(i: number): number;
  modPendingAt(i: number, j: number): number;
  srcReset(): number;
  srcPush(cp: number): number;
  checkSrc(): number;
  checkSrcSym(): number;
  setLazyCheck(on: number): number;
  compileSrc(): number;
  symOccCount(): number;
  symOccTokAt(i: number): number;
  symOccBinding(i: number): number;
  symOccIsDeclAt(i: number): number;
  symOccKindAt(i: number): number;
  symOccStartLine(i: number): number;
  symOccStartCol(i: number): number;
  symOccEndCol(i: number): number;
  symInlayScan(): number;
  symInlayCount(): number;
  symInlayLineAt(i: number): number;
  symInlayColAt(i: number): number;
  symInlayTypeLen(i: number): number;
  symInlayTypeCharAt(i: number, j: number): number;
  rbyteLen(): number;
  rbyteAt(i: number): number;
  diagCount(): number;
  diagLine(i: number): number;
  diagCol(i: number): number;
  diagMsgLen(i: number): number;
  diagMsgAt(i: number, j: number): number;
  parseReplaySet(on: number): number;
  parseReplayStat(which: number): number;
  checkGen(): number;
  lintUseCheck(gen: number): number;
  lintGraph(): number;
  lintGraphModule(i: number): number;
  lintGraphLine(i: number): number;
  lintGraphCol(i: number): number;
  lintGraphCodeLen(i: number): number;
  lintGraphCodeByte(i: number, j: number): number;
  lintGraphMsgLen(i: number): number;
  lintGraphMsgByte(i: number, j: number): number;
};

const LIB_KEY = "/proj/lib.vl";
const LIB = `extern function hostTick(a: i32): i32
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
  return v + 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12 + 13 + 14 + 15 + 16 + 17 + 18 + n
}
`;

type Graph = {
  name: string;
  entryKey: string;
  entry: string;
  dep: (key: string) => string | undefined;
};

const fixed = (
  name: string,
  entry: string,
  deps: Record<string, string>,
): Graph => ({ name, entryKey: "/proj/main.vl", entry, dep: (k) => deps[k] });

const GRAPHS: Graph[] = [
  fixed("A", 'import { tick } from "./lib"\nprint(tick(1))\n', {
    [LIB_KEY]: LIB,
  }),
  fixed(
    "B",
    'import { twice } from "./other"\nimport { tick } from "./lib"\nprint(twice(tick(2)))\n',
    {
      "/proj/other.vl": "extern function hostTick(a: i32): i32\n" +
        "type Pair = { a: i32, b: i32 }\n" +
        "export function twice(n: i32): i32 {\n  const p: Pair = { a: n, b: n }\n" +
        "  return hostTick(p.a + p.b)\n}\n",
      [LIB_KEY]: LIB,
    },
  ),
  fixed("C", 'import { both } from "./mid"\nprint(both(3))\n', {
    "/proj/mid.vl":
      'import { zz } from "./zed"\nimport { tick, area } from "./lib"\n' +
      "export function both(n: i32): i32 { return zz(n) + tick(n) }\n",
    "/proj/zed.vl":
      "extern let hostFlag: i32\nexport function zz(n: i32): i32 {\n" +
      "  let s = 0\n  for i in 0 to n { s = s + i + hostFlag }\n  return s\n}\n",
    [LIB_KEY]: LIB,
  }),
  fixed(
    "D",
    'import { flagged } from "./flag"\nimport { tick } from "./lib"\nprint(tick(flagged(1)))\n',
    { "/proj/flag.vl": FLAG, [LIB_KEY]: LIB },
  ),
];

// A slice of the compiler's own graph, read from this tree; `edit` replaces one module's text.
// The entry is not a file: it imports a few modules whose closures hold every node kind.
const compilerGraph = (name: string, edit?: [string, string]): Graph => {
  const entryKey = `${ROOT}/compiler/replay_slice.vl`;
  return {
    name,
    entryKey,
    entry: SLICE,
    dep: (k) => {
      if (edit && k === edit[0]) return edit[1];
      // A `std:` key is served from this tree's `std/`, as every host serves it.
      const file = k.startsWith("std:") ? `${ROOT}/std/${k.slice(4)}.vl` : k;
      try {
        return readFileSync(file, "utf8");
      } catch {
        return undefined;
      }
    },
  };
};
const SLICE = [
  'import { lintReset } from "./lint"',
  'import { jwSetGenTokStart } from "./check_sym_occ"',
  'import { parseReplaySet } from "./parse_bank"',
  'import { fmtSetSource } from "./format"',
  'import { optPipeStart } from "./opt_pipe"',
  "",
].join("\n");
const EDITED = `${ROOT}/compiler/listutil.vl`;
const EDIT: [string, string] = [
  EDITED,
  readFileSync(EDITED, "utf8") +
  "\nexport function pbReplayEdit(n: i32): i32 { return n + 1 }\n",
];

const readStr = (len: number, at: (j: number) => number) => {
  const b = new Uint8Array(len);
  for (let j = 0; j < len; j++) b[j] = at(j);
  return new TextDecoder().decode(b);
};

// `sym` is the editor's check: the symbol table on, read back as the occurrence and inlay rows
// go-to-definition and hover answer from. Those read token indices the diagnostics never do.
type Mode = "check" | "emit" | "sym";
// After a check, `lint` is the module-graph lint the CLI runs next, and `lintHits` the modules
// it replayed from the bank that check filled rather than parsing again.
type Step = {
  diags: string;
  bytes: string;
  syms: string;
  lint: string;
  lintHits: number;
  ms: number;
};

const lintRows = (exp: Exports): string => {
  exp.lintUseCheck(exp.checkGen());
  const n = exp.lintGraph();
  const rows: string[] = [];
  for (let i = 0; i < n; i++) {
    rows.push(
      `${exp.lintGraphModule(i)} ${exp.lintGraphLine(i)}:${exp.lintGraphCol(i)} ${
        readStr(exp.lintGraphCodeLen(i), (j) => exp.lintGraphCodeByte(i, j))
      } ${readStr(exp.lintGraphMsgLen(i), (j) => exp.lintGraphMsgByte(i, j))}`,
    );
  }
  return rows.join("\n");
};

const symRows = (exp: Exports): string => {
  const rows: string[] = [];
  for (let i = 0; i < exp.symOccCount(); i++) {
    rows.push(
      `occ ${exp.symOccTokAt(i)} ${exp.symOccBinding(i)} ${
        exp.symOccIsDeclAt(i)
      } ${exp.symOccKindAt(i)} ${exp.symOccStartLine(i)}:${
        exp.symOccStartCol(i)
      }-${exp.symOccEndCol(i)}`,
    );
  }
  exp.symInlayScan();
  for (let i = 0; i < exp.symInlayCount(); i++) {
    rows.push(
      `inlay ${exp.symInlayLineAt(i)}:${exp.symInlayColAt(i)} ${
        readStr(exp.symInlayTypeLen(i), (j) => exp.symInlayTypeCharAt(i, j))
      }`,
    );
  }
  return rows.join("\n");
};

const run = (exp: Exports, g: Graph, mode: Mode): Step => {
  stageGraph(exp, g.entryKey, g.entry, (k) => {
    const src = g.dep(k);
    if (src === undefined) {
      throw new Error(`graph ${g.name}: no source for ${k}`);
    }
    return src;
  });
  const t0 = performance.now();
  const rc = mode === "emit"
    ? exp.compileSrc()
    : mode === "sym"
    ? exp.checkSrcSym()
    : exp.checkSrc();
  const ms = performance.now() - t0;
  const d: string[] = [`rc ${rc}`];
  for (let i = 0; i < exp.diagCount(); i++) {
    d.push(
      `${exp.diagLine(i)}:${exp.diagCol(i)} ${
        readStr(exp.diagMsgLen(i), (j) => exp.diagMsgAt(i, j))
      }`,
    );
  }
  let bytes = "";
  if (mode === "emit" && rc === 0) {
    const b = new Uint8Array(exp.rbyteLen());
    for (let i = 0; i < b.length; i++) b[i] = exp.rbyteAt(i);
    if (!WebAssembly.validate(b)) {
      throw new Error(`graph ${g.name}: invalid wasm`);
    }
    bytes = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  const syms = mode === "sym" ? symRows(exp) : "";
  const hits0 = exp.parseReplayStat(1);
  const lint = mode === "emit" ? "" : lintRows(exp);
  const lintHits = exp.parseReplayStat(1) - hits0;
  return { diags: d.join("\n"), bytes, syms, lint, lintHits, ms };
};

const instance = (replay: number): Exports => {
  const exp = new WebAssembly.Instance(
    new WebAssembly.Module(readFileSync(COMPILER)),
    {},
  ).exports as unknown as Exports;
  exp.parseReplaySet(replay);
  return exp;
};

// Run `seq` on a bank-on and a bank-off instance and require every step to agree.
const agree = (
  seq: [Graph, Mode][],
): { on: Step[]; off: Step[]; hits: number } => {
  const on = instance(1);
  const off = instance(0);
  const a: Step[] = [];
  const b: Step[] = [];
  for (const [g, mode] of seq) {
    const x = run(on, g, mode);
    const y = run(off, g, mode);
    if (x.syms !== y.syms) {
      const xs = x.syms.split("\n");
      const ys = y.syms.split("\n");
      const at = ys.findIndex((r, i) => r !== xs[i]);
      throw new Error(
        `REPLAY DIVERGED — graph ${g.name}'s symbol rows, row ${at}: want ${
          ys[at]
        } / got ${xs[at]}`,
      );
    }
    if (x.diags !== y.diags) {
      throw new Error(
        `REPLAY DIVERGED — graph ${g.name}'s diagnostics:\nwant (fresh parse)\n${y.diags}\ngot (replayed)\n${x.diags}`,
      );
    }
    if (x.lint !== y.lint) {
      throw new Error(
        `REPLAY DIVERGED — graph ${g.name}'s lint findings:\nwant (fresh parse)\n${y.lint}\ngot (replayed)\n${x.lint}`,
      );
    }
    if (mode !== "emit" && x.lintHits === 0) {
      throw new Error(
        `CONTROL — graph ${g.name}'s lint replayed no module the check had banked`,
      );
    }
    if (x.bytes !== y.bytes) {
      throw new Error(
        `REPLAY DIVERGED — graph ${g.name}'s wasm: want ${
          y.bytes.length / 2
        } bytes / got ${
          x.bytes.length / 2
        } bytes, or the same length with different bytes`,
      );
    }
    a.push(x);
    b.push(y);
  }
  if (off.parseReplayStat(1) !== 0) {
    throw new Error(
      `CONTROL — the bank-off instance served ${off.parseReplayStat(1)} hits`,
    );
  }
  return { on: a, off: b, hits: on.parseReplayStat(1) };
};

test("parse-replay: graphs A–D compile to the same wasm with the bank on and off", { skip: !ENABLED }, () => {
    const [A, B, C, D] = GRAPHS;
    // lib.vl edited under its own key, then restored: the slot is replaced, never served stale.
    const A2 = fixed("A, lib.vl edited", A.entry, {
      [LIB_KEY]: LIB + "export function more(n: i32): i32 { return n * 2 }\n",
    });
    // A clean parse that fails the CHECK: its diagnostics' spans are read off replayed tokens.
    const E = fixed(
      "E (entry → bad)",
      'import { bad } from "./bad"\nprint(bad(1))\n',
      {
        "/proj/bad.vl":
          "export function bad(n: i32): i32 {\n  const s: string = n\n  return n\n}\n",
      },
    );
    const seq: [Graph, Mode][] = [
      [E, "check"],
      [A, "emit"],
      [B, "emit"],
      [C, "emit"],
      [D, "emit"],
      [A2, "emit"],
      [A, "emit"],
      [D, "check"],
      [C, "sym"],
      [E, "sym"],
      [B, "sym"],
    ];
    const { on, hits } = agree(seq);
    if (!on[0].diags.includes("\n2:")) {
      throw new Error(
        `CONTROL — bad.vl must report on its line 2 / got:\n${on[0].diags}`,
      );
    }
    seq.forEach(([g, mode], i) => {
      if (mode === "sym" && on[i].syms === "") {
        throw new Error(`CONTROL — graph ${g.name} produced no symbol rows`);
      }
      if (mode === "emit" && on[i].bytes === "") {
        throw new Error(`graph ${g.name} did not compile:\n${on[i].diags}`);
      }
    });
    if (hits < 6) {
      throw new Error(
        `CONTROL — want at least 6 replayed modules / got ${hits}`,
      );
    }
  });

test("parse-replay: a slice of the compiler's own graph checks the same before and after a one-module edit", { skip: !ENABLED }, () => {
    const orig = compilerGraph("compiler");
    const edited = compilerGraph("compiler, listutil.vl edited", EDIT);
    const { on, off, hits } = agree([[orig, "check"], [edited, "sym"]]);
    if (on[0].lint === "") {
      throw new Error("CONTROL — the compiler slice produced no lint findings");
    }
    if (hits < 20) {
      throw new Error(`CONTROL — want at least 20 replayed compiler modules / got ${hits}`);
    }
    console.log(
      `[parse-replay] compiler slice re-check after an edit: bank on ${
        on[1].ms.toFixed(0)
      } ms, off ${off[1].ms.toFixed(0)} ms; ${hits} modules replayed in all`,
    );
  });

// Each program reaches other std functions, and the parse leaves the rest out (lazy-check.md), so a
// std module's banked parse may be replayed only for a program that leaves out the same ones.
test("parse-replay: programs reaching different std functions compile to the same wasm with the bank on and off", { skip: !ENABLED }, () => {
  const root: Graph = { name: "sqrt", entryKey: "/proj/main.vl", entry: "print((2.0).sqrt())\n", dep: readStd };
  const hole: Graph = { ...root, name: "hole", entry: 'print("\\{1.5} \\{[3, 1].count(1)}")\n' };
  const pad: Graph = {
    ...root,
    name: "pad",
    entry: 'import { padLeft } from "std:fmt"\nprint(padLeft("a", 3, "."))\n',
  };
  const near: Graph = {
    ...pad,
    name: "near name",
    entry: pad.entry + 'print("a".trimStrt())\n',
  };
  const seq: [Graph, Mode][] = [
    [root, "emit"],
    [hole, "emit"],
    [pad, "emit"],
    [pad, "emit"],
    [near, "check"],
    [root, "emit"],
    [hole, "emit"],
  ];
  const { on, hits } = agree(seq);
  seq.forEach(([g, mode], i) => {
    if (mode === "emit" && on[i].bytes === "") {
      throw new Error(`graph ${g.name} did not compile:\n${on[i].diags}`);
    }
  });
  if (!on[4].diags.includes("did you mean '.trimStart'?")) {
    throw new Error(`the near name of an unreached std function is missing:\n${on[4].diags}`);
  }
  if (hits < 1) throw new Error("CONTROL — no std module was replayed");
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

test("dependency reach: a binding an unreached function types keeps that type", { skip: !ENABLED }, () => {
    for (const [name, body, want] of PROBES) {
      const g = fixed(name, `import { ${name} } from "std:probe"\nimport { five } from "std:alias"\nprint(five())\n${body}\n`, {
        "std:probe": PROBE,
        "std:alias": PROBE_ALIAS,
      });
      const [lazy, whole] = [1, 0].map((on) => {
        const exp = instance(0);
        exp.setLazyCheck(on);
        return run(exp, g, "check").diags;
      });
      if (lazy !== whole || !whole.includes(want)) {
        throw new Error(
          `${name}: want (std whole)\n${whole}\ngot (std filtered)\n${lazy}`,
        );
      }
    }
  });
