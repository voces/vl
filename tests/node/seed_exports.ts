// The compiler's exports as the JavaScript hosts read them: a diagnostic's category code and its data, the lint after a
// check, the gate that asks for modules, and the command line's parser as a host drives it.
//
// Run: node --test tests/node/seed_exports.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { decodeDiagData, type VLDiagnostic } from "../../compiler/diagnostics.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { seedExports } from "./support/sharedInstance.ts";
import { push, stageWithStd } from "./support/stdGraph.ts";
import { assertEq, COMPILER, ROOT, SEED_SKIP as skip } from "./support/vl.ts";

type Exports = ReturnType<typeof seedExports>;

const textOf = (e: Exports, name: string, at: string, ...args: number[]): string =>
  new TextDecoder().decode(
    Uint8Array.from({ length: e[`${name}Len`](...args) }, (_, j) => e[name + at](...args, j)),
  );

// ── diagnostics ──────────────────────────────────────────────────────────────

/** The errors of `src`, whose imports are `mods`, as the editor's server gets them. */
const errorsOf = async (src: string, mods: Record<string, string> = {}): Promise<VLDiagnostic[]> => {
  const checker = loadWasmChecker(COMPILER, () => {})!;
  const found = await checker.check(src, "/w/entry.vl", (key) => mods[key]);
  return found.filter((d) => d.severity === "error");
};

const LIB = "export type Box = { v: i32 }\nexport function box(v: i32): Box { return { v: v } }\n";
// `area` lives outside Box's module, where a method call doesn't look for it.
const EXT = 'import { Box } from "./lib"\nexport function area(self: Box): i32 { return self.v * self.v }\n' +
  "export function extMark(): i32 { return 0 }\n";
const MORE = 'import { Box } from "./lib"\nexport function area(self: Box): i32 { return self.v + self.v }\n' +
  "export function other(): i32 { return 1 }\n";
const CURSOR = "type Cursor = { pos: i32 }\nconst cur: Cursor = { pos: 3 }\n";
// Every separator that a payload could be split at, and characters of two bytes.
const SEPARATORS = '{a: i32, tag: "a;b,c|d" | "éè"}';
const changedSince = "a call or a write since the test may have changed it";
const edit = (at: string, text: string) => ({ line: ["1"], col: [at], endLine: ["1"], endCol: [at], text: [text] });

/** One program with one error: what its message contains, and the code and data that a quick fix reads. */
type Coded = {
  name: string;
  src: string;
  mods?: Record<string, string>;
  says?: string;
  code?: string;
  data?: Record<string, string[]>;
};
const CODED: Coded[] = [
  { name: "a wrong type", src: 'const x: i32 = "nope"\nprint(x)\n' },
  // The message must not say that the program could be built one day.
  { name: "print of a list", src: "const xs = [1, 2, 3]\nprint(xs)\n", says: "print expects one scalar or string value" },
  {
    name: "a method that one module has",
    src: 'import { box } from "./lib"\nimport { extMark } from "./ext"\nprint(extMark())\nprint(box(5).area())\n',
    mods: { "/w/lib.vl": LIB, "/w/ext.vl": EXT },
    code: "ufcs-not-imported",
    // The module as the file's import spells it, not its resolved path.
    data: { member: ["area"], modules: ["./ext"] },
  },
  {
    name: "a method that two modules have",
    src: 'import { box } from "./lib"\nimport { extMark } from "./ext"\nimport { other } from "./more"\n' +
      "print(extMark())\nprint(other())\nprint(box(5).area())\n",
    mods: { "/w/lib.vl": LIB, "/w/ext.vl": EXT, "/w/more.vl": MORE },
    code: "ufcs-not-imported",
    data: { member: ["area"], modules: ["./ext", "./more"] },
  },
  {
    name: "a method of a receiver with separators in its type",
    src: 'import { mk } from "./n"\nprint(mk().toEqual())\n',
    mods: {
      "/w/n.vl": `export function mk(): ${SEPARATORS} { return { a: 1, tag: "éè" } }\n` +
        `export function toEqual(self: ${SEPARATORS}): i32 { return 1 }\n`,
    },
    code: "ufcs-not-imported",
    data: { member: ["toEqual"], modules: ["./n"] },
  },
  {
    name: "a member that no module has",
    src: 'import { box } from "./lib"\nprint(box(5).nosuch())\n',
    mods: { "/w/lib.vl": LIB },
    says: "no field 'nosuch' on Box",
  },
  { name: "a member that the file lacks", src: `${CURSOR}print(cur.nowhere())\n`, says: "no field 'nowhere' on Cursor" },
  {
    name: "a first parameter that isn't `self`",
    src: `${CURSOR}function skipTags(c: Cursor): i32 { return c.pos + 1 }\nprint(cur.skipTags())\n`,
    says: "its first parameter is named `c`, not `self`",
  },
  {
    name: "a first parameter that isn't `self`, in a file with an import",
    src: 'import { bump } from "./lib2"\n' + CURSOR +
      "function skipTags(c: Cursor): i32 { return c.pos + bump(1) }\nprint(cur.skipTags())\n",
    mods: { "/w/lib2.vl": "export function bump(a: i32): i32 { return a + 1 }\n" },
    says: "its first parameter is named `c`, not `self`",
  },
  {
    name: "a first parameter that isn't `self`, in the module imported",
    src: 'import { Cursor, skipTags } from "./lib2"\nconst cur: Cursor = { pos: 3 }\nprint(cur.skipTags())\n',
    mods: {
      "/w/lib2.vl": "export type Cursor = { pos: i32 }\n" +
        "export function skipTags(c: Cursor): i32 { return c.pos + 1 }\n",
    },
    says: "its first parameter is named `c`, not `self`",
  },
  {
    name: "a `self` of another type",
    src: `${CURSOR}type Span = { lo: i32, hi: i32 }\n` +
      "function widen(self: Span): i32 { return self.hi - self.lo }\nprint(cur.widen())\n",
  },
  {
    name: "a range that never runs",
    src: "let n = 0\nfor i in 3 to 0 { n = n + i }\nprint(n)\n",
    says: "this range never runs: `3 to 0` counts up (step 1)",
  },
  {
    name: "a range with step 0",
    src: "let lo = 0\nlet hi = 9\nfor i in lo to hi step 0 { print(i) }\n",
    says: "a range with `step 0` never advances",
  },
  {
    name: "a read after a call that ends the test",
    src: "function f(): f64 {\n  let v: boolean | f64 = 1.5\n  const k = () => { return v = true }\n" +
      "  if v is f64 {\n    k()\n    return v * 2.0\n  }\n  return 0.0\n}\nprint(f())\n",
    says: changedSince,
  },
  {
    name: "a read inside the statement whose call ends the test",
    src: "function f(): f64 {\n  let v: boolean | f64 = 1.5\n  const k = (): boolean => {\n    v = true\n" +
      "    return true\n  }\n  if v is f64 {\n    if k() { return v * 2.0 }\n  }\n  return 0.0\n}\nprint(f())\n",
    says: changedSince,
  },
  {
    name: "a function that a field hides",
    src: "type P = {x: i32}\nfunction x(self: P): i32 { return self.x }\n",
    says: "would never call this function — rename it",
  },
  {
    name: "an empty map with values of two types",
    src: 'const m = Map()\nm["k"] = 1\nm["j"] = "x"\n',
    says: "at 2:1; to hold both, write `const m = Map<…, string | i32>()`, with the type of its keys",
    code: "empty-container-contradicted",
  },
  {
    name: "an empty list with values of two types",
    src: "const xs = []\nxs.push(1)\nxs.push(null)\n",
    says: "at 2:1; to hold both, write `const xs: (i32 | null)[] = []`",
    code: "empty-container-contradicted",
    data: edit("8", ": (i32 | null)[]"),
  },
  {
    // A key is never a union, so there is no edit to offer.
    name: "an empty map with keys of two types",
    src: 'const m = Map()\nm.set("k", 1)\nm.set(2, 3)\n',
    says: "at 2:1; to hold both, write its type out",
    code: "empty-container-contradicted",
  },
  {
    name: "a map whose type is written",
    src: 'const m: Map<string, i32> = Map()\nm["k"] = 1\nm["j"] = "x"\n',
    says: '`m["j"]`: expected i32, got "x"',
  },
];
for (const c of CODED) {
  test(`diagnostics: ${c.name}`, { skip }, async () => {
    const errors = await errorsOf(c.src, c.mods);
    const shown = JSON.stringify(errors);
    assertEq(errors.length, 1, `errors: ${shown}`);
    const [d] = errors;
    if (!d.message.includes(c.says ?? "")) throw new Error(`want a message with "${c.says}", got: ${shown}`);
    if (/not yet supported by codegen|no lowering/.test(d.message)) throw new Error(`it concedes: ${shown}`);
    assertEq(d.code ?? "", c.code ?? "", "its code");
    const sorted = (data = {}) => Object.entries(data).sort(([a], [b]) => a < b ? -1 : 1);
    assertEq(sorted(d.data), sorted(c.data), "its data");
  });
}

test("diagnostics: an error of the parser has no code", { skip }, async () => {
  const errors = await errorsOf("let = 1\n");
  if (errors.length === 0) throw new Error("want an error");
  assertEq(errors.filter((d) => d.code !== undefined), [], "errors with a code");
});

test("diagnostics: programs without an error", { skip }, async () => {
  const maps = "const a: Map<string, i32> = Map()\nconst b: Map<string, i32> = Map()\nprint(a == b)\n";
  const range = "let lo = 3\nlet hi = 0\nlet n = 0\nfor i in lo to hi { n = n + 1 }\nprint(n)\n";
  for (const src of [maps, range]) assertEq(await errorsOf(src), [], src);
});

test("diagnostics: data is read by its lengths, and not at all when it is malformed", () => {
  const read = (s: string) => decodeDiagData(new TextEncoder().encode(s));
  assertEq(read(""), {}, "empty");
  assertEq(read("6:member,4:area,7:modules,5:./ext,"), { member: ["area"], modules: ["./ext"] }, "two fields");
  assertEq(read("1:a,3:x,y,1:b,1::,"), { a: ["x,y"], b: [":"] }, "separators in a value");
  assertEq(read("1:m,1:b,1:m,1:a,"), { m: ["b", "a"] }, "a key twice, in order");
  const malformed = [
    "6:member", // no end
    "6:member,4:area", // no end of the last field
    "6:member,4:area,4:recv,", // a key with no value
    ":x,", // no length
    "x:1,", // a length that isn't a number
    "9:short,", // a length past the end
    "3:abcX", // another end
  ];
  for (const m of malformed) assertEq(read(m), {}, m);
});

test("diagnostics: a type written for an empty container is hinted only where its uses give it", { skip }, () => {
  const e = seedExports();
  const hinted = (path: string): string[] => {
    stageWithStd(e, readFileSync(join(ROOT, "tests/cases/inference", path), "utf8"));
    assertEq(e.checkSrc(), 0, path);
    return Array.from({ length: e.redunCount() }, (_, k) => textOf(e, "redunMsg", "Byte", k))
      .map((m) => /^redundant type annotation: `(\w+)`/.exec(m)?.[1] ?? m);
  };
  assertEq(hinted("empty-container-redundant-annotation-hinted.vl"), ["m", "l", "s", "c"], "redundant");
  assertEq(hinted("empty-container-owed-annotation-not-hinted.vl"), ["a", "rd"], "owed");
});

// ── the lint after a check ───────────────────────────────────────────────────
//
// `lintSrc` after `checkSrc` reads the tree that the check has parsed, so it must report what it reports alone: a check
// that changes the tree in place shows here. The programs are ones whose check has something to rewrite.

const LINTED: Record<string, string> = {
  plain: "function f(a: i32): i32 { return a + 1 }\nlet unusedOne = 2\nprint(f(3))\n",
  "a match on records": "type Move = { x: i32 }\ntype Stop = { why: string }\ntype Cmd = Move | Stop\n" +
    "function go(c: Cmd): i32 {\n  return match c {\n    Move{x} => x\n    Stop => 0\n  }\n}\nprint(go({ x: 7 }))\n",
  "a match on numbers": "function pick(n: i32): string {\n  return match n {\n" +
    '    1 => "one"\n    2 => "two"\n    _ => "many"\n  }\n}\nprint(pick(2))\n',
  "a value in a string": 'function name(): string { "vl" }\nprint("hello \\{name()}")\n',
  "a union of literals": 'type K = "a" | "b"\nconst k: K = "a"\nfunction take(v: K): string { return v }\nprint(take(k))\n',
  "a cast to an alias": "type W = f64\nconst w: W = 2.5\nprint((w as W) + 1.0)\n",
  "the place of a call": "function where(loc: { file: string, line: i32, col: i32 } = __callsite__): string {\n" +
    '  loc.file + ":" + i32ToStr(loc.line)\n}\nprint(where())\n',
  "`>=` after a type argument": "type Box<T> = { v: T }\nconst b: Box<i32>= { v: 41 }\n" +
    "const c: Box<Box<i32>>= { v: b }\nlet unusedOne = 2\nprint(c.v.v + 1)\nprint(c is Box<Box<i32>>== true)\n",
  "a method with the name of a built-in function": "type Foo = { v: i32 }\n" +
    "function fromCodePoints(self: Foo) { return self.v + 100 }\nconst f: Foo = { v: 10 }\nprint(f.fromCodePoints())\n",
  "overloads by receiver": "type A = { x: i32 }\ntype B = { s: string }\n" +
    'function describe(self: A): string { return "A" }\nfunction describe(self: B): string { return "B" }\n' +
    "const a: A = { x: 1 }\nprint(describe(a))\n",
  "a test of a record's contents": 'type R = { v: string | null }\ntype Q = { v: "a" | "b" }\n' +
    'function onR(r: R): boolean { return r is Q }\nprint(onR({ v: "a" }))\n',
  "a union of literals in a signature":
    'function at(n: i32): "a" | "b" { if n > 0 { return "a" } else { return "b" } }\nconst s = at(1)\nprint(s)\ns\n',
  "a call that never returns": 'function fail(): never { __trap__("boom") }\n' +
    'function call<T>(f: () => T) {\n  f()\n  print("returned")\n}\ncall(fail)\n',
  "many findings": 'import { fmtI32 } from "std:fmt"\nfunction dead(a: i32): i32 { return a }\n' +
    "let never = 1\nlet used = 2\nprint(used)\n",
};

/** What the lint says of `src` on `e`, after a check of it where `checked`. */
const findings = (e: Exports, src: string, checked: boolean): string[] => {
  e.srcReset();
  push(e.srcPush, src);
  if (checked) e.checkSrc();
  const n = e.lintSrc();
  if (n < 0) return ["a parse error"];
  return Array.from({ length: n }, (_, k) =>
    [
      textOf(e, "lintCode", "Byte", k), textOf(e, "lintSev", "Byte", k),
      e.lintLine(k), e.lintCol(k), e.lintEnd(k), textOf(e, "lintMsg", "Byte", k),
    ].join("|"));
};

test("lint: the same after a check as alone", { skip }, () => {
  // One instance for both, as a fresh one each would never read an earlier tree.
  for (const [name, src] of Object.entries(LINTED)) {
    const e = seedExports();
    assertEq(findings(e, src, true), findings(e, src, false), name);
  }
});

test("lint: no program is linted by the tree of another", { skip }, () => {
  const e = seedExports();
  const all = Object.values(LINTED);
  const alone = all.map((src) => findings(e, src, false));
  assertEq(all.map((src) => findings(e, src, true)), alone, "after all the others");
  if (alone.flat().length === 0) throw new Error("no program has a finding");
});

// ── the gate that asks for modules ───────────────────────────────────────────

const needsModules = (e: Exports, src: string): boolean => {
  e.srcReset();
  push(e.srcPush, src);
  return e.srcNeedsModules() !== 0;
};

test("gate: every row of the shared table, and the text staged last", { skip }, () => {
  const unescape = (s: string) => s.replace(/\\([nt\\])/g, (_, c) => c === "n" ? "\n" : c === "t" ? "\t" : "\\");
  const rows = readFileSync(join(ROOT, "tests/fixtures/module-gate-cases.tsv"), "utf8").split("\n")
    .filter((l) => l !== "" && !l.startsWith("#")).map((l) => l.split("\t"));
  const e = seedExports();
  const wrong = rows.filter(([, arms, , src]) => needsModules(e, unescape(src)) !== (arms === "true"));
  assertEq(wrong.map(([name]) => name), [], `wrong of ${rows.length} rows`);
  // Each on its own, without the table's `print`.
  const alone: [string, boolean][] = [
    ['export { a } from "./x"\n', true], ['print("v=\\{x}")\n', true],
    ['print("{plain}")\n', false], ['print("${x}")\n', false],
  ];
  const one = 'import { a } from "./x"\nprint(a)\n', none = "print(1)\n";
  for (const [src, want] of [...alone, [one, true], [none, false], [none, false], [one, true]] as [string, boolean][]) {
    assertEq(needsModules(e, src), want, src);
  }
});

// ── the command line ─────────────────────────────────────────────────────────

const DONE = 0, LIST_DIR = 1, READ_FILE = 2, PRINT_OUT = 4, PRINT_ERR = 5, DEFINE = 19;

/** What the compiler asks of a host that gets `argv` and has no files. */
const pumped = (argv: string[]): { code: number; err: string[]; defines: string[] } => {
  const e = seedExports();
  e.cliArgReset();
  for (const a of [...argv, "--color=never"]) {
    push(e.cliArgPush, a);
    e.cliArgCommit();
  }
  const err: string[] = [], defines: string[] = [];
  for (let n = 0; n < 1000; n++) {
    const asked = e.cliNext();
    if (asked === DONE) return { code: e.cliExitCode(), err, defines };
    else if (asked === PRINT_ERR) err.push(textOf(e, "cliCmdData", "At"));
    else if (asked === DEFINE) defines.push(textOf(e, "cliCmdData", "At"));
    else if (asked === READ_FILE) e.cliFileCommit(0);
    else if (asked === LIST_DIR) e.cliDirCommit(0);
    else if (asked !== PRINT_OUT) throw new Error(`the parser asked for command ${asked}`);
  }
  throw new Error("the parser never finished");
};

test("command line: `--extern` of `vl test`, and what is refused", { skip }, () => {
  const externs = ["test", "--extern", "A=1", "--extern=B=2"];
  assertEq(pumped([...externs, "t.vl"]).defines, ["A=1", "B=2"], "handed to the host");
  assertEq(pumped([...externs, "--help"]), { code: 0, err: [], defines: [] }, "help first");
  const wrong = "vl test: `--extern A` — the value is spelled NAME=VALUE, e.g. `CTXB=0`";
  assertEq(pumped(["test", "--extern", "A"]), { code: 2, err: [wrong], defines: [] }, "no value");
  const colour = "vl: `--color=purple` — --color takes always, never, or auto";
  assertEq(pumped(["check", "--color=purple", "x.vl"]).err, [colour], "a wrong colour");
});

test("command line: `vl std` where the host carries std", { skip }, () => {
  const facts = "--build-host=embedded\n1\nh\nh\n1\nio\t9\n";
  assertEq(pumped(["std", "--color-stderr=never", "--stdout-tty=no", facts]).code, 0, "its exit code");
});
