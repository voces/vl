// UFCS method completion + the missing-import quick-fix (LSP; spec E11.4,
// "UFCS is never implicit: the compiler resolves `x.f(…)` only against
// names IN SCOPE; the LSP surfaces the import").
//
// `expect(1 + 2).toEqual(3)` is `toEqual(expect(1 + 2), 3)` over a free
// `function toEqual<T>(self: Expectation<T>, …)` in `std:test`, so the file must
// import `toEqual`. Without it the compiler says `no field 'toEqual' on
// Expectation<i32>` — correct, and no help at all. The rule stays; the editor
// closes the papercut, in two places:
//
//   1. completion after `.` offers the method and writes the import on accept;
//   2. a quick-fix on that diagnostic adds the name to the import.
//
// COMPLETION rests on a checker query — `wasmChecker.ufcsCandidatesAt` — because
// the receiver's fit against a GENERIC `self` (`Expectation<i32>` into
// `self: Expectation<T>`) is a question only the checker can answer; the host
// holds rendered strings. THE QUICK-FIX ASKS NOTHING: the checker already decided
// at the raise, and the answer rides the diagnostic's `data.modules` — one field
// per candidate, spelled as a specifier this file can write.
//
//   node --test tests/node/lsp_ufcs_import.ts

import { test } from "node:test";
import { file, seedChecker, byCore } from "./support/lsp.ts";
import { SEED_SKIP } from "./support/vl.ts";
import {
  importInsertionEdit,
  importSpecifierForKey,
  UFCS_PROBE_PROP,
  ufcsCompletions,
  ufcsProbeSource,
} from "../../lsp/src/typeFeatures.ts";
import {
  ufcsImportFixes,
  ufcsImportModules,
  ufcsMissingImportAt,
} from "../../lsp/src/codeActions.ts";
import type { WasmUfcsCandidate } from "../../lsp/src/wasmChecker.ts";
import { makeWorkspaceReader } from "../../lsp/src/moduleGraph.ts";
import { STD_SOURCES } from "../../std/embedded.ts";

// The compiler's resolver, which an import edit's specifier is checked against.
const resolve = (spec: string, from: string): string => seedChecker().resolveSpecifier(spec, from);

const assert = (cond: boolean, msg: string): void => {
  if (!cond) throw new Error(msg);
};

// ---- pure: the probe source --------------------------------------------------

test("ufcs probe: inserts the probe property at the cursor", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1 + 2).\n';
  const p = ufcsProbeSource(src, file(src).imports, [], { line: 2, character: 14 });
  assert(p.lineOffset === 0, `no probe modules, no offset; got ${p.lineOffset}`);
  const want = `import { expect } from "std:test"\n\nexpect(1 + 2).${UFCS_PROBE_PROP}\n`;
  assert(p.source === want, `probe prop at the cursor; got ${JSON.stringify(p.source)}`);
});

test("ufcs probe: one aliased import per un-imported module, cursor shifts by that many lines", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1).\n';
  const p = ufcsProbeSource(src, file(src).imports, [
    { key: "std:str", anyExport: "trim" },
    { key: "std:fmt", anyExport: "toString" },
  ], { line: 2, character: 10 });
  assert(p.lineOffset === 2, `two fresh modules; got ${p.lineOffset}`);
  assert(
    p.source.startsWith(
      `import { trim as ${UFCS_PROBE_PROP}0 } from "std:str"\n` +
        `import { toString as ${UFCS_PROBE_PROP}1 } from "std:fmt"\n`,
    ),
    `aliased specifiers; got ${JSON.stringify(p.source.slice(0, 120))}`,
  );
});

test("ufcs probe: a module the file already imports is not probed again", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1).\n';
  const p = ufcsProbeSource(src, file(src).imports, [{ key: "std:test", anyExport: "it" }], { line: 2, character: 10 });
  assert(p.lineOffset === 0, `already imported; got ${p.lineOffset}`);
  assert(p.source === src.replace("(1).", `(1).${UFCS_PROBE_PROP}`), "only the probe property is added");
});

// ---- pure: candidates -> completion items ------------------------------------

const cand = (name: string, moduleKey: string, detail = "() => void"): WasmUfcsCandidate => ({
  name,
  detail,
  moduleKey,
});

test("ufcs completions: an un-imported method carries its module and an import edit", { skip: SEED_SKIP }, () => {
  const src = 'import { expect, it } from "std:test"\n\nit("x", () => {})\n';
  const items = ufcsCompletions(file(src), "/proj/main.vl", [cand("toEqual", "std:test")], () => false, resolve);
  assert(items.length === 1, `one item; got ${items.length}`);
  assert(items[0].kind === "function", `a method is a function; got ${items[0].kind}`);
  assert(items[0].description === "std:test", `module in the detail; got ${items[0].description}`);
  const edits = items[0].extraEdits;
  if (edits === undefined) throw new Error("expected an import edit");
  assert(
    edits[0].newText === 'import { expect, it, toEqual } from "std:test"',
    `merged import; got ${JSON.stringify(edits[0].newText)}`,
  );
});

test("ufcs completions: a name already imported gets NO edit", { skip: SEED_SKIP }, () => {
  const src = 'import { expect, it, toEqual } from "std:test"\n\nit("x", () => {})\n';
  const items = ufcsCompletions(file(src), "/proj/main.vl", [cand("toEqual", "std:test")], () => false, resolve);
  assert(items.length === 1, `still offered; got ${items.length}`);
  assert(
    items[0].extraEdits === undefined,
    `no edit when in scope; got ${JSON.stringify(items[0].extraEdits)}`,
  );
});

test("ufcs completions: a method declared in THIS file gets no edit and no module label", { skip: SEED_SKIP }, () => {
  const src = "type Box = { n: i32 }\n\nfunction twice(self: Box): i32 { return self.n * 2 }\n";
  // The entry's own decls come back with the entry key, or "" in a single-file check.
  for (const key of ["/proj/main.vl", ""]) {
    const items = ufcsCompletions(file(src), "/proj/main.vl", [cand("twice", key)], () => false, resolve);
    assert(items.length === 1, `offered; got ${items.length}`);
    assert(items[0].extraEdits === undefined, `local needs no import (key ${JSON.stringify(key)})`);
    assert(items[0].description === undefined, `local needs no module label (key ${JSON.stringify(key)})`);
  }
});

test("ufcs completions: a FIELD of the same name wins — the free function is dropped", { skip: SEED_SKIP }, () => {
  const src = 'import { area } from "./shapes"\n';
  const items = ufcsCompletions(file(src), "/proj/main.vl", [cand("area", "./other")], (n) => n === "area", resolve);
  assert(items.length === 0, `field precedence; got ${JSON.stringify(items)}`);
});

test("ufcs completions: two modules exporting one name are two items", { skip: SEED_SKIP }, () => {
  const src = "const c = 1\n";
  const items = ufcsCompletions(
    file(src),
    "/proj/main.vl",
    [cand("area", "/proj/a.vl"), cand("area", "/proj/b.vl")],
    () => false,
    resolve,
  );
  assert(items.length === 2, `one per module; got ${items.length}`);
  assert(
    items[0].description === "./a" && items[1].description === "./b",
    `both modules named, as SPECIFIERS; got ${JSON.stringify(items.map((i) => i.description))}`,
  );
});

// ---- pure: a module KEY is not a SPECIFIER -----------------------------------

test("specifier: a std key is its own specifier", { skip: SEED_SKIP }, () => {
  assert(
    importSpecifierForKey([], "/proj/main.vl", "std:test", resolve) === "std:test",
    "std keys are verbatim",
  );
});

test("specifier: the file's own spelling wins over a derived one", { skip: SEED_SKIP }, () => {
  const src = 'import { Circle } from "./shapes"\n';
  assert(
    importSpecifierForKey(file(src).imports, "/proj/main.vl", "/proj/shapes.vl", resolve) === "./shapes",
    "reuse the statement the edit will merge into",
  );
  const nested = 'import { Circle } from "../../lib/shapes"\n';
  assert(
    importSpecifierForKey(file(nested).imports, "/proj/app/main.vl", "/proj/lib/shapes.vl", resolve) === "../lib/shapes",
    "an author's `../` spelling is kept",
  );
});

test("specifier: derived relative to the entry when the file has no such import", { skip: SEED_SKIP }, () => {
  assert(
    importSpecifierForKey([], "/proj/main.vl", "/proj/shapes.vl", resolve) === "./shapes",
    "sibling module",
  );
  assert(
    importSpecifierForKey([], "/proj/app/main.vl", "/proj/lib/shapes.vl", resolve) === "../lib/shapes",
    "one directory up",
  );
});

test("specifier: unspellable keys yield \"\" and are never offered", { skip: SEED_SKIP }, () => {
  assert(importSpecifierForKey([], "/proj/main.vl", "", resolve) === "", "no module");
  assert(
    importSpecifierForKey([], "/proj/main.vl", "/proj/main.vl", resolve) === "",
    "the entry itself needs no import",
  );
  assert(
    importSpecifierForKey([], "/proj/main.vl", "/elsewhere/x.vl", resolve) === "",
    "no shared root is left unspelt rather than guessed",
  );
  const src = "const c = 1\n";
  const items = ufcsCompletions(file(src), "/proj/main.vl", [cand("f", "/elsewhere/x.vl")], () => false, resolve);
  assert(items.length === 0, `an unspellable module is dropped; got ${JSON.stringify(items)}`);
});

// ---- pure: the quick-fix -----------------------------------------------------

const noFieldDiag = (source: string, name: string, line: number) => {
  const col = source.split("\n")[line].indexOf(name);
  return {
    source: "vl",
    message: `no field '${name}' on Expectation<i32>`,
    range: {
      start: { line, character: col },
      end: { line, character: col + name.length },
    },
  };
};

test("quick-fix: the member name is read from the diagnostic's RANGE, not its sentence", { skip: SEED_SKIP }, () => {
  const src = 'import { expect, it } from "std:test"\n\nexpect(1 + 2).toEqual(3)\n';
  assert(
    ufcsMissingImportAt(src, {
      ...noFieldDiag(src, "toEqual", 2),
      code: "ufcs-not-imported",
    }) === "toEqual",
    "the range names the member",
  );
});

test("quick-fix: keys on the stable code when the diagnostic carries one", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1).toEqual(3)\n';
  const d = { ...noFieldDiag(src, "toEqual", 2), code: "ufcs-not-imported", message: "anything at all" };
  assert(ufcsMissingImportAt(src, d) === "toEqual", "the code alone identifies it");
});

test("quick-fix: an unrelated diagnostic is not one of ours", { skip: SEED_SKIP }, () => {
  const src = "let x = 1\n";
  const d = {
    source: "vl",
    code: "prefer-const",
    message: "prefer `const`",
    range: { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } },
  };
  assert(ufcsMissingImportAt(src, d) === undefined, "prefer-const is not a missing import");
  assert(ufcsImportModules(d).length === 0, "and it offers no modules");
});

// ---- the candidate modules come from `data`, never from a parsed code --------

test("quick-fix: the candidate modules are the diagnostic's own `data.modules`", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1).toEqual(3)\n';
  const d = {
    ...noFieldDiag(src, "toEqual", 2),
    code: "ufcs-not-imported",
    data: { member: ["toEqual"], modules: ["std:test"], recv: ["Expectation<i32>"] },
  };
  assert(
    JSON.stringify(ufcsImportModules(d)) === JSON.stringify(["std:test"]),
    `one module from data; got ${JSON.stringify(ufcsImportModules(d))}`,
  );
});

test("quick-fix: TWO candidate modules come back in wire order", { skip: SEED_SKIP }, () => {
  const src = 'import { A } from "./a"\nimport { B } from "./b"\n\nx.area()\n';
  const d = {
    ...noFieldDiag(src, "area", 3),
    code: "ufcs-not-imported",
    data: { member: ["area"], modules: ["./a", "./b"], recv: ["X"] },
  };
  assert(
    JSON.stringify(ufcsImportModules(d)) === JSON.stringify(["./a", "./b"]),
    `both modules; got ${JSON.stringify(ufcsImportModules(d))}`,
  );
});

// `Diagnostic.data` is LSP 3.16 and a client is NOT obliged to round-trip it. The
// server's own cache always has it, so the reader falls back to the identically
// coded, identically anchored cached twin rather than silently offering nothing.
test("quick-fix: a client that dropped `data` is covered by the server's cache", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1).toEqual(3)\n';
  const stripped = { ...noFieldDiag(src, "toEqual", 2), code: "ufcs-not-imported" };
  const cached = {
    ...stripped,
    data: { member: ["toEqual"], modules: ["std:test"], recv: ["Expectation<i32>"] },
  };
  assert(ufcsImportModules(stripped).length === 0, "alone it knows nothing");
  assert(
    JSON.stringify(ufcsImportModules(stripped, [cached])) === JSON.stringify(["std:test"]),
    "the cached twin supplies the answer",
  );
  // A twin at a DIFFERENT anchor is a different diagnostic and must not be borrowed.
  const elsewhere = {
    ...cached,
    range: { start: { line: 9, character: 0 }, end: { line: 9, character: 1 } },
  };
  assert(
    ufcsImportModules(stripped, [elsewhere]).length === 0,
    "another diagnostic's payload is not this one's",
  );
});

// A payload that is not the shape we wrote — a client that mangled it, a seed
// that changed the format — yields NOTHING, not a partial read. A wrong import is
// worse than the sentence the reader already has.
test("quick-fix: a malformed `data` offers no modules", { skip: SEED_SKIP }, () => {
  const src = 'import { expect } from "std:test"\n\nexpect(1).toEqual(3)\n';
  const base = { ...noFieldDiag(src, "toEqual", 2), code: "ufcs-not-imported" };
  const bad: unknown[] = [null, "std:test", { modules: "std:test" }, { modules: [1, 2] }, {}];
  for (const data of bad) {
    assert(
      ufcsImportModules({ ...base, data }).length === 0,
      `malformed data must offer nothing: ${JSON.stringify(data)}`,
    );
  }
});

test("quick-fix: a packed code is not the missing-import diagnostic", { skip: SEED_SKIP }, () => {
  // The fix keys on equality, so a packed code does not identify it.
  const src = 'import { expect } from "std:test"\n\nexpect(1).toEqual(3)\n';
  const packed = {
    ...noFieldDiag(src, "toEqual", 2),
    code: "ufcs-not-imported;member=toEqual;modules=std:test;recv=Expectation<i32>",
  };
  assert(
    ufcsMissingImportAt(src, packed) === undefined,
    "the code is a bare category — a packed one is not this diagnostic",
  );
});

test("quick-fix: one action per candidate module, titled with the module", { skip: SEED_SKIP }, () => {
  const src = 'import { expect, it } from "std:test"\n\nexpect(1).toEqual(3)\n';
  const fixes = ufcsImportFixes(
    file(src),
    "toEqual",
    ["std:test"],
  );
  assert(fixes.length === 1, `one candidate; got ${fixes.length}`);
  assert(
    fixes[0].title === 'Import `toEqual` from "std:test"',
    `title; got ${JSON.stringify(fixes[0].title)}`,
  );
  assert(fixes[0].isPreferred === true, "the only candidate is preferred");
  assert(
    fixes[0].edits[0].newText === 'import { expect, it, toEqual } from "std:test"',
    `edit; got ${JSON.stringify(fixes[0].edits[0].newText)}`,
  );
});

test("quick-fix: two candidate modules yield two actions and no preferred one", { skip: SEED_SKIP }, () => {
  const src = 'import { A } from "./a"\nimport { B } from "./b"\n\nx.area()\n';
  const fixes = ufcsImportFixes(
    file(src),
    "area",
    ["./a", "./b"],
  );
  assert(fixes.length === 2, `two candidates; got ${fixes.length}`);
  assert(fixes.every((f) => f.isPreferred === undefined), "no default when the author must pick");
});

// ---- seed-backed: the real checker query -------------------------------------

const checkerAndReader = (extra?: (key: string) => string | undefined) => {
  const checker = seedChecker();
  const base = makeWorkspaceReader({ get: () => undefined }, () => undefined, () => undefined);
  const read = (key: string) => extra?.(key) ?? base(key);
  return { checker, read };
};

// The probe modules the server assembles, off each std module's own surface.
const stdProbeModules = (checker: ReturnType<typeof seedChecker>) => {
  const out: { key: string; anyExport: string }[] = [];
  for (const key of Object.keys(STD_SOURCES)) {
    const exports = checker.moduleSurface(STD_SOURCES[key], key).exports;
    if (exports.length > 0) out.push({ key, anyExport: exports[0].name });
  }
  return out;
};

test("seed: completion after `expect(1).` offers toEqual from std:test with the import edit", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  // What the editor holds when the author has just typed the `.`.
  const src = 'import { expect, it } from "std:test"\n\nit("x", () => {\n  expect(1).\n})\n';
  const cursor = { line: 3, character: 12 };
  const probe = ufcsProbeSource(src, file(src).imports, stdProbeModules(checker), cursor);
  const candidates = await checker.ufcsCandidatesAt(
    probe.source,
    "/proj/main.vl",
    read,
    cursor.line + probe.lineOffset,
    cursor.character,
  );
  const items = ufcsCompletions(file(src), "/proj/main.vl", candidates, () => false, resolve);
  const toEqual = items.find((i) => i.name === "toEqual");
  if (toEqual === undefined) {
    throw new Error(`toEqual must be offered; got ${JSON.stringify(items.map((i) => i.name))}`);
  }
  assert(toEqual.description === "std:test", `module; got ${toEqual.description}`);
  const edits = toEqual.extraEdits;
  if (edits === undefined) throw new Error("expected an import edit");
  assert(
    edits[0].newText === 'import { expect, it, toEqual } from "std:test"',
    `edit; got ${JSON.stringify(edits[0].newText)}`,
  );
  // The receiver is a CALL, which the field scan's bare-identifier receiver
  // lookup cannot resolve — this list existing at all is the new capability.
  assert(
    items.some((i) => i.name === "toBeTrue"),
    `the whole matcher family is offered; got ${JSON.stringify(items.map((i) => i.name))}`,
  );
});

test("seed: applying the completion's import edit makes the file check CLEAN", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  // A `u8[]`'s home module is `std:array`, which has no `encodeBase64`, so the call still needs
  // its import from `std:base64`.
  const src = 'import { join } from "std:str"\n\nconst b: u8[] = [104]\nprint(b.encodeBase64())\n';
  const before = await checker.check(src, "/proj/main.vl", read);
  assert(
    before.some((d) => typeof d.code === "string" && d.code.startsWith("ufcs-not-imported")),
    `the ufcs-not-imported diagnostic must be present; got ${JSON.stringify(before.map((d) => d.message))}`,
  );
  const edit = importInsertionEdit(file(src), "std:base64", "encodeBase64");
  if (edit === undefined) throw new Error("expected an import edit");
  const lines = src.split("\n");
  lines[edit.range.start.line] = lines[edit.range.start.line].slice(0, edit.range.start.character) +
    edit.newText + lines[edit.range.end.line].slice(edit.range.end.character);
  const after = lines.join("\n");
  const diags = await checker.check(after, "/proj/main.vl", read);
  assert(
    diags.length === 0,
    `must check clean after the edit; got ${JSON.stringify(diags.map((d) => d.message))}`,
  );
});

test("seed: a WORKSPACE module's exported self-function is offered, its private one is not", { skip: SEED_SKIP }, async () => {
  const shapes = "export type Circle = { r: f64 }\n\n" +
    "export function area(self: Circle): f64 { return self.r * self.r * 3.14 }\n\n" +
    "function secret(self: Circle): f64 { return 1.0 }\n";
  const { checker, read } = checkerAndReader((key) => key.endsWith("shapes.vl") ? shapes : undefined);
  const src = 'import { Circle } from "./shapes"\n\nconst c: Circle = { r: 2.0 }\nc.\n';
  const cursor = { line: 3, character: 2 };
  const probe = ufcsProbeSource(src, file(src).imports, stdProbeModules(checker), cursor);
  const candidates = await checker.ufcsCandidatesAt(
    probe.source,
    "/proj/main.vl",
    read,
    cursor.line + probe.lineOffset,
    cursor.character,
  );
  const names = candidates.map((c) => c.name);
  assert(names.includes("area"), `an exported self-fn is offered; got ${JSON.stringify(names)}`);
  assert(!names.includes("secret"), `a PRIVATE dep self-fn must not be offered; got ${JSON.stringify(names)}`);
  const area = candidates.find((c) => c.name === "area")!;
  assert(area.moduleKey === "/proj/shapes.vl", `declaring module; got ${area.moduleKey}`);
  const items = ufcsCompletions(file(src), "/proj/main.vl", candidates, () => false, resolve);
  const areaItem = items.find((i) => i.name === "area");
  assert(
    areaItem?.description === "./shapes",
    `the SPECIFIER, not the key, is shown; got ${JSON.stringify(areaItem?.description)}`,
  );
  const edit = areaItem?.extraEdits?.[0];
  if (edit === undefined) throw new Error("expected an import edit for the workspace module");
  // fmt sorts specifiers by CODE POINT, so `Circle` (67) precedes `area` (97) —
  // the same order the fallback hand-sort gives, which is why this holds with or
  // without a formatter.
  assert(
    edit.newText === 'import { Circle, area } from "./shapes"',
    `merged workspace import; got ${JSON.stringify(edit.newText)}`,
  );
});

test("seed: a plain struct gets only what takes any value", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  // `Box` is local, and only `std:compare`'s `deepEqual` takes every type. Today's core offers no such function.
  const src = "type Box = { n: i32 }\n\nconst b: Box = { n: 1 }\nb.\n";
  const cursor = { line: 3, character: 2 };
  const probe = ufcsProbeSource(src, file(src).imports, stdProbeModules(checker), cursor);
  const candidates = await checker.ufcsCandidatesAt(
    probe.source,
    "/proj/main.vl",
    read,
    cursor.line + probe.lineOffset,
    cursor.character,
  );
  assert(
    candidates.every((c) => c.name === "deepEqual"),
    `no other candidates for a plain struct; got ${JSON.stringify(candidates.map((c) => c.name))}`,
  );
});

// THE WHOLE PATH, seed to edit, with NO checker query in it. `checker.check`
// returns the diagnostic; its `code` is the bare category and its `data` carries
// the modules; `ufcsImportFixes` writes the import. That is the server's
// `onCodeAction` arm, which is why it no longer awaits anything.
test("seed: the quick-fix appears on the ufcs-not-imported diagnostic and applying it fixes the file", { skip: SEED_SKIP }, async () => {
  // `area` is an ORPHAN self-function — `Box`'s home ("./shapes") does not export it, so
  // type-bound resolution does not fire and the import is still needed.
  // An object receiver gives the diagnostic a member-exact range, which the range-based
  // quick-fix reads.
  const shapes = "export type Box = { v: i32 }\nexport function box(v: i32): Box { return { v: v } }\n";
  const ext = 'import { Box } from "./shapes"\nexport function area(self: Box): i32 { return self.v * self.v }\nexport function extMark(): i32 { return 0 }\n';
  const { checker, read } = checkerAndReader((key) =>
    key.endsWith("shapes.vl") ? shapes : key.endsWith("ext.vl") ? ext : undefined
  );
  const src = 'import { box } from "./shapes"\nimport { extMark } from "./ext"\n\nprint(extMark())\nprint(box(5).area())\n';
  const diags = await checker.check(src, "/proj/main.vl", read);
  const d1230 = diags.find((d) => d.code === "ufcs-not-imported");
  if (d1230 === undefined) {
    throw new Error(`expected the ufcs-not-imported diagnostic; got ${JSON.stringify(diags.map((x) => x.message))}`);
  }
  assert(
    JSON.stringify(d1230.data) ===
      JSON.stringify({ member: ["area"], modules: ["./ext"], ...byCore({ recv: ["Box"] }, {}) }),
    `the payload decodes to all its fields; got ${JSON.stringify(d1230.data)}`,
  );
  const name = ufcsMissingImportAt(src, d1230);
  assert(name === "area", `the fix knows the member; got ${name}`);
  const fixes = ufcsImportFixes(
    file(src),
    name!,
    ufcsImportModules(d1230),
  );
  assert(fixes.length === 1, `one action; got ${JSON.stringify(fixes.map((f) => f.title))}`);
  assert(
    fixes[0].title === 'Import `area` from "./ext"',
    `title; got ${JSON.stringify(fixes[0].title)}`,
  );
  const edit = fixes[0].edits[0];
  const lines = src.split("\n");
  lines[edit.range.start.line] = lines[edit.range.start.line].slice(0, edit.range.start.character) +
    edit.newText + lines[edit.range.end.line].slice(edit.range.end.character);
  const after = await checker.check(lines.join("\n"), "/proj/main.vl", read);
  assert(
    after.length === 0,
    `applying the fix must clear the file; got ${JSON.stringify(after.map((d) => d.message))}`,
  );
});

// TWO MODULES, END TO END, and this is the case the old route could get wrong: it
// mapped checker module KEYS back to specifiers in the host. The payload carries
// the specifiers the compiler already chose, so both actions are offered and
// neither is preferred — the author picks.
test("seed: two candidate modules yield two actions, both from the payload", { skip: SEED_SKIP }, async () => {
  // `Box`'s home ("./a") exports NO `area`, so type-bound resolution does not fire;
  // two ORPHAN modules ("./b", "./c") each export one, so both are live candidates.
  const mods: Record<string, string> = {
    "/proj/a.vl":
      "export type Box = { v: i32 }\nexport function box(v: i32): Box { return { v: v } }\n",
    "/proj/b.vl":
      'import { Box } from "./a"\nexport function area(self: Box): i32 { return self.v + self.v }\nexport function other(): i32 { return 1 }\n',
    "/proj/c.vl":
      'import { Box } from "./a"\nexport function area(self: Box): i32 { return self.v * self.v }\nexport function third(): i32 { return 2 }\n',
  };
  const { checker, read } = checkerAndReader((key) => mods[key]);
  const src = 'import { box } from "./a"\nimport { other } from "./b"\nimport { third } from "./c"\n\nprint(box(5).area())\nprint(other())\nprint(third())\n';
  const diags = await checker.check(src, "/proj/main.vl", read);
  const d1230 = diags.find((d) => d.code === "ufcs-not-imported");
  if (d1230 === undefined) {
    throw new Error(`expected the ufcs-not-imported diagnostic; got ${JSON.stringify(diags.map((x) => x.message))}`);
  }
  const specs = ufcsImportModules(d1230);
  assert(
    JSON.stringify(specs) === JSON.stringify(["./b", "./c"]),
    `both specifiers, in the graph's order; got ${JSON.stringify(specs)}`,
  );
  const fixes = ufcsImportFixes(
    file(src),
    ufcsMissingImportAt(src, d1230)!,
    specs,
  );
  assert(fixes.length === 2, `two actions; got ${JSON.stringify(fixes.map((f) => f.title))}`);
  assert(
    fixes.every((f) => f.isPreferred === undefined),
    "no default when the author must pick",
  );
  // Applying EITHER one clears the file, which is what makes them both real.
  for (const fix of fixes) {
    const edit = fix.edits[0];
    const lines = src.split("\n");
    lines[edit.range.start.line] = lines[edit.range.start.line].slice(0, edit.range.start.character) +
      edit.newText + lines[edit.range.end.line].slice(edit.range.end.character);
    const after = await checker.check(lines.join("\n"), "/proj/main.vl", read);
    assert(
      after.length === 0,
      `${fix.title} must clear the file; got ${JSON.stringify(after.map((d) => d.message))}`,
    );
  }
});

test("seed: a string receiver reaches std:str, which the file never imported", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  const src = 'const s = "hi"\ns.\n';
  const cursor = { line: 1, character: 2 };
  const probe = ufcsProbeSource(src, file(src).imports, stdProbeModules(checker), cursor);
  const candidates = await checker.ufcsCandidatesAt(
    probe.source,
    "/proj/main.vl",
    read,
    cursor.line + probe.lineOffset,
    cursor.character,
  );
  const trim = candidates.find((c) => c.name === "trim");
  if (trim === undefined) {
    throw new Error(`std:str's trim must be reachable; got ${JSON.stringify(candidates.map((c) => c.name))}`);
  }
  assert(trim.moduleKey === "std:str", `module; got ${trim.moduleKey}`);
  const items = ufcsCompletions(file(src), "/proj/main.vl", candidates, () => false, resolve);
  const edit = items.find((i) => i.name === "trim")?.extraEdits?.[0];
  if (edit === undefined) throw new Error("expected a fresh import statement");
  assert(
    edit.newText.startsWith('import { trim } from "std:str"'),
    `a new import line; got ${JSON.stringify(edit.newText)}`,
  );
});

// `std:fmt` RE-EXPORTS `split` from `std:str`. Probing only `std:fmt` still
// reaches the method — the re-export is an import edge, so `std:str` joins the
// graph — and the offer names `std:str`, the module that DECLARES it. That is
// the same provider rule the std auto-import pass applies, and this pins the
// UFCS half of it against the surface now carrying re-exports (survey §3.5).
test("seed: a re-exported self-function is reachable through the re-exporter, offered from its declarer", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  const src = 'const parts = "a,b".\n';
  const cursor = { line: 0, character: 20 };
  const onlyFmt = stdProbeModules(checker).filter((m) => m.key === "std:fmt");
  assert(onlyFmt.length === 1, "std:fmt must have a nameable export to probe with");
  const probe = ufcsProbeSource(src, file(src).imports, onlyFmt, cursor);
  const candidates = await checker.ufcsCandidatesAt(
    probe.source,
    "/proj/main.vl",
    read,
    cursor.line + probe.lineOffset,
    cursor.character,
  );
  const split = candidates.find((c) => c.name === "split");
  if (split === undefined) {
    throw new Error(
      `split must be reachable through std:fmt's re-export; got ${
        JSON.stringify(candidates.map((c) => c.name))
      }`,
    );
  }
  assert(split.moduleKey === "std:str", `the declarer; got ${split.moduleKey}`);
  const items = ufcsCompletions(file(src), "/proj/main.vl", candidates, () => false, resolve);
  const edit = items.find((i) => i.name === "split")?.extraEdits?.[0];
  if (edit === undefined) throw new Error("expected an import edit");
  assert(
    edit.newText.startsWith('import { split } from "std:str"'),
    `imported from the declarer; got ${JSON.stringify(edit.newText)}`,
  );
});

// A program that imports NOTHING still gets the missing-import
// diagnostic for a std receiver-style export, in the editor as on the CLI — the candidate
// comes from the checker's std catalog, not from the module graph — and its quick-fix
// writes an import that makes the file check clean.
test("seed: an un-imported std method on a list names its module with no import in the file", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  const src = "export function f(): string {\n  const b: u8[] = [104, 105]\n  return b.encodeBase64()\n}\n";
  const diags = await checker.check(src, "/proj/main.vl", read);
  const d = diags.find((x) => x.code === "ufcs-not-imported");
  if (d === undefined) {
    throw new Error(`expected the ufcs-not-imported diagnostic; got ${JSON.stringify(diags.map((x) => x.message))}`);
  }
  assert(
    d.message.startsWith(byCore("'encodeBase64' is not imported", "no method '.encodeBase64' on u8[]")) &&
      d.message.includes('add `import { encodeBase64 } from "std:base64"`'),
    `message; got ${JSON.stringify(d.message)}`,
  );
  assert(
    JSON.stringify(d.data) ===
      JSON.stringify({ member: ["encodeBase64"], modules: ["std:base64"], ...byCore({ recv: ["u8[]"] }, {}) }),
    `payload; got ${JSON.stringify(d.data)}`,
  );
  const name = ufcsMissingImportAt(src, d);
  assert(name === "encodeBase64", `the fix knows the member; got ${name}`);
  const fixes = ufcsImportFixes(
    file(src),
    name!,
    ufcsImportModules(d),
  );
  assert(fixes.length === 1, `one action; got ${JSON.stringify(fixes.map((f) => f.title))}`);
  const edit = fixes[0].edits[0];
  const lines = src.split("\n");
  lines[edit.range.start.line] = lines[edit.range.start.line].slice(0, edit.range.start.character) +
    edit.newText + lines[edit.range.end.line].slice(edit.range.end.character);
  const after = await checker.check(lines.join("\n"), "/proj/main.vl", read);
  assert(
    after.length === 0,
    `applying the fix must clear the file; got ${JSON.stringify(after.map((x) => x.message))}`,
  );
});

// E11.4 step 3: a list's or a string's method its home module exports needs no import at all.
test("seed: a list's std:array method and a string's std:str method check clean with no import", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  const src = 'const xs = [1, 2, 3]\nprint(xs.indexOf(2))\nprint("  x  ".trim())\n';
  const diags = await checker.check(src, "/proj/main.vl", read);
  assert(diags.length === 0, `no diagnostic; got ${JSON.stringify(diags.map((x) => x.message))}`);
});

// ---- an undeclared name some module exports (`missing-import`, lane IM) -------

test("quick-fix: `missing-import` is read like `ufcs-not-imported`", { skip: SEED_SKIP }, () => {
  const src = "print(hypot(3.0, 4.0))\n";
  const d = {
    ...noFieldDiag(src, "hypot", 0),
    code: "missing-import",
    data: { member: ["hypot"], modules: ["std:math"] },
  };
  assert(ufcsMissingImportAt(src, d) === "hypot", "the range names the member");
  assert(
    JSON.stringify(ufcsImportModules(d)) === JSON.stringify(["std:math"]),
    `one module from data; got ${JSON.stringify(ufcsImportModules(d))}`,
  );
});

test("seed: an undeclared std function carries `missing-import`, and its quick-fix checks clean", { skip: SEED_SKIP }, async () => {
  const { checker, read } = checkerAndReader();
  const src = "print(hypot(3.0, 4.0))\n";
  const diags = await checker.check(src, "/proj/main.vl", read);
  const d = diags.find((x) => x.code === "missing-import");
  if (d === undefined) {
    throw new Error(
      `expected the missing-import diagnostic; got ${JSON.stringify(diags.map((x) => x.message))}`,
    );
  }
  assert(
    d.message === "undeclared identifier 'hypot' — `hypot` is exported by \"std:math\"; " +
        'add `import { hypot } from "std:math"`',
    `message; got ${JSON.stringify(d.message)}`,
  );
  assert(
    JSON.stringify(d.data) === JSON.stringify({ member: ["hypot"], modules: ["std:math"] }),
    `payload; got ${JSON.stringify(d.data)}`,
  );
  const fixes = ufcsImportFixes(
    file(src),
    ufcsMissingImportAt(src, d)!,
    ufcsImportModules(d),
  );
  assert(fixes.length === 1 && fixes[0].isPreferred === true, "one preferred action");
  const edit = fixes[0].edits[0];
  const lines = src.split("\n");
  lines[edit.range.start.line] = lines[edit.range.start.line].slice(0, edit.range.start.character) +
    edit.newText + lines[edit.range.end.line].slice(edit.range.end.character);
  const after = await checker.check(lines.join("\n"), "/proj/main.vl", read);
  assert(
    after.length === 0,
    `applying the fix must clear the file; got ${JSON.stringify(after.map((x) => x.message))}`,
  );
});

test("seed: an undeclared name's hint follows the exports of an imported module as they change", { skip: SEED_SKIP }, async () => {
  const src = 'import { one } from "./lib"\nprint(one() + two())\n';
  const one = "export function one(): i32 { return 1 }\n";
  let lib = one;
  const { checker, read } = checkerAndReader();
  const reader = (key: string) => key === "/proj/lib.vl" ? lib : read(key);
  const hint = async () => {
    // As the server does when another file changes.
    checker.bumpReaderGeneration();
    return (await checker.check(src, "/proj/main.vl", reader)).map((d) => d.message).join("\n");
  };
  const bare = "undeclared identifier 'two'";
  const found = bare + " — `two` is exported by \"./lib\"; add it to the existing " +
    '`import { … } from "./lib"`';
  for (const has of [false, true, true, false]) {
    lib = has ? one + "export function two(): i32 { return 2 }\n" : one;
    const got = await hint();
    assert(got === (has ? found : bare), `exported ${has}; got ${JSON.stringify(got)}`);
  }
});
