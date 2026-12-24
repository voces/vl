// Rename symbol (+prepare) — D9.7. `planRenameAt` classifies the cursor
// position (local binding / exported symbol / import alias / refusal) and
// `renameEdits` assembles the per-URI workspace edits, off the SELF-HOSTED
// checker's reference machinery (`referencesAt` for entry-declared bindings,
// `referencesInEntry` for anything crossing modules) plus the host-side import
// specifier scan (import tokens are parser-skipped — no symbol occurrences).
//
// The alias semantics under test (decided in D9.7, table in `lsp/src/rename.ts`):
//   - renaming a plainly-imported name (at a use, the specifier, or the decl)
//     renames the exported name everywhere, import specifiers included;
//   - renaming the ALIAS of `import { x as y }` renames only the local alias
//     (the alias token + this file's uses);
//   - renaming `x` at its decl renames the export + the SOURCE side of alias
//     specifiers, leaving local aliases and their uses intact;
//   - a std-declared binding, and a file importing one export both plainly and
//     under an alias, REFUSE (a wrong rename is worse than no rename).
//
// The seed-backed tests load the real seed (`build/vl-compiler.wasm`); absent
// (fresh clone, no `refresh-compiler.sh` yet) they self-ignore, the same
// convention as the rest of the wasm suite. The pure tests always run.

import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import type { WasmChecker } from "../../lsp/src/wasmChecker.ts";
import type { LspRange } from "../../lsp/src/typeFeatures.ts";
import { type FeatureContext, renameAt } from "../../lsp/src/features.ts";
import type { OpenDocument } from "../../lsp/src/exportUsers.ts";
import { pathToUri, workspaceTexts } from "../../lsp/src/moduleGraph.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import {
  invalidNewNameReason,
  planRenameAt,
  renameEdits,
} from "../../lsp/src/rename.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const checker = ignore ? undefined : loadWasmChecker(SEED, () => {});

const assert: (cond: boolean, msg: string) => asserts cond = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const memoryReader = (files: Record<string, string>): ModuleReader =>
  (key: string) => files[key];

/** Apply per-URI rename edits to a source string (edits are non-overlapping). */
const applyEdits = (
  text: string,
  edits: { range: LspRange; newText: string }[],
): string => {
  const toOffset = (pos: { line: number; character: number }): number => {
    const lines = text.split("\n");
    let off = 0;
    for (let l = 0; l < pos.line; l++) off += lines[l].length + 1;
    return off + pos.character;
  };
  const sorted = [...edits].sort(
    (a, b) => toOffset(b.range.start) - toOffset(a.range.start),
  );
  let out = text;
  for (const e of sorted) {
    out = out.slice(0, toOffset(e.range.start)) + e.newText +
      out.slice(toOffset(e.range.end));
  }
  return out;
};

// ---- pure: new-name validation ----------------------------------------------

/** The entry's text, the other open documents and `disk`, as `renameEdits` takes them. */
const docsOf = (text: string, uri: string, open: OpenDocument[], disk: string[], read: ModuleReader) =>
  workspaceTexts([{ uri, text }, ...open], disk, read);

test("rename: new-name validation accepts identifiers, refuses grammar + keywords", () => {
  assert(invalidNewNameReason("ok_Name2") === undefined, "plain identifier must pass");
  assert(invalidNewNameReason("_x") === undefined, "leading underscore must pass");
  for (const bad of ["2bad", "has-dash", "", "a b", "x.y"]) {
    assert(
      invalidNewNameReason(bad) !== undefined,
      `'${bad}' must fail the identifier grammar`,
    );
  }
  for (const kw of ["while", "function", "type", "true", "null"]) {
    const reason = invalidNewNameReason(kw);
    assert(
      reason !== undefined && reason.includes("reserved"),
      `hard keyword '${kw}' must be refused as reserved; got ${reason}`,
    );
  }
  for (const soft of ["as", "from", "in", "step", "to", "new", "flat"]) {
    const reason = invalidNewNameReason(soft);
    assert(
      reason !== undefined && reason.includes("contextual"),
      `soft keyword '${soft}' must be refused as contextual; got ${reason}`,
    );
  }
});

// `match` is the row this list was MISSING, and the miss was user-visible: the
// LSP accepted the rename and wrote a file that does not parse. Kept as its own
// named test — a loop over a list cannot say which entry mattered, and the whole
// point of the defect is that a list entry was absent.
// (`tests/node/meta/keyword_vocabulary.ts` is the standing guard: it derives the
// reserved set from `compiler/lexer.vl` and fails if any list drifts again.)
test("rename: `match` is refused as a new name (it was accepted, and broke the file)", () => {
  const reason = invalidNewNameReason("match");
  assert(
    reason !== undefined && reason.includes("reserved"),
    "renaming a binding to `match` must be refused — accepted, it produces " +
      "`const match = 1`, which fails to parse with `expected an identifier but " +
      `found \`match\`\`. Got: ${JSON.stringify(reason)}`,
  );
  // The control: a name that merely STARTS with a keyword is a legal identifier
  // and must still pass, so the refusal is the keyword and not a prefix test.
  assert(
    invalidNewNameReason("matched") === undefined,
    "`matched` is a plain identifier and must remain an acceptable new name",
  );
});

// The whole path, end to end: prepare → plan → edits → does the RESULT parse?
// The pure check above pins the validator; this pins that the validator is what
// the rename path actually consults. Before the fix this test's `after` source
// was `const match = 1\nprint(match)\n` with five parse errors.
test("rename: the seed-backed path refuses `match` and still accepts a plain name", { skip: ignore }, async () => {
  const src = "const foo = 1\nprint(foo)\n";
  const read = memoryReader({ "/proj/m.vl": src });
  const plan = await planRenameAt(src, "/proj/m.vl", read, checker!, 0, 6);
  assert(
    plan !== undefined && plan.kind === "local",
    `expected a local rename plan for \`foo\`, got ${JSON.stringify(plan)}`,
  );
  assert(
    invalidNewNameReason("match") !== undefined,
    "the rename request must refuse `match` before any edit is computed",
  );
  // The same plan with a legal name still produces a file that checks clean —
  // the floor that keeps the refusal from being "rename is broken".
  const result = await renameEdits(
    plan!,
    "bar",
    src,
    "/proj/m.vl",
    pathToUri("/proj/m.vl"),
    await docsOf(src, pathToUri("/proj/m.vl"), [], [], read),
    read,
    checker!,
  );
  assert(!("error" in result), `expected edits, got ${JSON.stringify(result)}`);
  if ("error" in result) return;
  const after = applyEdits(src, result.changes[pathToUri("/proj/m.vl")]);
  assert(
    after === "const bar = 1\nprint(bar)\n",
    `unexpected rename result: ${JSON.stringify(after)}`,
  );
  const diags = await checker!.check(after, "/proj/m.vl", read);
  assert(diags.length === 0, `the renamed file must check clean; got ${diags.length}`);
});

// ---- pure: import specifier scan + resolution -------------------------------

// The editor's resolver is the compiler's own (`WasmChecker.resolveSpecifier`): it agrees with
// the keys `moduleSurface` reads back for the same imports, across relative, `std:` and refused
// spellings.
test("rename: resolveSpecifier is the seed's resolver", { skip: ignore }, () => {
    const specs = [
      "./util", "../lib/x", "./a/../b", "./a/./b", "../../x", "../../../x", "./",
      "./a//b", "std:test", "std:a/b_2", "std:", "std:Bad", "std:a/", "std:/a",
      "std:a//b", "util", "/abs/x", ".\\util", "./a\\b", "C:\\x", "C:/x", "./x.vl",
      "..", "./..", "./a/..", "std:list", "x/../y", "./é", "./a b", "root:x",
    ];
    const froms = [
      "/proj/main.vl", "/proj/sub/main.vl", "main.vl", "sub/main.vl", "std:list",
      "std:a/b", "/main.vl", "C:/proj/main.vl",
    ];
    const bad: string[] = [];
    let resolved = 0;
    for (const from of froms) {
      for (const spec of specs) {
        const literal = spec.replaceAll("\\", "\\\\");
        const surface = checker!.moduleSurface(`import { x } from "${literal}"\n`, from);
        const seed = surface.imports[0]?.key ?? "";
        const asked = checker!.resolveSpecifier(spec, from);
        if (asked !== "") resolved++;
        if (seed !== asked) bad.push(`(${spec}, ${from}): surface '${seed}', resolveSpecifier '${asked}'`);
      }
    }
    assert(resolved > 50, `want > 50 resolved cases, got ${resolved}`);
    assert(bad.length === 0, `want 0 disagreements, got ${bad.length}:\n${bad.join("\n")}`);
});

// A `root:` specifier in a file no check has committed still resolves: `resolveSpecifier`
// stages the importer's root (`projectRootFor`) before it asks the seed.
test("rename: resolveSpecifier stages the importer's root for a root: specifier", { skip: ignore }, () => {
  const dir = mkdtempSync(join(tmpdir(), "vl-root-"));
  try {
    writeFileSync(join(dir, "vl.json"), "");
    mkdirSync(join(dir, "tools"));
    const from = `${dir}/tools/main.vl`.replaceAll("\\", "/");
    const want = `${dir}/lib/geo.vl`.replaceAll("\\", "/");
    const got = checker!.resolveSpecifier("root:lib/geo", from);
    assert(got === want, `want '${want}', got '${got}'`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rename: an import holding a comment is edited along with the uses", { skip: ignore }, async () => {
  const main = 'import {\n  mul, // second, of two\n  add,\n} from "./util"\nprint(mul(add(1, 2), 3))\n';
  const util = "export function add(a: i32, b: i32): i32 { a + b }\nexport function mul(a: i32, b: i32): i32 { a * b }\n";
  const read = memoryReader({ "/proj/main.vl": main, "/proj/util.vl": util });
  const plan = await planRenameAt(main, "/proj/main.vl", read, checker!, 4, 7);
  assert(plan !== undefined && plan.kind === "export", `an export rename; got ${JSON.stringify(plan)}`);
  const uri = "file:///proj/main.vl";
  const got = await renameEdits(plan, "times", main, "/proj/main.vl", uri, await docsOf(main, uri, [], ["/proj/util.vl"], read), read, checker!);
  assert(!("error" in got), "no refusal");
  assert(
    applyEdits(main, got.changes[uri]) === main.replaceAll("mul", "times"),
    `main edited; got ${JSON.stringify(got.changes[uri])}`,
  );
  assert(applyEdits(util, got.changes["file:///proj/util.vl"]) === util.replace("mul", "times"), "util edited");
});

// ---- pure: (uri, range) dedupe ----------------------------------------------

test("rename: edit assembly dedupes by (uri, range)", async () => {
  const range: LspRange = {
    start: { line: 0, character: 4 },
    end: { line: 0, character: 5 },
  };
  const result = await renameEdits(
    {
      kind: "local",
      word: "x",
      range,
      occurrences: [range, { ...range }, {
        start: { line: 1, character: 6 },
        end: { line: 1, character: 7 },
      }],
    },
    "y",
    "let x = 1\nprint(x)\n",
    "/proj/main.vl",
    pathToUri("/proj/main.vl"),
    new Map(),
    () => undefined,
    // The local path touches neither the reader nor the checker.
    undefined as unknown as WasmChecker,
  );
  assert("changes" in result, "local rename must produce changes");
  const edits = ("changes" in result ? result.changes : {})[pathToUri("/proj/main.vl")];
  assert(
    edits.length === 2,
    `duplicate occurrence must dedupe to 2 edits; got ${edits.length}`,
  );
});

// ---- seed-backed fixtures ----------------------------------------------------

const util = "export function add(a: i32, b: i32): i32 {\n  return a + b\n}\n";
const mainPlain = 'import { add } from "./util"\n\nprint(add(2, 3))\nprint(add(4, 5))\n';
const mainAlias = 'import { add as plus } from "./util"\n\nprint(plus(2, 3))\nprint(plus(4, 5))\n';

// ---- seed: local rename ------------------------------------------------------

test("rename: a local binding renames every same-file occurrence", { skip: ignore }, async () => {
  const src = "let count = 1\nprint(count)\nprint(count + 1)\n";
  const read = memoryReader({ "/proj/main.vl": src });
  const plan = await planRenameAt(src, "/proj/main.vl", read, checker!, 1, 8);
  assert(plan !== undefined && plan.kind === "local", `want local plan, got ${JSON.stringify(plan)}`);
  if (plan.kind !== "local") return;
  assert(plan.word === "count", `placeholder word; got ${plan.word}`);
  assert(
    plan.range.start.line === 1 && plan.range.start.character === 6 &&
      plan.range.end.character === 11,
    `prepare range must span the identifier; got ${JSON.stringify(plan.range)}`,
  );
  const result = await renameEdits(
    plan,
    "total",
    src,
    "/proj/main.vl",
    pathToUri("/proj/main.vl"),
    await docsOf(src, pathToUri("/proj/main.vl"), [], [], read),
    read,
    checker!,
  );
  assert("changes" in result, "local rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const uris = Object.keys(changes);
  assert(uris.length === 1, `local rename touches one file; got ${uris.length}`);
  const got = applyEdits(src, changes[pathToUri("/proj/main.vl")]);
  const want = "let total = 1\nprint(total)\nprint(total + 1)\n";
  assert(got === want, `local rename result:\nwant: ${JSON.stringify(want)}\ngot:  ${JSON.stringify(got)}`);
});

// ---- seed: cross-file rename through the disk crawl -------------------------

test("rename: a plainly-imported name renames the export everywhere (decl + uses + specifier), through the disk crawl", { skip: ignore }, async () => {
  const files = { "/proj/util.vl": util, "/proj/main.vl": mainPlain };
  const read = memoryReader(files);
  // Cursor on the `add` use in main.vl (line 2 `print(add(2, 3))`, col 6).
  const plan = await planRenameAt(mainPlain, "/proj/main.vl", read, checker!, 2, 6);
  assert(plan !== undefined && plan.kind === "export", `want export plan, got ${JSON.stringify(plan)}`);
  if (plan.kind !== "export") return;
  assert(plan.target.key === "/proj/util.vl", `target key; got ${plan.target.key}`);
  // util.vl arrives ONLY via the disk crawl (not an open document).
  const result = await renameEdits(
    plan,
    "total",
    mainPlain,
    "/proj/main.vl",
    pathToUri("/proj/main.vl"),
    await docsOf(mainPlain, pathToUri("/proj/main.vl"), [], ["/proj/util.vl", "/proj/main.vl"], read),
    read,
    checker!,
  );
  assert("changes" in result, "export rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const gotMain = applyEdits(mainPlain, changes[pathToUri("/proj/main.vl")] ?? []);
  const gotUtil = applyEdits(util, changes[pathToUri("/proj/util.vl")] ?? []);
  const wantMain = 'import { total } from "./util"\n\nprint(total(2, 3))\nprint(total(4, 5))\n';
  const wantUtil = "export function total(a: i32, b: i32): i32 {\n  return a + b\n}\n";
  assert(gotMain === wantMain, `main.vl:\nwant: ${JSON.stringify(wantMain)}\ngot:  ${JSON.stringify(gotMain)}`);
  assert(gotUtil === wantUtil, `util.vl:\nwant: ${JSON.stringify(wantUtil)}\ngot:  ${JSON.stringify(gotUtil)}`);
});

test("rename: at the export's decl the plan is identical (decl + importer uses + specifier)", { skip: ignore }, async () => {
  const files = { "/proj/util.vl": util, "/proj/main.vl": mainPlain };
  const read = memoryReader(files);
  // Cursor on `add` in `export function add` (line 0, col 16 of util.vl).
  const plan = await planRenameAt(util, "/proj/util.vl", read, checker!, 0, 17);
  assert(plan !== undefined && plan.kind === "export", `want export plan, got ${JSON.stringify(plan)}`);
  if (plan.kind !== "export") return;
  const result = await renameEdits(
    plan,
    "total",
    util,
    "/proj/util.vl",
    pathToUri("/proj/util.vl"),
    await docsOf(util, pathToUri("/proj/util.vl"), [], ["/proj/main.vl"], read),
    read,
    checker!,
  );
  assert("changes" in result, "export rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const gotUtil = applyEdits(util, changes[pathToUri("/proj/util.vl")] ?? []);
  const gotMain = applyEdits(mainPlain, changes[pathToUri("/proj/main.vl")] ?? []);
  assert(
    gotUtil === "export function total(a: i32, b: i32): i32 {\n  return a + b\n}\n",
    `util.vl decl renamed; got ${JSON.stringify(gotUtil)}`,
  );
  assert(
    gotMain === 'import { total } from "./util"\n\nprint(total(2, 3))\nprint(total(4, 5))\n',
    `main.vl specifier + uses renamed; got ${JSON.stringify(gotMain)}`,
  );
});

// ---- seed: alias semantics ---------------------------------------------------

test("rename: the alias of `import { x as y }` renames ONLY the local alias (single-file)", { skip: ignore }, async () => {
  const files = { "/proj/util.vl": util, "/proj/alias.vl": mainAlias };
  const read = memoryReader(files);
  // Cursor on a `plus` use (line 2, col 6).
  const plan = await planRenameAt(mainAlias, "/proj/alias.vl", read, checker!, 2, 6);
  assert(
    plan !== undefined && plan.kind === "alias-local",
    `want alias-local plan, got ${JSON.stringify(plan)}`,
  );
  if (plan.kind !== "alias-local") return;
  const result = await renameEdits(
    plan,
    "q",
    mainAlias,
    "/proj/alias.vl",
    pathToUri("/proj/alias.vl"),
    await docsOf(mainAlias, pathToUri("/proj/alias.vl"), [], ["/proj/util.vl"], read),
    read,
    checker!,
  );
  assert("changes" in result, "alias rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const uris = Object.keys(changes);
  assert(
    uris.length === 1 && uris[0] === pathToUri("/proj/alias.vl"),
    `alias rename touches only the importing file; got ${JSON.stringify(uris)}`,
  );
  const got = applyEdits(mainAlias, changes[pathToUri("/proj/alias.vl")]);
  const want = 'import { add as q } from "./util"\n\nprint(q(2, 3))\nprint(q(4, 5))\n';
  assert(got === want, `alias rename:\nwant: ${JSON.stringify(want)}\ngot:  ${JSON.stringify(got)}`);
});

test("rename: renaming the export leaves an aliased importer's alias + uses intact (source side only)", { skip: ignore }, async () => {
  const files = { "/proj/util.vl": util, "/proj/alias.vl": mainAlias };
  const read = memoryReader(files);
  // Cursor on `add` at its decl in util.vl.
  const plan = await planRenameAt(util, "/proj/util.vl", read, checker!, 0, 16);
  assert(plan !== undefined && plan.kind === "export", `want export plan, got ${JSON.stringify(plan)}`);
  if (plan.kind !== "export") return;
  const result = await renameEdits(
    plan,
    "total",
    util,
    "/proj/util.vl",
    pathToUri("/proj/util.vl"),
    await docsOf(util, pathToUri("/proj/util.vl"), [{ uri: pathToUri("/proj/alias.vl"), text: mainAlias }], [], read),
    read,
    checker!,
  );
  assert("changes" in result, "export rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const gotUtil = applyEdits(util, changes[pathToUri("/proj/util.vl")] ?? []);
  const gotAlias = applyEdits(mainAlias, changes[pathToUri("/proj/alias.vl")] ?? []);
  assert(
    gotUtil === "export function total(a: i32, b: i32): i32 {\n  return a + b\n}\n",
    `util.vl decl renamed; got ${JSON.stringify(gotUtil)}`,
  );
  // Only the SOURCE side of the alias specifier moves; `plus` and its uses stay.
  const wantAlias = 'import { total as plus } from "./util"\n\nprint(plus(2, 3))\nprint(plus(4, 5))\n';
  assert(
    gotAlias === wantAlias,
    `alias.vl:\nwant: ${JSON.stringify(wantAlias)}\ngot:  ${JSON.stringify(gotAlias)}`,
  );
});

test("rename: the source side of an alias specifier renames the export (same as at the decl)", { skip: ignore }, async () => {
  const files = { "/proj/util.vl": util, "/proj/alias.vl": mainAlias };
  const read = memoryReader(files);
  // Cursor on `add` inside `import { add as plus }` (line 0, col 9).
  const plan = await planRenameAt(mainAlias, "/proj/alias.vl", read, checker!, 0, 9);
  assert(
    plan !== undefined && plan.kind === "export" && plan.target.key === "/proj/util.vl",
    `want export plan targeting util.vl, got ${JSON.stringify(plan)}`,
  );
});

test("rename: importing one export both plainly and aliased refuses (unattributable occurrences)", { skip: ignore }, async () => {
  const mixed = 'import { add, add as plus } from "./util"\n\nprint(add(1, 2))\nprint(plus(3, 4))\n';
  const files = { "/proj/util.vl": util, "/proj/mixed.vl": mixed };
  const read = memoryReader(files);
  // Cursor on the `add` use (line 2, col 6).
  const plan = await planRenameAt(mixed, "/proj/mixed.vl", read, checker!, 2, 6);
  assert(
    plan !== undefined && plan.kind === "refused" &&
      plan.reason.includes("imported more than once"),
    `want the mixed-import refusal, got ${JSON.stringify(plan)}`,
  );
});

// ---- seed: std refusal -------------------------------------------------------

test("rename: a binding declared in a std module refuses (use site and import specifier)", { skip: ignore }, async () => {
  const src = 'import { it } from "std:test"\n\nit("works", () => {})\n';
  const read = memoryReader({});
  // At the use (line 2, col 0).
  const atUse = await planRenameAt(src, "/proj/t.vl", read, checker!, 2, 0);
  assert(
    atUse !== undefined && atUse.kind === "refused" && atUse.reason.includes("std"),
    `want std refusal at the use, got ${JSON.stringify(atUse)}`,
  );
  // At the import specifier (line 0, col 9).
  const atSpec = await planRenameAt(src, "/proj/t.vl", read, checker!, 0, 9);
  assert(
    atSpec !== undefined && atSpec.kind === "refused" && atSpec.reason.includes("std"),
    `want std refusal at the specifier, got ${JSON.stringify(atSpec)}`,
  );
});

test("rename: the LOCAL alias of a std import is renameable (touches only the user file)", { skip: ignore }, async () => {
  const src = 'import { it as spec } from "std:test"\n\nspec("works", () => {})\n';
  const read = memoryReader({});
  const plan = await planRenameAt(src, "/proj/t.vl", read, checker!, 2, 0);
  assert(
    plan !== undefined && plan.kind === "alias-local",
    `want alias-local plan for a std alias, got ${JSON.stringify(plan)}`,
  );
  if (plan.kind !== "alias-local") return;
  const result = await renameEdits(
    plan,
    "test_case",
    src,
    "/proj/t.vl",
    pathToUri("/proj/t.vl"),
    await docsOf(src, pathToUri("/proj/t.vl"), [], [], read),
    read,
    checker!,
  );
  assert("changes" in result, "std-alias rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const uris = Object.keys(changes);
  assert(
    uris.length === 1 && uris[0] === pathToUri("/proj/t.vl"),
    `std-alias rename touches only the user file; got ${JSON.stringify(uris)}`,
  );
  const got = applyEdits(src, changes[uris[0]]);
  const want = 'import { it as test_case } from "std:test"\n\ntest_case("works", () => {})\n';
  assert(got === want, `std-alias rename:\nwant: ${JSON.stringify(want)}\ngot:  ${JSON.stringify(got)}`);
});

// ---- seed: refusals + shadowing at the plan level ----------------------------

test("rename: keywords, literals and builtins are not renameable positions", { skip: ignore }, async () => {
  const src = "let x = 1\nprint(x)\n";
  const read = memoryReader({});
  // `let` keyword.
  assert(
    await planRenameAt(src, "/proj/m.vl", read, checker!, 0, 1) === undefined,
    "a keyword must not be renameable",
  );
  // `1` literal.
  assert(
    await planRenameAt(src, "/proj/m.vl", read, checker!, 0, 8) === undefined,
    "a literal must not be renameable",
  );
  // `print` builtin (no tracked binding).
  assert(
    await planRenameAt(src, "/proj/m.vl", read, checker!, 1, 1) === undefined,
    "a builtin must not be renameable",
  );
});

test("rename: a local that shadows an import renames locally (binding identity, not text match)", { skip: ignore }, async () => {
  const src = 'import { add } from "./util"\n\n' +
    "function twice(add: i32): i32 {\n  add + add\n}\nprint(twice(3))\n";
  const files = { "/proj/util.vl": util, "/proj/shadow.vl": src };
  const read = memoryReader(files);
  // Cursor on the `add` PARAMETER use (line 3, col 2) — not the import.
  const plan = await planRenameAt(src, "/proj/shadow.vl", read, checker!, 3, 2);
  assert(
    plan !== undefined && plan.kind === "local",
    `the shadowing param must plan a LOCAL rename, got ${JSON.stringify(plan)}`,
  );
  if (plan.kind !== "local") return;
  const result = await renameEdits(
    plan,
    "n",
    src,
    "/proj/shadow.vl",
    pathToUri("/proj/shadow.vl"),
    await docsOf(src, pathToUri("/proj/shadow.vl"), [], [], read),
    read,
    checker!,
  );
  assert("changes" in result, "shadow rename must produce changes");
  const changes = "changes" in result ? result.changes : {};
  const got = applyEdits(src, changes[pathToUri("/proj/shadow.vl")] ?? []);
  const want = 'import { add } from "./util"\n\n' +
    "function twice(n: i32): i32 {\n  n + n\n}\nprint(twice(3))\n";
  assert(
    got === want,
    `shadow rename must leave the import intact:\nwant: ${JSON.stringify(want)}\ngot:  ${JSON.stringify(got)}`,
  );
});

/** Rename the `nth` spelling of `name` in `files["/w/main.vl"]`: the new texts, or the refusal. */
const renamed = async (files: Record<string, string>, name: string, newName: string, nth = 0): Promise<string> => {
  const main = files["/w/main.vl"];
  const at = [...main.matchAll(new RegExp(`\\b${name}\\b`, "g"))][nth].index;
  const before = main.slice(0, at).split("\n");
  const pos = { line: before.length - 1, character: before[before.length - 1].length };
  const ctx: FeatureContext = {
    checker: checker!,
    entryKey: "/w/main.vl",
    reader: memoryReader(files),
    log: () => {},
  };
  const workspace = { uri: pathToUri("/w/main.vl"), docs: () => workspaceTexts([], Object.keys(files), ctx.reader) };
  checker!.bumpReaderGeneration();
  const answer = await renameAt(main, pos, newName, ctx, workspace, (k) => k.startsWith("std:"));
  if (answer === null) return "nothing to rename";
  if ("error" in answer) return `refused: ${answer.error}`;
  return Object.entries(files).map(([k, t]) => applyEdits(t, answer.changes[pathToUri(k)] ?? [])).join("---\n");
};

test("rename: every spelling of a binding is renamed, where the checker answers a read early too", { skip: ignore }, async () => {
  const rows: [string, string, string][] = [
    ["a string hole", 'const v = 1\nprint("\\{v}")\n', "v"],
    ["a read after a null test", "type R = { a: i32 | null }\nfunction f(v: R) {\n  if v.a != null { print(v.a) }\n}\nf({ a: 1 })\n", "v"],
    ["parentheses", "function f(v: i32 | string) { return (v) is i32 }\nprint(f(1))\n", "v"],
    ["code after a return", "function f(v: i32) {\n  return v\n  print(v)\n}\nprint(f(1))\n", "v"],
    ["a function held by a variable", 'function v(x) { return x }\nlet g = v\nprint(g("s"))\n', "v"],
    ["a function called through a field", "function v() { return 1 }\nconst o = { a: v }\nprint(o.a())\n", "v"],
    [
      "a payload name on the line after its colon",
      "type M = { x: i32 }\nfunction f(m: M | string) { return match m { M{x:\n  v} => v, string => 0 } }\nprint(f({ x: 1 }))\n",
      "v",
    ],
  ];
  for (const [what, src, name] of rows) {
    const got = await renamed({ "/w/main.vl": src }, name, "fresh");
    const want = src.replace(/\bv\b/g, "fresh");
    assert(got === want, `${what}: got ${JSON.stringify(got)}`);
  }
});

test("rename: a type is renamed wherever it is used, and nothing else of its name", { skip: ignore }, async () => {
  const lib = "export type T = { a: i32, T: i32 }\nexport type L = T[] | null\n";
  const own = "function g<T>(v: T): T { return v }\n";
  const main = 'import { T } from "./lib"\nconst x: T = { a: 1, T: 2 }\nfunction f(v: T | string): i32 {\n' +
    "  if v is T { return v.a + v.T }\n  return match v { T => 1, _ => 2 }\n}\nprint(f(x))\n";
  const fresh = (text: string) => text.replace(/\bT\b(?!: \d|: i32)(?<!\.T)/g, "Fresh");
  const got = await renamed({ "/w/lib.vl": lib + own, "/w/main.vl": main }, "T", "Fresh", 1);
  assert(got === [fresh(lib) + own, fresh(main)].join("---\n"), `imported: got ${got}`);
  const alone = main.replace('import { T } from "./lib"\n', "type T = { a: i32, T: i32 }\n");
  for (const nth of [0, 2]) {
    const here = await renamed({ "/w/main.vl": alone }, "T", "Fresh", nth);
    assert(here === fresh(alone), `declared here, from place ${nth}: got ${here}`);
  }
  const field = await renamed({ "/w/main.vl": alone }, "T", "Fresh", 1);
  assert(field === "nothing to rename", `a field of the name: got ${field}`);
});

test("rename: a rename that would change the program is refused", { skip: ignore }, async () => {
  const rows: [string, Record<string, string>, string, string, RegExp][] = [
    ["self", { "/w/main.vl": "function m(self: i32) { return self }\nprint(1.m())\n" }, "self", "me", /cannot rename `self`/],
    [
      "a name taken in an inner scope",
      { "/w/main.vl": "const a = 1\nfunction f(b: i32) { return a + b }\nprint(f(2))\n" },
      "a",
      "b",
      /already names something else|would not compile/,
    ],
    [
      "a type whose new name is a type parameter where it is used",
      { "/w/main.vl": "type T = { a: i32 }\nfunction f<U>(x: T, y: U): i32 { return x.a }\nprint(f({ a: 1 }, 2))\n" },
      "T",
      "U",
      /already names something else|would not compile/,
    ],
    [
      "a type whose new name another type has",
      { "/w/main.vl": "type T = { a: i32 }\ntype U = i32\nconst x: T = { a: 1 }\nprint(x.a)\n" },
      "T",
      "U",
      /would not compile/,
    ],
    [
      "a parameter another file names",
      {
        "/w/main.vl": "export function f(a: i32, b: i32 = 2): i32 { return a + b }\n",
        "/w/use.vl": 'import { f } from "./main"\nprint(f(1, b: 3))\n',
      },
      "b",
      "c",
      /would not compile in \/w\/use/,
    ],
    [
      "a parameter a call names",
      { "/w/main.vl": "function f(a: i32, b: i32 = 2) { return a + b }\nprint(f(1, b: 3))\n" },
      "b",
      "c",
      /would not compile/,
    ],
  ];
  for (const [what, files, name, to, want] of rows) {
    const got = await renamed(files, name, to);
    assert(got.startsWith("refused: ") && want.test(got), `${what}: got ${JSON.stringify(got)}`);
  }
});

test("rename: an export is renamed through a module that passes it on", { skip: ignore }, async () => {
  const files = {
    "/w/lib.vl": "export function v(): i32 { return 1 }\n",
    "/w/mid.vl": 'export { v } from "./lib"\n',
    "/w/main.vl": 'import { v } from "./mid"\nprint(v())\n',
  };
  const got = await renamed(files, "v", "fresh", 1);
  assert(got === Object.values(files).join("---\n").replace(/\bv\b/g, "fresh"), `got ${JSON.stringify(got)}`);
});

test("rename: a shorthand field keeps its name, and a block's lone name is not one", { skip: ignore }, async () => {
  const rows: [string, string][] = [
    ["const v = 1\nconst r = { v }\nprint(r.v)\n", "const n = 1\nconst r = { v: n }\nprint(r.v)\n"],
    ["const v = 1\nconst r = { v, w: 2 }\nprint(r.v)\n", "const n = 1\nconst r = { v: n, w: 2 }\nprint(r.v)\n"],
    ["const r = { v: 1 }\nconst { v } = r\nprint(v)\n", "const r = { v: 1 }\nconst { v: n } = r\nprint(n)\n"],
    ["const f = (v: i32) => { v }\nprint(f(1).v)\n", "const f = (n: i32) => { v: n }\nprint(f(1).v)\n"],
    [
      "type R = { v: i32 }\nfor { v } in [{ v: 1 }] { print(v) }\n",
      "type R = { v: i32 }\nfor { v: n } in [{ v: 1 }] { print(n) }\n",
    ],
    ["const v = 1\nprint(match v { 1 => { v }, _ => 0 })\n", "const n = 1\nprint(match n { 1 => { n }, _ => 0 })\n"],
    ["const v = 1\nprint(if v > 0 { v } else { 2 })\n", "const n = 1\nprint(if n > 0 { n } else { 2 })\n"],
  ];
  for (const [src, want] of rows) {
    const got = await renamed({ "/w/main.vl": src }, "v", "n", src.startsWith("const r") ? 2 : src.startsWith("type") ? 1 : 0);
    assert(got === want, `got ${JSON.stringify(got)}`);
  }
});

test("rename: a pattern keeps its field, and a parenthesized constant is a use, whatever else the file holds", { skip: ignore }, async () => {
  const lib = "export function mk(): { a: i32, b: i32 } { return { a: 1, b: 2 } }\n";
  const rows: [string, string, number, string][] = [
    ["a", "b", 0, 'import { mk } from "./lib"\nconst { a } = mk()\nprint(a)\n'],
    ["a", "b", 0, 'import { mk } from "./lib"\nfor { a } in [mk()] { print(a) }\n'],
    ["a", "b", 0, 'const { a } = { a: 1, b: 2 }\nprint("v=\\{a}")\n'],
  ];
  for (const [name, to, nth, src] of rows) {
    const got = await renamed({ "/w/main.vl": src, "/w/lib.vl": lib }, name, to, nth);
    const want = src.replace("{ a }", "{ a: b }").replace("print(a)", "print(b)").replace("\\{a}", "\\{b}");
    assert(got === `${want}---\n${lib}`, `got ${JSON.stringify(got)}`);
  }
  for (const use of ["(a)", "((a))", "(a) as i64", "if (a) == 2 { 1 } else { 0 }", '"\\{(a)}"']) {
    const src = `const a = 1\nfunction f() {\n  const a = 2\n  return ${use}\n}\nprint(f())\nprint(a)\n`;
    const got = await renamed({ "/w/main.vl": src }, "a", "zz", 1);
    const want = src.replace("const a = 2", "const zz = 2").replace(use, use.replace("a)", "zz)"));
    assert(got === want, `${use}: got ${JSON.stringify(got)}`);
  }
});

test("rename: a closure above a shadowing declaration in its block reads that declaration", { skip: ignore }, async () => {
  const inner = "    const g = () => v\n    const v = 3\n    print(g() + v)\n";
  const src = `function f(v: i32) {\n  print(v)\n  if v > 0 {\n${inner}  }\n}\nf(1)\n`;
  const got = await renamed({ "/w/main.vl": src }, "v", "n");
  const want = src.replace("f(v: i32)", "f(n: i32)").replace("print(v)", "print(n)").replace("if v >", "if n >");
  assert(got === want, `got ${JSON.stringify(got)}`);
});
