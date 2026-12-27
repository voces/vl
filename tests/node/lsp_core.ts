// The editor's answers from the new core (`compiler/core_ask.vl`): what a name is, where it is declared and
// what can stand there, in a checked file and while a statement of it is typed.
//
// Needs the tooling compiler, which alone holds the core: `vl build compiler/entry_tooling.vl -o
// /tmp/t.wasm`, then `VL_TOOLING_COMPILER=/tmp/t.wasm node --test tests/node/lsp_core.ts`.
// `scripts/both-cores.vl --check` runs it with the one it built.
import { writeFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { completionsAt, definitionAt, hoverAt, signatureHelpAt } from "../../lsp/src/features.ts";
import { type StdSurfaceCache, wrapStdReader } from "../../lsp/src/editorText.ts";
import type { WasmChecker } from "../../lsp/src/wasmChecker.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { LITERAL_PLACES, MATCH_ARMS, RECORD_PLACES, TYPES } from "./support/expected.ts";
import { exists } from "./support/tree.ts";
import { assertEq, exec, VL, withDir } from "./support/vl.ts";

const COMPILER = process.env.VL_TOOLING_COMPILER ?? "";
const skip = !(COMPILER && exists(COMPILER)) && "needs the tooling compiler ($VL_TOOLING_COMPILER)";

const load = (): WasmChecker => {
  const was = process.env.VL_CORE;
  process.env.VL_CORE = "new";
  try {
    return loadWasmChecker(COMPILER, () => {})!;
  } finally {
    if (was === undefined) delete process.env.VL_CORE;
    else process.env.VL_CORE = was;
  }
};
const checker = skip ? undefined : load();

const DEP = `/// Adds.
export function add(a: i32, b: i32) { return a + b }
export function twice(self: string) { return self + self }
`;
const reader = wrapStdReader((key: string) => key.endsWith("dep") || key.endsWith("dep.vl") ? DEP : undefined);
const cache: StdSurfaceCache = new Map();

// `text` with its caret taken out, and what an editor asks there.
const at = (marked: string, caret = "|") => {
  const i = marked.indexOf(caret), text = marked.slice(0, i) + marked.slice(i + 1);
  const above = marked.slice(0, i).split("\n");
  const pos = { line: above.length - 1, character: above[above.length - 1].length };
  const ctx = { checker: checker!, entryKey: "/w/main.vl", reader, log: () => {} };
  return { text, pos, ctx, check: () => checker!.check(text, "/w/main.vl", reader) };
};
const hover = async (marked: string): Promise<string | null> => {
  const { text, pos, ctx, check } = at(marked);
  await check();
  return await hoverAt(text, pos, ctx);
};
// What `vl type` lists of `text`.
const listing = (text: string, ...asks: string[]) =>
  withDir("vl-type", (dir) => {
    writeFileSync(`${dir}/a.vl`, text);
    return exec(VL, ["type", `${dir}/a.vl`, ...asks, "--compiler", COMPILER], { env: { VL_CORE: "new" } });
  });
// The labels offered at the caret when `checked` is the text that the editor had checked last.
const offers = async (checked: string, marked: string): Promise<string[]> => {
  const { text, pos, ctx } = at(marked);
  await checker!.check(checked, "/w/main.vl", reader);
  const before = checker!.graphCheckCount();
  const all = await completionsAt(text, pos, ctx, cache);
  assertEq(checker!.graphCheckCount() - before, 0, "checks for a key");
  return all.filter((c) => c.kind !== "keyword" && c.kind !== "snippet").map((c) => `${c.name}${c.detail ? `: ${c.detail}` : ""}`);
};

const HEAD = `import { add } from "./dep"
type Leaf = { size: i32, tag: string }
/// How many.
const LIMIT = 192
function sum(xs: Leaf[], by) {
  let n = 0
  for x in xs { n = n + x.size * by }
`;
const FOOT = `  return n
}
print(sum([{ size: 1, tag: "a" }], 2))
print(add(LIMIT, 1))
`;

test("lsp-core: hover gives the type, the comment and a constant's number", { skip }, async () => {
  const marked = (from: string, to: string) => (HEAD + FOOT).replace(from, to);
  assertEq(await hover(marked("x.size", "x.si|ze")), "```vl\nsize: i32\n```", "a field");
  assertEq(await hover(marked("sum(xs", "su|m(xs")), "```vl\nsum: (xs: Leaf[], by: i32) => i32\n```", "a function");
  assertEq(await hover(marked("add(LIMIT", "a|dd(LIMIT")), "Adds.\n\n```vl\nadd: (a: i32, b: i32) => i32\n```", "an import");
  assertEq(await hover(marked("(LIMIT", "(LI|MIT")), "How many.\n\n```vl\nLIMIT: i32 = 192\n```\n\ninteger constant; typed at each use", "a constant");
  assertEq(await hover(marked("print(sum", "pri|nt(sum")), "```vl\nprint: (i32 | i64 | f32 | f64 | boolean | string) => void\n```", "a builtin");
});

test("lsp-core: a definition is found in the file and in the module that declares it", { skip }, async () => {
  const site = async (from: string, to: string) => {
    const { text, pos, ctx, check } = at((HEAD + FOOT).replace(from, to));
    await check();
    const d = await definitionAt(text, pos, ctx);
    return d && [d.key ?? "/w/main.vl", d.range.start.line, d.range.start.character];
  };
  assertEq((await site("x.size", "|x.size"))?.slice(1), [6, 6], "a variable");
  assertEq((await site("xs: Leaf", "xs: Le|af"))?.slice(1), [1, 5], "a type");
  const dep = await site("add(LIMIT", "a|dd(LIMIT");
  assertEq([String(dep?.[0]).includes("dep"), dep?.[1], dep?.[2]], [true, 1, 16], "an import");
});

test("lsp-core: after a dot come the fields, the methods and the functions that take the value", { skip }, async () => {
  const fields = await offers(HEAD + FOOT, HEAD + "  xs[0].|\n" + FOOT);
  assertEq(fields.slice(0, 2), ["size: i32", "tag: string"], "a record");
  const text = await offers(HEAD + FOOT, HEAD + "  if xs[0].tag.|\n" + FOOT);
  for (const one of ["length: i32", "cpLen: () => i32", "trim: () => string"]) {
    assertEq(text.includes(one), true, `${one} in ${text.join(", ")}`);
  }
});

test("lsp-core: a call that lacks arguments still answers for what is written in it", { skip }, async () => {
  for (const typed of ["  add(xs[0].|)\n", "  add(xs[0].|\n", "  sum(xs, xs[0].|, 1)\n", "  nowhere(xs[0].|)\n"]) {
    const fields = await offers(HEAD + FOOT, HEAD + typed + FOOT);
    assertEq(fields.slice(0, 2), ["size: i32", "tag: string"], typed.trim());
  }
  assertEq(await hover(HEAD + "  add(xs[0].si|ze)\n" + FOOT), "```vl\nsize: i32\n```", "hover");
});

test("lsp-core: a type that is a `typeof` is shown as written, wherever it stands", { skip }, async () => {
  const text = "const x = { a: 1 }\nfunction f(p: typeof x, n: i32): i32 { return p.a + n }\nlet y: typeof x = x\nprint(f(y, 1))\n";
  for (const one of ["p: typeof", "y: typeof"]) {
    const got = await hover(text.replace(one, `|${one}`));
    assertEq(got?.includes(`${one[0]}: typeof x = {a: i32}`), true, `${one} in ${got}`);
  }
});

test("lsp-core: a name that several modules export has a repair that names them all", { skip }, async () => {
  for (const count of [1, 2, 3, 4]) {
    const names = Array.from({ length: count }, (_, k) => `dep${k}`);
    const files = wrapStdReader((key: string) => names.some((n) => key.endsWith(n) || key.endsWith(`${n}.vl`)) ? `export function zork(n: i32): i32 { return n }\nexport const own${/\d/.exec(key)} = 1\n` : undefined);
    const text = `${names.map((n, k) => `import { own${k} } from "./${n}"\n`).join("")}${names.map((_, k) => `print(own${k})\n`).join("")}print(zork(1))\n`;
    const all = await checker!.check(text, "/w/main.vl", files);
    const one = all.find((d) => d.message.includes("zork"));
    assertEq([one?.code, JSON.stringify(one?.data).split("dep").length - 1], ["missing-import", count], `${count}: ${JSON.stringify(all)}`);
  }
});

test("lsp-core: a getter and the fields under a \"new\" type are offered", { skip }, async () => {
  const made = `type Box = new { wide: i32 }
get area(self: Box): i32 { return self.wide * 2 }
function show(b: Box) {
  print(b.wide)
}
show(Box({ wide: 1 }))
`;
  const got = await offers(made, made.replace("b.wide", "b.|"));
  assertEq(["wide: i32", "area: i32"].filter((one) => !got.includes(one)), [], got.join(", "));
});

test("lsp-core: a variable with no first value that a closure writes has its type", { skip }, async () => {
  const text = `function f() {
  let n: i32
  const set = () => { n = 3 }
  set()
  print(n)
}
f()
`;
  assertEq(await hover(text.replace("print(n)", "print(|n)")), "```vl\nn: i32\n```", "hover");
});

test("lsp-core: elsewhere come the names in reach, also in a line that is half typed", { skip }, async () => {
  for (const typed of ["  print(|\n", "  const m = |\n", "  |\n", "  if|\n", "  const|\n", "  return|\n", "  n = n |\n", "  n = in|\n"]) {
    const names = await offers(HEAD + FOOT, HEAD + typed + FOOT);
    for (const one of ["n: i32", "xs: Leaf[]", "by: i32", "LIMIT: const LIMIT = 192", "add: (a: i32, b: i32) => i32"]) {
      assertEq(names.includes(one), true, `${one} at ${typed.trim()} in ${names.join(", ")}`);
    }
  }
});

test("lsp-core: a file with a mistake elsewhere still answers", { skip }, async () => {
  assertEq(await hover((HEAD + FOOT).replace("x.size", "x.si|ze") + "const wrong: i32 = \"a\"\nfunction broken( {\n"), "```vl\nsize: i32\n```", "a field");
});

test("lsp-core: a file of exports that others call is no mistake", { skip }, async () => {
  const lib = "export function id<T>(x: T): T { return x }\nexport function both(a, b) { return a + b }\n";
  assertEq(await checker!.check(lib, "/w/lib.vl", reader), [], "diagnostics");
});

test("lsp-core: a long file is read by what changed in it", { skip }, async () => {
  // Long enough that the host hands over the changed bytes alone, with characters of two to four bytes about.
  const long = "// \u00e9\u{1f600}\n".repeat(3000);
  const tail = 'function label(n: i32) { return "\u00e9" }\n' + long;
  const full = (last: string) => HEAD + FOOT + long + `const last = "${last}" + label(3)\n` + tail;
  assertEq(await hover(full("\u{1f600}").replace("x.size", "x.si|ze")), "```vl\nsize: i32\n```", "as it was checked");
  for (const text of ["\u{1f601}", "\u{1f601}\u00e9", "\u{1f641}\u00e9", "", "a"]) {
    const { text: now, pos, ctx } = at(full(text).replace("label(3)", "la|bel(3)"));
    assertEq(await hoverAt(now, pos, ctx), "```vl\nlabel: (n: i32) => string\n```", `with "${text}"`);
  }
});

test("lsp-core: a definition is where the text has it now, also when lines were typed right above it", { skip }, async () => {
  const text = `const LIMIT = 192
function first(xs: i32[]): i32 {
  return xs[0]
}
function second(n: i32): i32 {
  return fir|st([n]) + LIMIT
}
print(second(1))
`;
  await checker!.check(text.replace("|", ""), "/w/main.vl", reader);
  for (const [from, to, line, character] of [
    ["192\n", "192\n\n", 2, 9],
    ["192\n", "192\n// a\n// b\n", 3, 9],
    ["{\n  return xs", "{\n\n  return xs", 1, 9],
    ["function first(", "export function first(", 1, 16],
    ["function first(xs: i32[]): i32 {", "function first(xs: i32[]): i32 { return (", 1, 9],
  ] as const) {
    const { text: now, pos, ctx } = at(text.replace(from, to));
    const { start } = (await definitionAt(now, pos, ctx))!.range;
    assertEq([start.line, start.character], [line, character], JSON.stringify(to));
  }
});

// What the type at `‸` offers, before the names in scope: `sortText` marks those items.
const expected = async (marked: string): Promise<string> => {
  const { text, pos, ctx } = at(marked, "‸");
  return (await completionsAt(text, pos, ctx, cache)).filter((c) => c.sortText !== undefined).map((c) => c.name).join(" ");
};

test("lsp-core: a record literal is offered the fields it lacks", { skip }, async () => {
  for (const [code, want] of RECORD_PLACES) {
    const got = await expected(TYPES + code + "\n");
    assertEq(got, want, code);
  }
});

test("lsp-core: a place of literals is offered them", { skip }, async () => {
  const wrong: string[] = [];
  // What a test left of a type is in the core's own order.
  const sorted = (names: string) => names.split(" ").sort().join(" ");
  const places = LITERAL_PLACES.concat(MATCH_ARMS.map(([arms, want]) => [`function f(d: D) { match d {\n${arms}\n} }`, want]));
  for (const [code, want] of places) {
    const got = await expected(TYPES + code + "\n");
    if (sorted(got) !== sorted(want)) wrong.push(`${code}: want ${want}, got ${got}`);
  }
  assertEq(wrong, [], "places");
  assertEq(await expected(TYPES + "go(1, ‸)\n"), '"north" "south" "east-ish"', "an argument");
});

test("lsp-core: a call that is typed shows what its function takes", { skip }, async () => {
  const dep = 'import { add } from "./dep"\nconst SEP = "-"\ntype D = "north" | "south"\n' +
    'function greet(name: string, times: i32 = 2, end: string = SEP) { return name }\n' +
    "function shout(self: string, n) { return self + n }\nfunction same<T>(x: T, y: T): T { return x }\n" +
    'function go(d: D): D { return d }\nfunction none() { return 1 }\n"a".shout("b")\n';
  for (const [code, want] of [
    ["greet(‸", '(name: string, times: i32 = 2, end: string = SEP) => string @0'],
    ['greet("a", ‸)', '(name: string, times: i32 = 2, end: string = SEP) => string @1'],
    ['greet("a", 1, "b", ‸)', '(name: string, times: i32 = 2, end: string = SEP) => string @3'],
    ['function f() {\n  greet("a", \n  ‸\n}', '(name: string, times: i32 = 2, end: string = SEP) => string @1'],
    ['greet("a‸', '(name: string, times: i32 = 2, end: string = SEP) => string @0'],
    ['if go(greet("a", ‸', '(name: string, times: i32 = 2, end: string = SEP) => string @1'],
    ['"a".shout(‸)', "(n: string) => string @0"],
    ['shout("x", ‸', "(self: string, n: string) => string @1"],
    ["same(1, ‸", "(x: T, y: T) => T @1"],
    ["none(‸)", "() => i32 @0"],
    ["go(‸)", '(d: D) => D @0'],
    ["add(1, ‸)", "(a: i32, b: i32) => i32 @1"],
    ["const lam = (a: i32, b: string) => a\nlam(1, ‸)", "(a: i32, b: string) => i32 @1"],
    ["function with(f: (i32, string) => i32) { return f(1, ‸) }", "(i32, string) => i32 @1"],
    ['print("v=\\{greet("q", ‸)}")', '(name: string, times: i32 = 2, end: string = SEP) => string @1'],
  ]) {
    const { text, pos, ctx } = at(dep + code + "\n", "‸");
    const got = await signatureHelpAt(text, pos, ctx);
    assertEq(got ? `${got.label.slice(got.label.indexOf("("))} @${got.activeParameter}` : "", want, code);
  }
});

test("lsp-core: a variable that holds a function is its own place, with the function's types", { skip }, async () => {
  const src = `type R = { f: (i32) => string }
const lam = (a: i32) => a + 1
function many(k: i32) {
  const g = (b: string) => b.length + k
  const other = lam
  function inner(z: i32) { return z * k }
  return g("a") + other(k) + inner(2)
}
print(many(1))
`;
  const wrong: string[] = [];
  for (const [mark, hovered, line] of [
    ["lam\n", "lam: (a: i32) => i32", 1],
    ['g("a")', "g: (b: string) => i32", 3],
    ["other(k)", "other: (a: i32) => i32", 4],
    ["inner(2)", "inner: (z: i32) => i32", 5],
    ["b.length", "b: string", 3],
    ["k\n  const", "k: i32", 2],
    ["z * k", "z: i32", 5],
  ] as const) {
    const marked = src.replace(mark, `|${mark}`);
    const { text, pos, ctx } = at(marked);
    const said = await hover(marked), place = (await definitionAt(text, pos, ctx))?.range.start.line;
    if (said !== `\`\`\`vl\n${hovered}\n\`\`\`` || place !== line) wrong.push(`${mark}: ${said} at ${place}`);
  }
  assertEq(wrong, [], "answers");
});

test("lsp-core: vl type lists every name that a file declares, with the types of its calls", { skip }, async () => {
  const text = `type Point = { x: i32, y: i32 }
function first<T>(xs: T[]): T { return xs[0] }
const inc = (n) => n + 1
function total(ps: Point[]) {
  let sum = 0
  for p in ps { sum = sum + p.x }
  return sum
}
function tag(self: i32) { return "i" }
function tag(self: string) { return "s" }
print(inc(first([1])) + total([{ x: 1, y: 2 }]))
print(1.tag() + "a".tag())
`;
  assertEq((await listing(text)).out, `1:6 type Point: {x: i32, y: i32}
1:16 field Point.x: i32
1:24 field Point.y: i32
2:10 function first: <T>(xs: T[]) => T
2:19 parameter first.xs: T[]
3:7 binding inc: (n: i32) => i32
3:14 parameter inc.n: i32
4:10 function total: (ps: Point[]) => i32
4:16 parameter total.ps: Point[]
5:7 local total.sum: i32
6:7 local total.p: Point
9:10 function tag: (self: i32) => string
9:14 parameter tag.self: i32
10:10 function tag: (self: string) => string
10:14 parameter tag.self: string
`, "the listing");
  assertEq((await listing(text, "sum", "--at", "6:31", "--at", "11:1", "--at", "11:11")).out, `5:7 local total.sum: i32
6:31 member x: i32
11:1 builtin print: (i32 | i64 | f32 | f64 | boolean | string) => void
11:11 function first: (xs: i32[]) => i32
`, "one name and three places");
  // An import names what the other module has, whatever this one calls by that name.
  const renamed = `import { count as last } from "std:array"\nconst count = "x"\nprint(last([1], 1))\nprint(count)\n`;
  assertEq((await listing(renamed, "--at", "1:10")).out.includes("=>"), true, "a name imported under another");
  // A function inside a generic one that reads its variable.
  const inside = "function g<T>(r: T): T {\n  const f = () => r\n  return f()\n}\nprint(g(1))\n";
  assertEq((await listing(inside, "r", "f", "g")).out, `1:10 function g: <T>(r: T) => T
1:15 parameter g.r: T
2:9 local g.f: () => i32
`, "a lambda in a generic function");
  // A type that a function declares, the names of a pattern, and fields with keywords for names.
  const places = `type Move = { plain: i32, type: i32 }
function f(m: Move | null): i32 {
  type P = { x: i32 }
  const p: P = { x: 1 }
  return match m {
    Move{plain, type: t} => plain + t + p.x
    null => 0
  }
}
const top = f({ plain: 1, type: 2 })
print(top)
`;
  assertEq((await listing(places)).out, `1:6 type Move: {plain: i32, type: i32}
1:15 field Move.plain: i32
1:27 field Move.type: i32
2:10 function f: (m: Move | null) => i32
2:12 parameter f.m: Move | null
3:8 type P: {x: i32}
3:14 field f.P.x: i32
4:9 local f.p: P
6:10 local f.plain: i32
6:23 local f.t: i32
10:7 binding top: i32
`, "names in a function's own type and in a pattern");
  // What a generic function gives, whatever its calls hand it.
  assertEq((await listing("function same<T>(x: T) { return x }\nprint(same(1))\nprint(same(\"s\"))\n", "same")).out,
    "1:10 function same: <T>(x: T) => T\n", "a generic function's result");
  const none = await listing(text, "nope", "--at", "6:9");
  assertEq(none.code, 1, "exit code");
  assertEq(none.err.split("\n").length, 3, "lines about what has no answer");
});

const SHAPES = `export type Dot = { x: i32 }
export type Line = { from: i32, to: i32 }
export type Shape = Dot | Line
export function shapeAt(i: i32): Shape { return if i == 0 { { x: 1 } } else { { from: 1, to: 2 } } }
`;
const DRAWN = `import { Shape, shapeAt } from "./shapes"
type Size = new { w: i32, h: i32 }
get area(self: Size): i32 { return self.w * self.h }
function grown(s: Size, by): Size { return { w: s.w + by, h: s.h } }
function never(s, k: i32) {
  const n = k
  return s.name + n.nope(k) + s.area
}
const first = shapeAt(0)
const big = grown({ w: 1, h: 2 }, 3)
let h = big.area
h = h + 1
print(h)
print(first is { x: i32 })
`;
const drawnReader = wrapStdReader((key: string) => key.includes("shapes") ? SHAPES : undefined);
type Named = { range: { start: { line: number; character: number }; end: { character: number } }; isDecl?: boolean };
const DRAWN_KEY = "/w/drawn.vl";
// The text of `line:character` places as `name@line:column`, counted from 1, in the order of the file.
const spots = (text: string, all: readonly { line: number; char: number }[]) =>
  all.toSorted((a, b) => a.line - b.line || a.char - b.char)
    .map((t) => `${text.split("\n")[t.line].slice(t.char).match(/^\w*/)![0]}@${t.line + 1}:${t.char + 1}`);
// All that the server asks about a whole file, each as one text.
const wholeOf = async (c: WasmChecker, text: string): Promise<Record<string, string>> => {
  const by = async <T extends { line: number; char: number }>(all: Promise<readonly T[]>, kind: (t: T) => unknown) =>
    (await all).toSorted((a, b) => a.line - b.line || a.char - b.char)
      .map((t) => `${spots(text, [t])[0]} ${kind(t)}`).join("\n");
  const uses = await c.bindingsAt(text, DRAWN_KEY, drawnReader);
  return {
    colors: await by(c.tokensAt(text, DRAWN_KEY, drawnReader), (t) => ["variable", "parameter", "function"][t.bindKind]),
    fields: await by(c.memberTokensAt!(text, DRAWN_KEY, drawnReader), (t) => t.isMethod ? "method" : t.isGetter ? "getter" : "field"),
    hints: (await c.inlayHintsAt(text, DRAWN_KEY, drawnReader)).toSorted((a, b) => a.line - b.line || a.col - b.col)
      .map((h) => `${h.line}:${h.col} ${["", "gives ", "for "][h.kind]}${h.type}`).join("\n"),
    uses: uses.map((u) => {
      const to = u.decl === undefined ? "-" : `${u.decl.key.split("/").at(-1)}:${u.decl.line + 1}:${u.decl.character + 1}`;
      return `${u.range.start.line + 1}:${u.range.start.character + 1} ${to}`;
    }).sort().join("\n"),
  };
};

test("lsp-core: references, highlights and colors of a file", { skip }, async () => {
  const same = async (line: number, word: string) => {
    const all: readonly Named[] = await checker!.occurrencesAt(DRAWN, DRAWN_KEY, drawnReader, line - 1, DRAWN.split("\n")[line - 1].search(`\\b${word}\\b`));
    return spots(DRAWN, all.map((r) => ({ line: r.range.start.line, char: r.range.start.character }))).join(" ");
  };
  assertEq(await same(11, "h"), "h@11:5 h@12:1 h@12:5 h@13:7", "a variable, not the field of its name");
  assertEq(await same(4, "by"), "by@4:25 by@4:55", "a parameter");
  assertEq(await same(6, "n"), "n@6:9 n@7:19", "a variable of a function that nothing calls");
  assertEq(await same(3, "area"), "area@3:5 area@11:13", "a getter");
  assertEq(await same(9, "shapeAt"), "shapeAt@9:15", "an imported name, whose place in the import the server adds");
  const local = `function f(p: { x: i32 }) {
  const foo = (self: { x: i32 }) => self.x + 24
  return p.foo()
}
print(f({ x: 1 }))
`;
  const uses = await checker!.occurrencesAt(local, DRAWN_KEY, drawnReader, 1, 8);
  assertEq(uses.map((r) => `${r.range.start.line + 1}:${r.range.start.character + 1}`).sort().join(" "), "2:9 3:12", "a method in a local variable");
  const { colors, fields } = await wholeOf(checker!, DRAWN);
  for (const line of ["shapeAt@9:15 function", "grown@4:10 function", "by@4:55 parameter", "h@12:1 variable", "k@7:26 parameter"]) {
    assertEq(colors.split("\n").includes(line), true, `${line} in\n${colors}`);
  }
  for (const line of ["w@4:51 field", "area@11:13 getter", "name@7:12 field", "nope@7:21 method"]) {
    assertEq(fields.split("\n").includes(line), true, `${line} in\n${fields}`);
  }
});

test("lsp-core: inlay hints name types, results and literal arguments", { skip }, async () => {
  const { hints } = await wholeOf(checker!, DRAWN);
  assertEq(hints, `4:26 i32
6:9 i32
9:11 Shape
9:22 for i
10:9 Size
10:34 for by
11:5 i32`, "hints");
  // `null` stands beside the name.
  const text = `import { Shape, shapeAt } from "./shapes"
function maybe(i: i32) { return if i > 1 { shapeAt(i) } else { null } }
const all = [shapeAt(1)]
const m = maybe(2)
print(all.length)
print(m == null)
`;
  assertEq((await wholeOf(checker!, text)).hints.split("\n").filter((h) => !h.includes(" for ")).join("\n"),
    "2:14 gives Shape | null\n3:9 Shape[]\n4:7 Shape | null", "a union by its name");
});

test("lsp-core: after a key a whole file reads as a check of it would", { skip }, async () => {
  const other = load();
  await checker!.check(DRAWN, DRAWN_KEY, drawnReader);
  await wholeOf(checker!, DRAWN);
  for (const [from, to] of [
    ["  const n = k\n", "  const more = k\n  const n = more\n"],
    ["{ return { w: s.w + by, h: s.h } }", "{\n  const add = (n: i32) => n + by\n  const both = () => {\n    const w = add(s.w)\n    return w\n  }\n  return { w: both(), h: s.h }\n}"],
    ["{ return { w: s.w + by, h: s.h } }", "{\n  const w = s.w + by\n  return { w, h: s.h }\n}"],
    ["get area(self: Size)", "// The size.\nget area(self: Size)"],
    ["function grown(s: Size, by)", "\nfunction grown(s: Size, by)"],
    ["  return s.name + n.nope(k) + s.area\n", "  return k\n"],
    ["let h = big.area\n", "let h = big.area + grown(big, 2).w\n"],
  ]) {
    const now = DRAWN.replace(from, to);
    const before = checker!.graphCheckCount();
    const got = await wholeOf(checker!, now);
    assertEq(checker!.graphCheckCount() - before, 0, `checks for ${JSON.stringify(to)}`);
    await other.check(now, DRAWN_KEY, drawnReader);
    const want = await wholeOf(other, now);
    for (const k of Object.keys(want)) assertEq(got[k].split("\n").sort().join("\n"), want[k].split("\n").sort().join("\n"), `${k} after ${JSON.stringify(to)}`);
  }
});

test("lsp-core: a constant is of the type that each place makes it", { skip }, async () => {
  const text = `const SIZE = 192
const F = 0.1
const a: i64 = SIZE
const b: f32 = F
const c: i64 | string = SIZE
function wide(n: i64) { return n + SIZE }
print(wide(SIZE) + a)
print(b)
print(c)
`;
  for (const [line, code] of [
    ["const a: i64 = SI‸ZE", "SIZE: i64 = 192"],
    ["const b: f32 = ‸F", "F: f32 = 0.10000000149011612"],
    ["const c: i64 | string = SI‸ZE", "SIZE: i64 = 192"],
    ["return n + SI‸ZE", "SIZE: i64 = 192"],
    ["const SI‸ZE", "const SIZE = 192"],
  ]) {
    const { text: now, pos, ctx, check } = at(text.replace(line.replace("‸", ""), line), "‸");
    await check();
    assertEq((await hoverAt(now, pos, ctx))?.includes(`\n${code}\n`), true, `${line}: ${code}`);
  }
});

test("lsp-core: a function's type says the names that its text gives", { skip }, async () => {
  const text = `type Call = (fn: i32, rcx: (x: i32) => i64) => i32
function h(a: i32, b) { return a }
function run(hook: Call, cb: ((x: i32) => i32), bare: (i32) => i32) { return cb(1) + bare(2) }
const g: Call = h
print(run(g, (n) => n, (n) => n))
`;
  for (const [line, type] of [
    ["type Ca|ll", "(fn: i32, rcx: (i32) => i64) => i32"],
    ["ho|ok: Call", "(fn: i32, rcx: (i32) => i64) => i32"],
    ["c|b: ((x", "(x: i32) => i32"],
    ["ba|re: (i32)", "(i32) => i32"],
    ["const |g: Call", "(fn: i32, rcx: (i32) => i64) => i32"],
  ]) {
    const { text: now, pos, ctx, check } = at(text.replace(line.replace("|", ""), line));
    await check();
    assertEq((await hoverAt(now, pos, ctx))?.includes(type), true, `${line}: ${type}, got ${await hoverAt(now, pos, ctx)}`);
  }
});
