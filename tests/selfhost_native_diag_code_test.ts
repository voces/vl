// The diagnostic CATEGORY-code ABI (`diagCodeLen`/`diagCodeByte`, review N24):
// an emitter-capability rejection — a program the type system ACCEPTS but
// codegen cannot lower yet — is raised on a DISTINCT channel with the stable
// `unsupported-lowering` code, so tooling can tell codegen maturity apart from
// a type-soundness verdict. Both categories are errors (`checkSrc` rc 2): an
// unbuildable program must not pass `vl check`; only the code differs.
//
// AND ITS DATA TWIN (`diagDataLen`/`diagDataByte`). A code is a BARE CATEGORY;
// anything a category needs to say rides the parallel payload pair, netstring
// encoded (`typecheck.diagDataField`, decoded by `compiler/diagnostics.ts`
// `decodeDiagData`). Every diagnostic without one answers a zero-length payload,
// so "no data" is one path and not two.
//
// Loads the real seed (`build/vl-compiler.wasm`) directly — absent (fresh
// clone, no `refresh-compiler.sh` yet) the tests self-ignore, the same
// convention as the other seed-driven suites.
//
// Run with:  deno test -A tests/selfhost_native_diag_code_test.ts

const SEED = filePath(new URL("../build/vl-compiler.wasm", import.meta.url));
const seedExists = (() => {
  try {
    Deno.statSync(SEED);
    return true;
  } catch {
    return false;
  }
})();
const ignore = !seedExists;
if (ignore) {
  console.warn(
    "[diag-code] skipped — missing seed wasm. Build: bash scripts/refresh-compiler.sh",
  );
}

import { filePath } from "./support/filePath.ts";
import { decodeDiagData } from "../compiler/diagnostics.ts";
import type { VLDiagnosticData } from "../compiler/diagnostics.ts";

type Exports = Record<string, (...args: number[]) => number>;

type Diag = { message: string; code: string; data: VLDiagnosticData; raw: string };

// One compiled Module for the file, a FRESH Instance per test. Compiling is the
// expensive half and a `WebAssembly.Module` is immutable, so hoisting it changes
// nothing a test can observe — every test still gets its own store, which is what
// keeps `modReset`/`srcReset` honest. The same split is `tests/support/sharedInstance.ts`.
const module = seedExists ? new WebAssembly.Module(Deno.readFileSync(SEED)) : undefined;

const instantiate = (): Exports => {
  if (!module) throw new Error(`no seed at ${SEED}`);
  return new WebAssembly.Instance(module, {}).exports as unknown as Exports;
};

// STAGE 2c: the element is a UTF-8 byte, not a code point.
const readBytes = (len: number, at: (j: number) => number): Uint8Array => {
  const bytes = new Uint8Array(len);
  for (let j = 0; j < len; j++) bytes[j] = at(j);
  return bytes;
};
const readString = (len: number, at: (j: number) => number): string =>
  new TextDecoder().decode(readBytes(len, at));

/** One diagnostic's three channels: sentence, category code, decoded payload.
 *  `raw` is the payload's undecoded bytes, kept so a format change is visible in
 *  the failure message rather than only in a decoded field going missing. */
const diagAt = (exp: Exports, i: number): Diag => {
  const dataBytes = readBytes(exp.diagDataLen(i), (j) => exp.diagDataByte(i, j));
  return {
    message: readString(exp.diagMsgLen(i), (j) => exp.diagMsgAt(i, j)),
    code: readString(exp.diagCodeLen(i), (j) => exp.diagCodeByte(i, j)),
    data: decodeDiagData(dataBytes),
    raw: new TextDecoder().decode(dataBytes),
  };
};

/** Check `src` on a fresh store; return each diagnostic's three channels. */
const check = (
  exp: Exports,
  src: string,
): { rc: number; diags: Diag[] } => {
  exp.modReset();
  exp.srcReset();
  for (const ch of src) exp.srcPush(ch.codePointAt(0)!);
  const rc = exp.checkSrc();
  const diags: Diag[] = [];
  if (rc !== 0) {
    const n = exp.diagCount();
    for (let i = 0; i < n; i++) diags.push(diagAt(exp, i));
  }
  return { rc, diags };
};

Deno.test({
  name: "diag-code: an emitter-capability rejection carries `unsupported-lowering`",
  ignore,
}, () => {
  const exp = instantiate();
  // A test-only capability refusal (`setTestUnsupported`, unreachable from a user program): what
  // this pins is the CHANNEL, that a capability admission carries a stable code. A real open gap
  // as the witness moved every time its gap closed (seven times, the last D16037).
  exp.setTestUnsupported(1);
  const { rc, diags } = check(
    exp,
    [
      "function go() {",
      "  __vl_test_unsupported__()",
      "}",
      "go()",
      "",
    ].join("\n"),
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "unsupported-lowering") {
    throw new Error(
      `expected code "unsupported-lowering", got: ${JSON.stringify(diags[0])}`,
    );
  }
});

Deno.test({
  name: "diag-code: a type-soundness rejection carries no code",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(exp, 'const x: i32 = "nope"\nprint(x)\n');
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "") {
    throw new Error(`expected an empty code, got: ${JSON.stringify(diags[0])}`);
  }
});

Deno.test({
  name: "diag-code: a parse diagnostic carries no code",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(exp, "let = 1\n");
  if (rc !== 1) throw new Error(`expected rc 1 (parse stage), got ${rc}`);
  if (diags.length === 0) throw new Error("expected a parse diagnostic");
  for (const d of diags) {
    if (d.code !== "") {
      throw new Error(`expected an empty code, got: ${JSON.stringify(d)}`);
    }
  }
});

// THE PRINT DOMAIN IS A RULE, AND THAT IS THE ASSERTION. `print` takes one value of
// `(i32 | i64 | f32 | f64 | boolean | string)` (`typecheck.printDomainStr`, which
// `driver.builtinScan` also renders as the LSP completion detail). A CONTAINER is outside
// that domain, so it is refused as an ordinary out-of-domain argument — a plain type error
// with NO category code, because the language has never said
// what `print([1, 2, 3])` OUTPUTS (D711).
//
// ITS OLD TWIN IS GONE, AND THE ASYMMETRY IS THE LESSON. A boxed VALUE UNION is INSIDE the
// domain — every arm prints on its own — so it was never a rule and never a rendering
// question, only a missing tag dispatch, and D712 built it: `print(<i32 | string>)` runs
// (`tests/cases/types/print-union-runs.vl`). The test to keep is this one, and its point is
// that the container refusal must NOT drift onto the capability channel. It did, for the
// container arms of a UNION: `i32 | i32[]` printed "not yet supported by codegen" while
// `i32 | (() => i32)` printed the domain sentence, one rule wearing two sentences decided
// by whether the box ABI happened to give the arm a code. Both are the domain sentence now.
Deno.test({
  name: "diag-code: print of a CONTAINER is a domain error, carrying no code",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(exp, "const xs = [1, 2, 3]\nprint(xs)\n");
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "") {
    throw new Error(
      `expected an empty code (a domain error, not a capability admission), got: ${
        JSON.stringify(diags[0])
      }`,
    );
  }
  if (!diags[0].message.includes("print expects one scalar or string value")) {
    throw new Error(
      `expected the domain sentence, got: ${JSON.stringify(diags[0])}`,
    );
  }
  if (/not yet supported by codegen|no lowering/.test(diags[0].message)) {
    throw new Error(
      `a domain rejection must not concede the program is buildable: ${
        JSON.stringify(diags[0])
      }`,
    );
  }
});

// MAP EQUALITY IS THE SAME SPLIT, ONE OPERATOR OVER. `m1 == m2` used to carry the
// `unsupported-lowering` code while its one-constructor neighbour `{[string]: i32}[] == …`
// carried the SOUNDNESS sentence with no code — two channels, two verdicts, one value. A
// map's entries are insertion-ORDERED and observable that way, so `==` would have to choose
// between order-sensitive and set-like; that is a language decision, not a missing core.
// `silent-class-inventory` D754 carries the ruling. A change that puts map `==` back on the
// capability channel reddens here.
Deno.test({
  name: "diag-code: `==` over a MAP is a domain error, carrying no code",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(
    exp,
    "const a: {[string]: i32} = Map()\nconst b: {[string]: i32} = Map()\nprint(a == b)\n",
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "") {
    throw new Error(
      `expected an empty code (a domain error, not a capability admission), got: ${
        JSON.stringify(diags[0])
      }`,
    );
  }
  if (!diags[0].message.includes("a map has no defined value equality")) {
    throw new Error(
      `expected the domain sentence, got: ${JSON.stringify(diags[0])}`,
    );
  }
  if (/not yet supported by codegen|no lowering/.test(diags[0].message)) {
    throw new Error(
      `a domain rejection must not concede the program is buildable: ${
        JSON.stringify(diags[0])
      }`,
    );
  }
});

// ── D1230: the `ufcs-not-imported` PAYLOAD ───────────────────────────────────
// The other kind of code on this channel. `unsupported-lowering` is a CATEGORY —
// one word, and everything a consumer needs is in it. `ufcs-not-imported` also
// has to carry an ANSWER: which name, from which module(s), on what receiver, so
// an editor's quick-fix can write the import without parsing English.
//
// THE CODE STAYS A BARE CATEGORY AND THE ANSWER RIDES `data`, which is what this
// test is here to pin. The payload is a netstring sequence read as alternating
// key/value (`typecheck.diagDataField`); a repeated key is a list, so `modules`
// appears once per candidate and no field needs an in-band separator. Nothing in
// it is order-dependent and no value's characters can bite the framing — the
// round-trip test below is the witness, not the argument.
//
// Driving it needs a MODULE GRAPH, which `check` above cannot build: the whole
// point of the diagnostic is a name exported by another module. `checkGraph`
// serves the fetch loop from an in-memory map, so the fixture is self-contained
// and does not depend on anything under `std/`.

/** Fail unless `got` deep-equals `want` (both plain string→string[] records). */
const sameData = (got: VLDiagnosticData, want: VLDiagnosticData, where: string) => {
  const norm = (d: VLDiagnosticData) =>
    JSON.stringify(Object.keys(d).sort().map((k) => [k, d[k]]));
  if (norm(got) !== norm(want)) {
    throw new Error(
      `${where}: expected data ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
    );
  }
};

/** Check `entrySrc` on a fresh store with `mods` (key -> source) served to the
 *  module fetch loop; return each diagnostic's three channels. */
const checkGraph = (
  exp: Exports,
  entryKey: string,
  entrySrc: string,
  mods: Record<string, string>,
): { rc: number; diags: Diag[] } => {
  const push = (text: string, sink: (cp: number) => number) => {
    for (const ch of text) sink(ch.codePointAt(0)!);
  };
  exp.modReset();
  const commit = (key: string, source: string | undefined) => {
    push(key, exp.modKeyPush);
    if (source !== undefined) push(source, exp.modSrcPush);
    exp.modCommit(source !== undefined ? 1 : 0);
  };
  commit(entryKey, entrySrc);
  for (;;) {
    const n = exp.modPendingCount();
    if (n === 0) break;
    const keys: string[] = [];
    for (let i = 0; i < n; i++) {
      keys.push(readString(exp.modPendingLen(i), (j) => exp.modPendingAt(i, j)));
    }
    for (const key of keys) commit(key, mods[key]);
  }
  exp.srcReset();
  push(entrySrc, exp.srcPush);
  const rc = exp.checkSrc();
  const diags: Diag[] = [];
  if (rc !== 0) {
    const n = exp.diagCount();
    for (let i = 0; i < n; i++) diags.push(diagAt(exp, i));
  }
  return { rc, diags };
};

const LIB_SRC = [
  "export type Box = { v: i32 }",
  "export function box(v: i32): Box { return { v: v } }",
  "",
].join("\n");

// `area` lives OUTSIDE Box's home module — an orphan extension. A type-bound call does
// not reach it (Box's own module, "./lib", does not export it), so D1230's "import it"
// suggestion is still the actionable answer; `extMark`/`other` only pull the module into
// the graph. A method Box's home module exported would instead RESOLVE with no import
// (the type-bound-UFCS feature), which the cases fixtures cover on the positive side.
const EXT_SRC = [
  'import { Box } from "./lib"',
  "export function area(self: Box): i32 { return self.v * self.v }",
  "export function extMark(): i32 { return 0 }",
  "",
].join("\n");

const MORE_SRC = [
  'import { Box } from "./lib"',
  "export function area(self: Box): i32 { return self.v + self.v }",
  "export function other(): i32 { return 1 }",
  "",
].join("\n");

Deno.test({
  name: "diag-code: an un-imported UFCS method carries `ufcs-not-imported` + payload",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    'import { box } from "./lib"\nimport { extMark } from "./ext"\nprint(extMark())\nprint(box(5).area())\n',
    { "/w/lib.vl": LIB_SRC, "/w/ext.vl": EXT_SRC },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  // THE CODE IS A BARE CATEGORY. It used to be `ufcs-not-imported;member=area;…`
  // and a consumer had to cut at the first `;` to compare it; the payload has its
  // own channel now, so `===` is the whole comparison.
  if (diags[0].code !== "ufcs-not-imported") {
    throw new Error(
      `expected the bare category, got: ${JSON.stringify(diags[0])}`,
    );
  }
  sameData(
    diags[0].data,
    { member: ["area"], modules: ["./ext"], recv: ["Box"] },
    "one candidate module",
  );
  // The wire bytes, exactly — a netstring per field, key then value.
  const wantRaw = "6:member,4:area,7:modules,5:./ext,4:recv,3:Box,";
  if (diags[0].raw !== wantRaw) {
    throw new Error(
      `expected payload bytes ${JSON.stringify(wantRaw)}, got ${
        JSON.stringify(diags[0].raw)
      }`,
    );
  }
  // The MODULE SPECIFIER is the file's own import text, not the resolved key.
  // `/w/ext.vl` would be a path the author never typed and an import they cannot
  // write; `./ext` is the string already in the file.
  if (diags[0].raw.includes("/w/ext.vl")) {
    throw new Error(
      `the payload must carry the SPECIFIER, not the resolved key: ${
        JSON.stringify(diags[0])
      }`,
    );
  }
});

Deno.test({
  name: "diag-code: TWO candidate modules ride ONE diagnostic, one field each",
  ignore,
}, () => {
  const exp = instantiate();
  // Two ORPHAN modules export an `area(self: Box)` — neither is Box's home ("./lib"),
  // which exports no `area`, so type-bound resolution does not fire and both are live
  // import candidates. A quick-fix offers one code action per listed module, so the
  // candidates are a FIELD of one diagnostic — two diagnostics would stack two squiggles
  // on the single `area` token.
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    [
      'import { box } from "./lib"',
      'import { extMark } from "./ext"',
      'import { other } from "./more"',
      "print(extMark())",
      "print(other())",
      "print(box(5).area())",
      "",
    ].join("\n"),
    {
      "/w/lib.vl": LIB_SRC,
      "/w/ext.vl": EXT_SRC,
      "/w/more.vl": MORE_SRC,
    },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(
      `expected exactly 1 diagnostic for 2 candidates, got: ${
        JSON.stringify(diags)
      }`,
    );
  }
  if (diags[0].code !== "ufcs-not-imported") {
    throw new Error(
      `expected the bare category, got: ${JSON.stringify(diags[0])}`,
    );
  }
  // ONE `modules` FIELD PER CANDIDATE, and that is how a list is spelled here —
  // there is no `,`-joined value to re-split, so a specifier holding a separator
  // cannot merge two modules into one or split one into two.
  sameData(
    diags[0].data,
    { member: ["area"], modules: ["./ext", "./more"], recv: ["Box"] },
    "two candidate modules",
  );
});

Deno.test({
  name: "diag-code: a member with no self-function anywhere keeps the plain sentence",
  ignore,
}, () => {
  const exp = instantiate();
  // THE CONTROL, and it runs in the SAME graph shape as the two above — the
  // registry is populated, and `nosuch` is simply not in it. A code here would
  // mean the enrichment fired on every unresolved member, which is the one way
  // this feature can be wrong without any fixture noticing.
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    'import { box } from "./lib"\nprint(box(5).nosuch())\n',
    { "/w/lib.vl": LIB_SRC },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "") {
    throw new Error(`expected an empty code, got: ${JSON.stringify(diags[0])}`);
  }
  sameData(diags[0].data, {}, "an uncoded diagnostic");
  if (!diags[0].message.includes("no field 'nosuch' on Box")) {
    throw new Error(
      `expected the plain member sentence, got: ${JSON.stringify(diags[0])}`,
    );
  }
});

// THE ROUND-TRIP, AND IT IS THE WHOLE REASON THE CHANNEL IS LENGTH-PREFIXED. The
// receiver renders as `{a: i32, tag: "a;b,c|d" | "éè"}` — every separator the old
// packed code used (`;` between fields, `,` between modules), the `=` and `"` and
// `|` besides, and two non-ASCII characters so a byte length and a JS `.length`
// disagree by two. A reader that split on any character, or that sliced a JS
// string by the wire length, gets a different answer than the compiler wrote.
Deno.test({
  name: "diag-code: a payload holding `;` `,` `|` `\"` and non-ASCII round-trips exactly",
  ignore,
}, () => {
  const exp = instantiate();
  const recv = '{a: i32, tag: "a;b,c|d" | "éè"}';
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    'import { mk } from "./n"\nprint(mk().toEqual())\n',
    {
      "/w/n.vl": [
        `export function mk(): ${recv} { return { a: 1, tag: "éè" } }`,
        `export function toEqual(self: ${recv}): i32 { return 1 }`,
        "",
      ].join("\n"),
    },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  sameData(
    diags[0].data,
    { member: ["toEqual"], modules: ["./n"], recv: [recv] },
    "a receiver full of separators",
  );
  // The length is a UTF-8 BYTE count: 31 JS characters, 33 bytes.
  if (!diags[0].raw.includes(`33:${recv},`)) {
    throw new Error(
      `expected a 33-byte netstring for the receiver, got ${
        JSON.stringify(diags[0].raw)
      }`,
    );
  }
});

// ── D1570: the `ufcs-not-method` PAYLOAD ────────────────────────────
// The NEAR MISS D1230 does not cover. `ufcs-not-imported` fires when the name is a
// `self`-function in a module this file does not import; this one fires when the name is
// already IN SCOPE and the UFCS rule turned it down anyway — a first parameter that is not
// named `self`, an arity outside the range, or a `self` of another type.
//
// `reason` IS THE FIELD A QUICK-FIX DISPATCHES ON, so the rename is offered for `self-name`
// and for nothing else; `declLine`/`declCol` are where that rename lands. Both are here so
// no consumer has to parse the sentence, which is free to improve.

Deno.test({
  name: "diag-code: a non-`self` first parameter carries `ufcs-not-method` + payload",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(
    exp,
    [
      "type Cursor = { pos: i32 }",
      "function skipTags(c: Cursor): i32 { return c.pos + 1 }",
      "const cur: Cursor = { pos: 3 }",
      "print(cur.skipTags())",
      "",
    ].join("\n"),
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "ufcs-not-method") {
    throw new Error(
      `expected the bare category, got: ${JSON.stringify(diags[0])}`,
    );
  }
  // `declLine` is 1-based and `declCol` 0-based — the front end's own convention, the one
  // `diagLine`/`diagCol` carry. It points at the PARAMETER, which is what a rename edits.
  sameData(
    diags[0].data,
    {
      member: ["skipTags"],
      recv: ["Cursor"],
      reason: ["self-name"],
      param: ["c"],
      declLine: ["2"],
      declCol: ["18"],
    },
    "the `self`-name gate",
  );
  if (
    !diags[0].message.includes("its first parameter is named `c`, not `self`")
  ) {
    throw new Error(
      `expected the rule in the sentence, got: ${JSON.stringify(diags[0])}`,
    );
  }
});

// D1654 — THE SAME SENTENCE UNDER A MERGE, which is where it went missing. The gate asks
// `fnDeclIx` for the declaration and a merge renames every one of them; the caller's alias
// maps back only a `self`-function, which the `self`-NAME gate is by definition not. So a
// file that imported ANYTHING got `no field 'skipTags' on Cursor` instead — the message
// D1570 exists to replace — and its whole quick-fix payload with it. Both faces are here:
// the declaration in the entry, and the declaration in the dependency, whose `declLine` /
// `declCol` name a position in the OTHER file.

Deno.test({
  name: "diag-code: the `self`-name payload survives a merge (declaration in the entry)",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    [
      'import { bump } from "./lib2"',
      "type Cursor = { pos: i32 }",
      "function skipTags(c: Cursor): i32 { return c.pos + bump(1) }",
      "const cur: Cursor = { pos: 3 }",
      "print(cur.skipTags())",
      "",
    ].join("\n"),
    { "/w/lib2.vl": "export function bump(a: i32): i32 { return a + 1 }\n" },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "ufcs-not-method") {
    throw new Error(
      `the merge lost the category: ${JSON.stringify(diags[0])}`,
    );
  }
  // `declLine` is 1-based and `declCol` 0-based, counted in the ENTRY: `function ` is 9
  // characters, `skipTags` 8 more, then `(`, so `c` is column 18 of line 3.
  sameData(
    diags[0].data,
    {
      member: ["skipTags"],
      recv: ["Cursor"],
      reason: ["self-name"],
      param: ["c"],
      declLine: ["3"],
      declCol: ["18"],
    },
    "the `self`-name gate under a merge",
  );
});

Deno.test({
  name: "diag-code: the `self`-name payload points into the DEPENDENCY that declares it",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    [
      'import { Cursor, skipTags } from "./lib2"',
      "const cur: Cursor = { pos: 3 }",
      "print(cur.skipTags())",
      "",
    ].join("\n"),
    {
      "/w/lib2.vl": [
        "export type Cursor = { pos: i32 }",
        "export function skipTags(c: Cursor): i32 { return c.pos + 1 }",
        "",
      ].join("\n"),
    },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags[0].code !== "ufcs-not-method") {
    throw new Error(
      `the merge lost the category: ${JSON.stringify(diags[0])}`,
    );
  }
  // Counted in lib2.vl: `export ` 7 characters, `function ` 9 more, `skipTags` 8, then `(`,
  // so `c` is column 25 of line 2 — a position in a file the entry never spells.
  sameData(
    diags[0].data,
    {
      member: ["skipTags"],
      recv: ["Cursor"],
      reason: ["self-name"],
      param: ["c"],
      declLine: ["2"],
      declCol: ["25"],
    },
    "the `self`-name gate across a module boundary",
  );
});

Deno.test({
  name: "diag-code: a `self` of another type reports `receiver`, not a missing field",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(
    exp,
    [
      "type Cursor = { pos: i32 }",
      "type Span = { lo: i32, hi: i32 }",
      "function widen(self: Span): i32 { return self.hi - self.lo }",
      "const cur: Cursor = { pos: 3 }",
      "print(cur.widen())",
      "",
    ].join("\n"),
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "ufcs-not-method") {
    throw new Error(
      `expected the bare category, got: ${JSON.stringify(diags[0])}`,
    );
  }
  // `param` is `self` here and the RENAME is not the fix — `reason` is what says so.
  sameData(
    diags[0].data,
    {
      member: ["widen"],
      recv: ["Cursor"],
      reason: ["receiver"],
      param: ["self"],
      declLine: ["3"],
      declCol: ["15"],
    },
    "the receiver gate",
  );
});

Deno.test({
  name:
    "diag-code: an unresolved member with no function of that name keeps the plain sentence",
  ignore,
}, () => {
  const exp = instantiate();
  // THE CONTROL for D1570, the twin of D1230's. `nowhere` is not a field and not a function,
  // so no code and no payload — an enrichment that fired here would have widened into every
  // missing member, which is the one way this can be wrong with every fixture still green.
  const { rc, diags } = check(
    exp,
    [
      "type Cursor = { pos: i32 }",
      "const cur: Cursor = { pos: 3 }",
      "print(cur.nowhere())",
      "",
    ].join("\n"),
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "") {
    throw new Error(`expected an empty code, got: ${JSON.stringify(diags[0])}`);
  }
  sameData(diags[0].data, {}, "an uncoded diagnostic");
  if (!diags[0].message.includes("no field 'nowhere' on Cursor")) {
    throw new Error(
      `expected the plain member sentence, got: ${JSON.stringify(diags[0])}`,
    );
  }
});

Deno.test({
  name: "diag-code: `ufcs-not-imported` still wins when the name is not in scope",
  ignore,
}, () => {
  const exp = instantiate();
  // PRECEDENCE, pinned. Both enrichments read the same member node, and D1230's answer is
  // the actionable one when the name can be imported — so it is asked first, and that has
  // to stay true as D1570's bank grows.
  const { rc, diags } = checkGraph(
    exp,
    "/w/entry.vl",
    'import { box } from "./lib"\nimport { extMark } from "./ext"\nprint(extMark())\nprint(box(5).area())\n',
    { "/w/lib.vl": LIB_SRC, "/w/ext.vl": EXT_SRC },
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "ufcs-not-imported") {
    throw new Error(`D1230 must keep winning, got: ${JSON.stringify(diags[0])}`);
  }
});

// ── D1588: the `range-never-runs` PAYLOAD ────────────────────────────────────
// The third code on this channel, and the second to carry an answer. A constant
// range whose direction contradicts its step never produces an iteration; the
// three folded numbers ride `data` so a quick-fix can write the `step -1` spelling
// without parsing the sentence. `step` is `1` for a DEFAULTED step — the message
// spells the range the way the author wrote it, the payload spells what the loop
// would actually do, and those are deliberately different.

Deno.test({
  name: "diag-code: a never-running constant range carries `range-never-runs` + from/to/step",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(exp, "let n = 0\nfor i in 3 to 0 { n = n + i }\nprint(n)\n");
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "range-never-runs") {
    throw new Error(`expected the D1588 category, got: ${JSON.stringify(diags[0])}`);
  }
  sameData(diags[0].data, { from: ["3"], to: ["0"], step: ["1"] }, "defaulted step");
  if (!diags[0].message.startsWith("this range never runs: `3 to 0` counts up (step 1)")) {
    throw new Error(`unexpected sentence: ${JSON.stringify(diags[0])}`);
  }
});

// A `step 0` never advances at all, which is the same rule's other half and so the
// same category. Its bounds need not be constant, and here they are not — so the
// payload carries `step` ALONE. A reader that assumed three keys would break on
// this one; the absence is the point.
Deno.test({
  name: "diag-code: `step 0` carries the same category with `step` alone",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(
    exp,
    "let lo = 0\nlet hi = 9\nfor i in lo to hi step 0 { print(i) }\n",
  );
  if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
  if (diags.length !== 1) {
    throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (diags[0].code !== "range-never-runs") {
    throw new Error(`expected the D1588 category, got: ${JSON.stringify(diags[0])}`);
  }
  sameData(diags[0].data, { step: ["0"] }, "non-constant bounds");
  if (diags[0].message !== "a range with `step 0` never advances") {
    throw new Error(`unexpected sentence: ${JSON.stringify(diags[0])}`);
  }
});

// THE RUNTIME CONTRACT IS UNTOUCHED, and this is where that is pinned on the
// diagnostic channel: a NON-CONSTANT wrong-order range raises nothing at all. It
// still runs zero times, which is what `for i in lo to hi` over a possibly-empty
// span has always meant.
Deno.test({
  name: "diag-code: a non-constant wrong-order range raises no diagnostic",
  ignore,
}, () => {
  const exp = instantiate();
  const { rc, diags } = check(
    exp,
    "let lo = 3\nlet hi = 0\nlet n = 0\nfor i in lo to hi { n = n + 1 }\nprint(n)\n",
  );
  if (rc !== 0) throw new Error(`expected rc 0, got ${rc}: ${JSON.stringify(diags)}`);
});

// ── the decoder itself, with no seed ─────────────────────────────────────────
// `decodeDiagData` is the reader every TS consumer uses, so its edge cases are
// pinned where the format is documented rather than in whichever consumer noticed
// first. NOT seed-gated: it is pure.

const enc = (t: string) => new TextEncoder().encode(t);

Deno.test("diag-data: an empty payload decodes to an empty record", () => {
  const got = decodeDiagData(new Uint8Array(0));
  if (Object.keys(got).length !== 0) {
    throw new Error(`expected {}, got ${JSON.stringify(got)}`);
  }
});

Deno.test("diag-data: a value may hold the framing characters", () => {
  // `3:,` is a field whose entire value is a comma; `1::` one that is a colon.
  const got = decodeDiagData(enc("1:a,3:x,y,1:b,1::,"));
  if (JSON.stringify(got) !== JSON.stringify({ a: ["x,y"], b: [":"] })) {
    throw new Error(`expected the literal values back, got ${JSON.stringify(got)}`);
  }
});

Deno.test("diag-data: a repeated key is a list, in wire order", () => {
  const got = decodeDiagData(enc("1:m,1:b,1:m,1:a,"));
  if (JSON.stringify(got) !== JSON.stringify({ m: ["b", "a"] })) {
    throw new Error(`expected wire order, got ${JSON.stringify(got)}`);
  }
});

// HALF AN ANSWER IS WORSE THAN NONE on a channel between two halves of one
// toolchain: a malformed payload means the seed and the reader disagree, and a
// quick-fix acting on the readable prefix would write an import from a module the
// compiler never named. Every one of these yields `{}`.
Deno.test("diag-data: a malformed payload decodes to nothing at all", () => {
  const bad = [
    "6:member",                 // no terminator
    "6:member,4:area",          // unterminated final field
    "6:member,4:area,4:recv,",  // odd field count — a key with no value
    ":x,",                      // empty length
    "x:1,",                     // non-digit length
    "9:short,",                 // length past the end
    "3:abcX",                   // wrong terminator
  ];
  for (const b of bad) {
    const got = decodeDiagData(enc(b));
    if (Object.keys(got).length !== 0) {
      throw new Error(`${JSON.stringify(b)} must decode to {}, got ${JSON.stringify(got)}`);
    }
  }
});

Deno.test({
  name: "diag-code: a read a call un-narrowed carries `narrowing-ended-by-call` (D2390)",
  ignore,
}, () => {
  // Two faces of one code: a type error in a later statement gains a note naming the call, and
  // a read inside a block the call's own statement holds (an `if` arm under a condition that
  // calls the writer) is refused outright. Both name the call; neither carries a payload.
  const exp = instantiate();
  const cases: { src: string; want: string }[] = [
    {
      src: [
        "function f(): f64 {",
        "  let v: boolean | f64 = 1.5",
        "  const k = () => { return v = true }",
        "  if v is f64 {",
        "    k()",
        "    return v * 2.0",
        "  }",
        "  return 0.0",
        "}",
        "print(f())",
        "",
      ].join("\n"),
      want: "the call to 'k' on line 5 may reassign it",
    },
    {
      src: [
        "function f(): f64 {",
        "  let v: boolean | f64 = 1.5",
        "  const k = (): boolean => {",
        "    v = true",
        "    return true",
        "  }",
        "  if v is f64 {",
        "    if k() { return v * 2.0 }",
        "  }",
        "  return 0.0",
        "}",
        "print(f())",
        "",
      ].join("\n"),
      want: "in the statement that holds this one, may reassign it",
    },
  ];
  for (const c of cases) {
    const { rc, diags } = check(exp, c.src);
    if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
    if (diags.length !== 1) {
      throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
    }
    if (diags[0].code !== "narrowing-ended-by-call") {
      throw new Error(
        `expected code "narrowing-ended-by-call", got: ${JSON.stringify(diags[0])}`,
      );
    }
    if (!diags[0].message.includes(c.want)) {
      throw new Error(
        `want a message holding ${JSON.stringify(c.want)}, got: ${diags[0].message}`,
      );
    }
    if (diags[0].raw !== "") {
      throw new Error(`expected no payload, got: ${JSON.stringify(diags[0].raw)}`);
    }
  }
});

Deno.test({
  name: "diag-code: a `self`-function a member shadows carries `self-fn-shadowed` (D2475)",
  ignore,
}, () => {
  // One code for both earlier rungs; `rung` says which one owns the name, so a quick-fix
  // offering a rename reads the member and the receiver from the payload, not the sentence.
  const exp = instantiate();
  const cases: { src: string; want: VLDiagnosticData }[] = [
    {
      src: "function get(self: {[i32]: i32}, k: i32): i32 { return k }\n",
      want: { member: ["get"], recv: ["{[i32]: i32}"], rung: ["method"] },
    },
    {
      src: "type P = {x: i32}\nfunction x(self: P): i32 { return self.x }\n",
      want: { member: ["x"], recv: ["P"], rung: ["field"] },
    },
  ];
  for (const c of cases) {
    const { rc, diags } = check(exp, c.src);
    if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
    if (diags.length !== 1) {
      throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
    }
    if (diags[0].code !== "self-fn-shadowed") {
      throw new Error(`expected code "self-fn-shadowed", got: ${JSON.stringify(diags[0])}`);
    }
    if (!diags[0].message.includes("would never call this function — rename it")) {
      throw new Error(`unexpected message: ${diags[0].message}`);
    }
    sameData(diags[0].data, c.want, c.src);
  }
});

Deno.test({
  name: "diag-code: a store contradicting an empty container's inferred type carries `empty-container-contradicted`",
  ignore,
}, () => {
  // The sentence names the first use and the written type that holds both; the payload is
  // the one edit that writes it, so the quick-fix never parses the sentence.
  const exp = instantiate();
  const cases: { src: string; says: string; want: VLDiagnosticData }[] = [
    {
      src: 'const m = Map()\nm["k"] = 1\nm["j"] = "x"\n',
      says: "the map's value type was inferred as i32 from its first use, at 2:1; to hold both, write `Map<string, i32 | string>()`",
      want: {
        line: ["1"],
        col: ["10"],
        endLine: ["1"],
        endCol: ["15"],
        text: ["Map<string, i32 | string>()"],
      },
    },
    {
      src: 'const xs = []\nxs.push(1)\nxs.push(null)\n',
      says: "the list's element type was inferred as i32 from its first use, at 2:1; to hold both, annotate it: `const xs: (i32 | null)[] = []`",
      want: {
        line: ["1"],
        col: ["8"],
        endLine: ["1"],
        endCol: ["8"],
        text: [": (i32 | null)[]"],
      },
    },
    {
      // A key is never a union, so the sentence names the use and offers no edit.
      src: 'const m = Map()\nm.set("k", 1)\nm.set(2, 3)\n',
      says: "the map's key type was inferred as string from its first use, at 2:1",
      want: {},
    },
  ];
  for (const c of cases) {
    const { rc, diags } = check(exp, c.src);
    if (rc !== 2) throw new Error(`expected rc 2 (type stage), got ${rc}`);
    if (diags.length !== 1) {
      throw new Error(`expected 1 diagnostic, got: ${JSON.stringify(diags)}`);
    }
    if (diags[0].code !== "empty-container-contradicted") {
      throw new Error(`want code "empty-container-contradicted", got: ${JSON.stringify(diags[0])}`);
    }
    if (!diags[0].message.endsWith(c.says)) {
      throw new Error(`want a message ending ${JSON.stringify(c.says)}, got: ${diags[0].message}`);
    }
    sameData(diags[0].data, c.want, c.src);
  }
  // A written type keeps the plain sentence and no code.
  const { diags } = check(exp, 'const m: {[string]: i32} = Map()\nm["k"] = 1\nm["j"] = "x"\n');
  if (diags.length !== 1 || diags[0].code !== "" || diags[0].message !== "cannot assign string to i32") {
    throw new Error(`want the plain sentence, got: ${JSON.stringify(diags)}`);
  }
});

Deno.test({
  name: "redundant-type: an empty container's annotation is hinted only where its stores infer it",
  ignore,
}, () => {
  // The two corpus witnesses, read through the redundant-annotation stream itself: a corpus
  // `@hint` pins what fires, and only this pins what must not.
  const exp = instantiate();
  const hints = (path: string): string[] => {
    const src = Deno.readTextFileSync(new URL(path, import.meta.url));
    const { rc, diags } = check(exp, src);
    if (rc !== 0) throw new Error(`${path}: want rc 0, got ${rc}: ${JSON.stringify(diags)}`);
    const out: string[] = [];
    for (let i = 0; i < exp.redunCount(); i++) {
      out.push(readString(exp.redunMsgLen(i), (j) => exp.redunMsgByte(i, j)));
    }
    return out;
  };
  const yes = hints("./cases/inference/empty-container-redundant-annotation-hinted.vl");
  const want = ["m", "l", "s", "c"];
  const named = yes.map((h) => /^redundant type annotation: `(\w+)`/.exec(h)?.[1] ?? h);
  if (JSON.stringify(named) !== JSON.stringify(want)) {
    throw new Error(`want hints for ${JSON.stringify(want)}, got ${JSON.stringify(yes)}`);
  }
  const no = hints("./cases/inference/empty-container-owed-annotation-not-hinted.vl");
  if (no.length !== 0) throw new Error(`want no hint, got ${JSON.stringify(no)}`);
});
