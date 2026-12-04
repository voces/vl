// NATIVE `vl test` — the runner (docs/internals/vl-test-design.md). Every
// behaviour asserted here is a claim the design makes:
//
//   * discovery finds `*.test.vl` and nothing else;
//   * a failing expectation reports the message `std:test` RECORDED, not a trap;
//   * a TRAP in one test fails that test alone — the tests after it still run
//     (the isolation proof: the host re-instantiates the module);
//   * a test file that does not COMPILE is one failing entry and the run continues;
//   * a green run exits 0, any failure exits 1, a usage error exits 2;
//   * files really are SCHEDULED in parallel (their stamped run intervals
//     overlap under `--jobs 4` and are disjoint under `--jobs 1`);
//   * files are COMPILED in parallel too, each in a compiler instance of its own
//     (`--jobs 1` is a pool of one), and the report is byte-identical to the
//     one-instance compile a host without a pool runs (`$VL_FUEL` forces it);
//   * a failed `expect` reports WHERE IT WAS WRITTEN (track-caller), and that
//     position is the `expect` line rather than the `it` line — the claim the
//     editor's failure anchor is built on.
//
// The report is built entirely in VL (`compiler/cli.vl`) — the host contributes
// only wasm instances, the thread pool and trap catching — so these assertions
// also gate the brain/mechanism split.
//
// GATING: same as tests/selfhost_native_align_test.ts — env-gated
// (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed wasm.
//
// @test-timing native
// @test-timing instrument name~"files run in PARALLEL"
// @test-timing instrument name~"files COMPILE in parallel"

// The extension's own report parser and anchor resolver, so the editor payoff is
// graded against the RUNNER'S REAL OUTPUT rather than a retyped sample. Pure —
// `testDiscovery.ts` imports no `vscode` (tests/node/lsp_test_discovery.ts is the
// unit half of the same pair).

import { makeTempDir } from "./support/filePath.ts";
import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";

import { failureAnchor, parseTestReport } from "../lsp/src/testDiscovery.ts";

/**
 * The resolver `failureAnchor` takes as a parameter (the extension passes
 * `node:path`'s). Every path this suite hands it is already absolute, so joining
 * is the only case, and a POSIX join is what this runner's own paths are — a
 * Windows drive path (`C:/…`, as the host prints it) is absolute too.
 */
const resolve = (base: string, rel: string): string =>
  rel.startsWith("/") || /^[A-Za-z]:\//.test(rel) ? rel : `${base}/${rel}`;

const FIXTURES = `${ROOT}/tests/fixtures/vl-test`;
const SLOW = `${ROOT}/tests/fixtures/vl-test-parallel`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-test-runner] skipped — missing vl binary or seed wasm.");
}

const runTest = async (
  target: string,
  extraArgs: string[] = [],
  extraEnv: Record<string, string> = {},
): Promise<{ code: number; out: string; err: string }> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: ["test", target, "--compiler", COMPILER, ...extraArgs],
    stdout: "piped",
    stderr: "piped",
    // VL_STD pins std to THIS tree: without it the host resolves std: from the
    // BINARY's checkout (the main repo), and a branch that changes a std export
    // silently grades against the wrong std — measured live when the toString
    // rename's template constant met the main repo's still-toStr std here.
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std`, ...extraEnv },
  }).output();
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err: new TextDecoder().decode(stderr),
  };
};

/** Every report line, trimmed of the report's own indentation. */
const lines = (s: string): string[] =>
  s.split("\n").map((l) => l.trimEnd()).filter((l) => l.length > 0);

const has = (report: string, needle: string): boolean =>
  lines(report).some((l) => l.includes(needle));

const expectHas = (report: string, needle: string) => {
  if (!has(report, needle)) {
    throw new Error(`report is missing ${JSON.stringify(needle)}:\n${report}`);
  }
};

Deno.test({
  name: "vl-test: green file — every test passes, skips are reported, exit 0",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${FIXTURES}/pass.test.vl`);
    if (r.code !== 0) {
      throw new Error(
        `expected exit 0 on an all-green file, got ${r.code}:\n${r.err}`,
      );
    }
    expectHas(r.err, "ok   adds");
    // A nested `describe` contributes its scope to the reported path.
    expectHas(r.err, "ok   strings > nested > reports its full path");
    expectHas(r.err, "ok   negates");
    // `itSkip` is collected and reported, never run — if it RAN it would fail.
    expectHas(r.err, "skip is skipped and never runs");
    expectHas(r.err, "ok   interpolates a template");
    expectHas(r.err, "1 file · 7 passed · 0 failed · 1 skipped");
  },
});

Deno.test({
  name:
    "vl-test: a failed expectation reports std:test's recorded message + captured output",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${FIXTURES}/fail.test.vl`);
    if (r.code !== 1) {
      throw new Error(
        `expected exit 1 when a test fails, got ${r.code}:\n${r.err}`,
      );
    }
    // The message is the matcher's, read back off the instance AFTER the trap —
    // not the engine's "unreachable" text.
    expectHas(r.err, "expected 7 to equal 8");
    // Strings render quoted so `"4"` and `4` are distinguishable.
    expectHas(r.err, 'expected "left" to equal "right"');
    // the renderer-agreement pin: std:test's private i64 renderer must produce
    // the same digits std:fmt's toString does at i64 min (see fail.test.vl)
    expectHas(r.err, "expected -9223372036854775808 to equal 1");
    // `fail(msg)` is the no-matcher escape hatch.
    expectHas(r.err, "no branch reached");
    // A failing test's own output is captured and shown beneath it.
    expectHas(r.err, "--- captured output ---");
    expectHas(r.err, "about to fail");
    // The tests either side of a failure still ran.
    expectHas(r.err, "ok   passes before the failure");
    expectHas(r.err, "ok   passes after the failure");
    // TRACK-CALLER: every one of those assertion sentences is followed by the
    // position it was written at. The sentences above are unchanged — the
    // location is a SECOND LINE, so every pin in this file stayed a prefix match
    // when it landed. `fail(msg)` carries no location and must not grow a
    // forged one.
    expectHas(r.err, `at ${FIXTURES}/fail.test.vl:`);
    const failLine = lines(r.err)
      .findIndex((l) => l.includes("no branch reached"));
    if (lines(r.err)[failLine + 1].startsWith("at ")) {
      throw new Error(`fail(msg) must carry no location:\n${r.err}`);
    }
  },
});

Deno.test({
  name: "vl-test: a failure ANCHORS at its MATCHER token, not at the it line",
  ignore: !ENABLED,
  fn: async () => {
    // THE EDITOR PAYOFF, end to end: run the real runner, parse the real report
    // with the extension's own parser, and check the position against the
    // fixture's own source. Line numbers are READ OUT of the fixture rather than
    // written down here, so the pin survives the file moving and fails loudly if
    // the statements it names ever disappear.
    //
    // The COLUMN is the `toEqual`, not the `expect` — the matcher is what
    // decided `false`, so the matcher is what reports (DECISIONS §"A failed
    // assertion is located at the MATCHER, not at `expect`"). On this one-line
    // spelling only the column distinguishes the two; the LINE-moving spelling
    // is pinned in the temp-dir grid below.
    const src = await Deno.readTextFile(`${FIXTURES}/fail.test.vl`);
    const srcLines = src.split("\n");
    const lineOf = (needle: string): number => {
      const i = srcLines.findIndex((l) => l.includes(needle));
      if (i < 0) {
        throw new Error(
          `fail.test.vl no longer contains ${JSON.stringify(needle)} — this ` +
            "test reads its expected position out of the fixture",
        );
      }
      return i + 1; // the runner counts lines from 1
    };
    const itLine = lineOf('it("fails an assertion"');
    const assertLine = lineOf("expect(7).toEqual(8)");
    const assertCol = srcLines[assertLine - 1].indexOf("toEqual") + 1;
    const expectCol = srcLines[assertLine - 1].indexOf("expect(") + 1;
    if (itLine === assertLine) {
      throw new Error(
        "the fixture must keep the `it` and its assertion on different lines — " +
          "otherwise this test cannot tell the anchor from the fallback",
      );
    }
    if (assertCol === expectCol) {
      throw new Error(
        "the fixture must keep `expect` and `toEqual` at different columns — " +
          "otherwise this test cannot tell the matcher anchor from the old one",
      );
    }

    const r = await runTest(`${FIXTURES}/fail.test.vl`);
    const parsed = parseTestReport(r.err);
    const result = parsed.results.find((x) => x.path === "fails an assertion");
    if (result === undefined) {
      throw new Error(`no result for "fails an assertion":\n${r.err}`);
    }
    const got = JSON.stringify(result.location);
    const want = JSON.stringify({
      file: `${FIXTURES}/fail.test.vl`,
      line: assertLine,
      col: assertCol,
    });
    if (got !== want) {
      throw new Error(
        `the failure anchored in the wrong place\n  want ${want}\n  got  ${got}` +
          `\n${r.err}`,
      );
    }

    // The claim spelled out: the message lands on the assertion, and the `it`
    // line — what the D9 slot 12 heuristic would have given — is a different
    // line.
    const at = failureAnchor(
      result.location!,
      ROOT,
      `${FIXTURES}/fail.test.vl`,
      resolve,
    );
    if (!at.isTarget) {
      throw new Error(`the anchor left the file under test: ${at.file}`);
    }
    if (at.line !== assertLine - 1 || at.line === itLine - 1) {
      throw new Error(
        `the editor anchor is line ${at.line} (0-based); want ${
          assertLine - 1
        }, and NOT the it line ${itLine - 1}`,
      );
    }

    // `fail(msg)` has no MATCHER behind it, so the extension keeps today's
    // it-line fallback rather than being handed a wrong position.
    const outright = parsed.results.find((x) => x.path === "fails outright");
    if (outright?.location !== undefined) {
      throw new Error(
        `fail(msg) must carry no location, got ${
          JSON.stringify(outright.location)
        }`,
      );
    }

    // the WRITING-end pin for the joint invariant std/test.vl declares it
    // owns: for an expect failure, the location line is the LAST line of the
    // failure text (before any captured-output block) — appending anything
    // after it in vltFail turns this red, where the frozen-string parser
    // fixture cannot.
    const anchoredBlock = r.err
      .split("\n\n")
      .find((b) => b.includes("renders i64 min"));
    if (anchoredBlock === undefined) {
      throw new Error("the i64-min failure block is missing from the report");
    }
    const failBody = anchoredBlock.split("--- captured output ---")[0];
    const tail = failBody
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const last = tail[tail.length - 1];
    if (!/^at .+:\d+:\d+$/.test(last)) {
      throw new Error(
        `the location line must be LAST in a failure; got tail: ${
          JSON.stringify(last)
        }`,
      );
    }
  },
});

Deno.test({
  name:
    "vl-test: ONE HOP, and every spelling anchors at the MATCHER that failed",
  ignore: !ENABLED,
  fn: async () => {
    // The semantics the owner ruled on: a `CallerLoc` is one location, never a
    // chain. A wrapper that takes its own `caller: CallerLoc = __callsite__` and
    // forwards it EXPLICITLY to the MATCHER reports the line that called the
    // wrapper; one that does not forward reports its own matcher — which may be
    // in a DIFFERENT FILE, the case no scan of the test body could ever have
    // anchored.
    //
    // A temp dir rather than a new file under tests/fixtures/vl-test: the
    // fixtures' aggregate `N files · P passed · F failed` pin is shared with
    // every other case in this file, and this claim needs a helper module beside
    // the test rather than another entry in that count.
    // Both sources are LINE ARRAYS and every expected position is DERIVED from
    // them (`posOf` below), never counted by hand — an off-by-two in a hand
    // count is a test that fails for a reason that has nothing to do with the
    // compiler, which is exactly the noise a position pin must not add.
    const helperSrc = [
      'import { CallerLoc, expect, toBeTrue, toEqual } from "std:test"',
      "",
      "export function forwards(v: i32, caller: CallerLoc = __callsite__) {",
      "  expect(v).toEqual(1, caller)",
      "}",
      "",
      "export function forwardsTrue(b: boolean, caller: CallerLoc = __callsite__) {",
      "  expect(b).toBeTrue(caller)",
      "}",
      "",
      "export function keepsItself(v: i32) {",
      "  expect(v).toEqual(1)",
      "}",
    ];
    const testSrc = [
      'import { expect, it, not, toBeFalse, toBeTrue, toEqual } from "std:test"',
      'import { forwards, forwardsTrue, keepsItself } from "./helper"',
      "",
      'it("forwarded", () => {',
      "  forwards(2)",
      "})",
      "",
      'it("forwarded-bool", () => {',
      "  forwardsTrue(false)",
      "})",
      "",
      'it("kept", () => {',
      "  keepsItself(2)",
      "})",
      "",
      // The SPELLING grid. Every one must report the MATCHER token: the failure
      // is the matcher's — `toEqual` is the thing that decided `false` — so the
      // location is its own `__callsite__`, never the `expect` and never the
      // `.not()`. `not()` decides nothing, so a negated chain reports the FINAL
      // matcher; the non-UFCS spelling reports its own `toEqual` rather than the
      // nested `expect`, which is the same rule at a different spelling.
      'it("negated", () => {',
      "  expect(1).not().toEqual(1)",
      "})",
      "",
      'it("non-ufcs", () => {',
      "  toEqual(expect(3), 4)",
      "})",
      "",
      // THE CASE THE MOVE EXISTS FOR: with the matcher on its own line the
      // failure's LINE moves too, not just its column. Anchoring at `expect`
      // would send an author to the SETUP line. (The leading-dot chain
      // continuation this spelling needs shipped in #2382.)
      'it("multiline", () => {',
      "  expect(build(5))",
      "    .toEqual(6)",
      "})",
      "",
      // Both boolean matchers, both spellings, so neither is anchored by
      // accident of sharing `toEqual`'s wiring.
      'it("true-inline", () => {',
      "  expect(false).toBeTrue()",
      "})",
      "",
      'it("false-inline", () => {',
      "  expect(true).toBeFalse()",
      "})",
      "",
      'it("true-multiline", () => {',
      "  expect(false)",
      "    .toBeTrue()",
      "})",
      "",
      'it("false-multiline", () => {',
      "  expect(true)",
      "    .toBeFalse()",
      "})",
      "",
      // A PASSING assertion renders no location at all — the failure path is
      // the only one that reads `caller`.
      'it("passes", () => {',
      "  expect(1).toEqual(1)",
      "  expect(true).toBeTrue()",
      "  expect(1).not().toEqual(2)",
      "})",
      "",
      "function build(n: i32): i32 { return n }",
    ];
    /** The 1-based line/col of `needle` in `src` — the runner's own coordinates. */
    const posOf = (src: string[], needle: string, token: string) => {
      const line = src.findIndex((l) => l.includes(needle));
      if (line < 0) throw new Error(`no line holding ${JSON.stringify(needle)}`);
      return { line: line + 1, col: src[line].indexOf(token) + 1 };
    };

    const dir = await makeTempDir({ prefix: "vl_test_caller_" });
    try {
      await Deno.writeTextFile(`${dir}/helper.vl`, helperSrc.join("\n") + "\n");
      await Deno.writeTextFile(`${dir}/hop.test.vl`, testSrc.join("\n") + "\n");
      const r = await runTest(`${dir}/hop.test.vl`);
      const parsed = parseTestReport(r.err);
      const at = (path: string) =>
        JSON.stringify(parsed.results.find((x) => x.path === path)?.location);
      const want = (file: string, src: string[], needle: string, token: string) =>
        JSON.stringify({ file, ...posOf(src, needle, token) });
      const check = (path: string, wanted: string, why: string) => {
        if (at(path) !== wanted) {
          throw new Error(
            `${why}\n  want ${wanted}\n  got  ${at(path)}\n${r.err}`,
          );
        }
      };

      const test = `${dir}/hop.test.vl`;
      const helper = `${dir}/helper.vl`;
      check(
        "forwarded",
        want(test, testSrc, "forwards(2)", "forwards"),
        "a forwarded caller must name the HELPER'S CALLER",
      );
      check(
        "forwarded-bool",
        want(test, testSrc, "forwardsTrue(false)", "forwardsTrue"),
        "toBeTrue's forwarded caller must name the HELPER'S CALLER too",
      );
      check(
        "kept",
        want(helper, helperSrc, "expect(v).toEqual(1)", "toEqual"),
        "an unforwarded caller must name the helper's own matcher, in ITS file",
      );
      check(
        "negated",
        want(test, testSrc, "expect(1).not().toEqual(1)", "toEqual"),
        "the not() chain must anchor at the FINAL matcher, not the expect or .not()",
      );
      check(
        "non-ufcs",
        want(test, testSrc, "toEqual(expect(3), 4)", "toEqual"),
        "the non-UFCS spelling must anchor at its own toEqual, not the nested expect",
      );
      // The line-moving case, stated as its own claim: the reported line is the
      // MATCHER's, and the `expect` that set it up is a different line.
      check(
        "multiline",
        want(test, testSrc, "    .toEqual(6)", "toEqual"),
        "a matcher on its own line must anchor THERE, not on the expect line",
      );
      const setupLine = posOf(testSrc, "expect(build(5))", "expect").line;
      const matcherLine = posOf(testSrc, "    .toEqual(6)", "toEqual").line;
      if (setupLine === matcherLine) {
        throw new Error(
          "the multiline fixture collapsed onto one line — it can no longer " +
            "tell a matcher anchor from an expect anchor",
        );
      }
      check(
        "true-inline",
        want(test, testSrc, "expect(false).toBeTrue()", "toBeTrue"),
        "toBeTrue must anchor at its own token",
      );
      check(
        "false-inline",
        want(test, testSrc, "expect(true).toBeFalse()", "toBeFalse"),
        "toBeFalse must anchor at its own token",
      );
      check(
        "true-multiline",
        want(test, testSrc, "    .toBeTrue()", "toBeTrue"),
        "toBeTrue on its own line must anchor THERE",
      );
      check(
        "false-multiline",
        want(test, testSrc, "    .toBeFalse()", "toBeFalse"),
        "toBeFalse on its own line must anchor THERE",
      );
      // A PASSING assertion renders no location: `caller` is read on the
      // failure path alone.
      const passed = parsed.results.find((x) => x.path === "passes");
      if (passed === undefined || passed.outcome !== "passed") {
        throw new Error(
          `the passing case must pass, got ${JSON.stringify(passed)}\n${r.err}`,
        );
      }
      if (passed.location !== undefined) {
        throw new Error(
          `a passing assertion must render no location, got ${
            JSON.stringify(passed.location)
          }`,
        );
      }

      // And the editor resolves the helper's one into the helper FILE, not the
      // test file — `isTarget` false is what tells the extension to open it.
      const anchor = failureAnchor(
        parsed.results.find((x) => x.path === "kept")!.location!,
        dir,
        test,
        resolve,
      );
      if (anchor.isTarget || anchor.file !== `${dir}/helper.vl`) {
        throw new Error(
          `the helper's failure must anchor in helper.vl, got ${
            JSON.stringify(anchor)
          }`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "vl-test: the GENERIC surface — structs and arrays assert, non-atoms render the sentinel",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${FIXTURES}/generic.test.vl`);
    if (r.code !== 1) {
      throw new Error(
        `expected exit 1 (the fixture has failing tests), got ${r.code}:\n${r.err}`,
      );
    }
    // The generic surface: one expect/toEqual over structs, arrays, negation.
    expectHas(r.err, "ok   compares structs");
    expectHas(r.err, "ok   compares arrays by element");
    expectHas(r.err, "ok   negates a struct comparison");
    // A failing non-atom operand renders as the `<value>` sentinel — the message
    // still names the position and sense; the values themselves wait on
    // reflection (std/test.vl header).
    expectHas(r.err, "expected <value> to equal <value>");
    // Atom rendering through the generic path is still exact (i64 here; the
    // i32/string exactness pins live in fail.test.vl).
    expectHas(r.err, "expected 5000000000 to equal 3000000000");
    expectHas(r.err, "1 file · 3 passed · 3 failed");
  },
});

Deno.test({
  name:
    "vl-test: a UNION-TYPED receiver asserts, and a failure renders the held arm exactly",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${FIXTURES}/union.test.vl`);
    if (r.code !== 1) {
      throw new Error(
        `expected exit 1 (the fixture has failing tests), got ${r.code}:\n${r.err}`,
      );
    }
    // The F1 shape: T inferred as `i32 | string` from a union-typed return.
    // Under the pre-fix v2 this file refused at emit (`narrowed union atom has
    // no value box`, inventory D947); it must keep compiling AND asserting.
    expectHas(r.err, "ok   asserts through a union-typed receiver");
    // A failing union receiver renders the arm it HOLDS, in v1's exact atom
    // forms — not the `<value>` sentinel.
    expectHas(r.err, "expected 4 to equal 5");
    expectHas(r.err, 'expected "x" to equal "y"');
    expectHas(r.err, "1 file · 1 passed · 2 failed");
  },
});

Deno.test({
  name:
    "vl-test: a TRAP fails only its own test — the file keeps running (isolation)",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${FIXTURES}/trap.test.vl`);
    if (r.code !== 1) {
      throw new Error(
        `expected exit 1 when a test traps, got ${r.code}:\n${r.err}`,
      );
    }
    // Two DIFFERENT traps, neither carrying a recorded message: the engine's own
    // trap text becomes the failure message.
    expectHas(r.err, "out of bounds array access");
    expectHas(r.err, "unreachable");
    // THE ISOLATION PROOF: the test declared after two traps still ran and passed,
    // which is only possible because the host caught each trap and re-instantiated.
    expectHas(r.err, "ok   still runs after two traps");
    expectHas(r.err, "ok   runs before the trap");
  },
});

Deno.test({
  name:
    "vl-test: a test file that does not compile is one failure, and the run continues",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(FIXTURES);
    if (r.code !== 1) {
      throw new Error(
        `expected exit 1 over the mixed fixture set, got ${r.code}:\n${r.err}`,
      );
    }
    expectHas(r.err, "FAIL <compile>");
    // The compiler's own diagnostic, positioned in the user's file — proof the
    // appended protocol re-export did not shift any line.
    expectHas(r.err, "undeclared identifier 'noSuchName'");
    expectHas(r.err, "broken.test.vl: error [9:10]");
    // Every other file still ran.
    expectHas(r.err, "ok   adds");
    expectHas(r.err, "ok   still runs after two traps");
    expectHas(r.err, "6 files · 15 passed · 12 failed · 1 skipped");
  },
});

Deno.test({
  name: "vl-test: -t selects by the scope-qualified name",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(FIXTURES, ["-t", "nested"]);
    expectHas(r.err, "ok   strings > nested > reports its full path");
    // Everything else was filtered out — the files with no surviving test say so
    // rather than silently reporting nothing.
    expectHas(r.err, "no tests");
    if (has(r.err, "ok   adds")) {
      throw new Error(`-t nested should not have run "adds":\n${r.err}`);
    }
  },
});

Deno.test({
  name:
    "vl-test: discovery finds only *.test.vl, and an empty tree is not a failure",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_test_discovery_" });
    try {
      // A plain `.vl` that would FAIL to compile: if discovery picked it up the
      // run would go red, so a green exit is the evidence it was skipped.
      await Deno.writeTextFile(`${dir}/helper.vl`, "let q: string = 5\n");
      await Deno.writeTextFile(`${dir}/notes.txt`, "ignore me\n");
      // `test.vl` alone is NOT a test file — the predicate is the `.test.vl`
      // suffix, dot included.
      await Deno.writeTextFile(`${dir}/test.vl`, "let q: string = 5\n");
      const empty = await runTest(dir);
      if (empty.code !== 0) {
        throw new Error(
          `a tree with no *.test.vl should exit 0, got ${empty.code}:\n${empty.err}`,
        );
      }
      expectHas(empty.err, "no *.test.vl files found");

      // A SKIP_DIRS subtree is not walked, even holding a real test file.
      await Deno.mkdir(`${dir}/node_modules`);
      await Deno.writeTextFile(
        `${dir}/node_modules/skipped.test.vl`,
        'import { expect, it, toEqual } from "std:test"\nit("x", () => { expect(1).toEqual(2) })\n',
      );
      await Deno.writeTextFile(
        `${dir}/real.test.vl`,
        'import { expect, it, toEqual } from "std:test"\nit("x", () => { expect(1).toEqual(1) })\n',
      );
      const r = await runTest(dir);
      if (r.code !== 0) {
        throw new Error(
          `node_modules must not be walked; got ${r.code}:\n${r.err}`,
        );
      }
      expectHas(r.err, "1 file · 1 passed · 0 failed");
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-test: usage errors exit 2 without running anything",
  ignore: !ENABLED,
  fn: async () => {
    const bad = await runTest(FIXTURES, ["--nonsense"]);
    if (bad.code !== 2) {
      throw new Error(
        `an unknown flag should exit 2, got ${bad.code}:\n${bad.err}`,
      );
    }
    expectHas(bad.err, "unknown flag");

    const jobs = await runTest(FIXTURES, ["--jobs", "0"]);
    if (jobs.code !== 2) {
      throw new Error(`--jobs 0 should exit 2, got ${jobs.code}:\n${jobs.err}`);
    }

    const missing = await runTest(`${FIXTURES}/does-not-exist.test.vl`);
    if (missing.code !== 2) {
      throw new Error(
        `a missing named target should exit 2, got ${missing.code}:\n${missing.err}`,
      );
    }
    expectHas(missing.err, "cannot read");
  },
});

/** The `[start_us, end_us]` stamp each file's `phase` carried under `$VL_TEST_TRACE=1`. */
const traceIntervals = (
  stderr: string,
  phase: string,
): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (const line of stderr.split("\n")) {
    const m = line.match(
      /^vl-test-trace (\w+) file=(\d+) start_us=(\d+) end_us=(\d+)$/,
    );
    if (m && m[1] === phase) out.push([Number(m[3]), Number(m[4])]);
  }
  return out;
};

/** The most files in flight at once — a sweep over the interval endpoints. */
const peakConcurrency = (intervals: Array<[number, number]>): number => {
  const events: Array<[number, number]> = [];
  for (const [start, end] of intervals) {
    events.push([start, 1], [end, -1]);
  }
  // An END sorts BEFORE a START at an equal stamp: the intervals are half-open,
  // so a file that finishes exactly as the next begins is serial, not concurrent.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let live = 0;
  let peak = 0;
  for (const [, delta] of events) {
    live += delta;
    if (live > peak) peak = live;
  }
  return peak;
};

// One traced `--jobs 4` run and one `--jobs 1` run of SLOW, made once: the run-phase and
// compile-phase tests below read different stamps from the same two reports.
let slowPair:
  | Promise<{ par: Awaited<ReturnType<typeof runTest>>; ser: Awaited<ReturnType<typeof runTest>> }>
  | undefined;
const tracedSlow = () =>
  slowPair ??= (async () => {
    const par = await runTest(SLOW, ["--jobs", "4"], { VL_TEST_TRACE: "1" });
    const ser = await runTest(SLOW, ["--jobs", "1"], { VL_TEST_TRACE: "1" });
    return { par, ser };
  })();

Deno.test({
  name:
    "vl-test: files run in PARALLEL — the schedule itself, not a wall-clock proxy",
  ignore: !ENABLED,
  fn: async () => {
    // Four files, one ~80 ms test each, stamped per file by the host under
    // `$VL_TEST_TRACE=1` (see `test_trace_stamp`). The assertion is two-sided and
    // reads the SCHEDULE: `--jobs 4` must run all four concurrently, `--jobs 1`
    // must run them one at a time.
    //
    // It reads the schedule and NOT a wall-clock ratio, because this file runs
    // under CI's `deno test --parallel` sweep beside ~1,876 subprocess-spawning
    // cases on 4 vCPUs. A ratio measures scheduling TIMES the box's free CPU, so
    // under that saturation a silent fallback to serial and a merely busy runner
    // are the same reading (~1.0). Overlap has no such ambiguity: contention
    // makes each file take LONGER, which WIDENS the overlap rather than hiding
    // it, so the measurement strengthens as the runner gets busier.
    const { par, ser } = await tracedSlow();

    if (par.code !== 0 || ser.code !== 0) {
      throw new Error(
        `the slow fixtures must all pass:\n${par.err}\n${ser.err}`,
      );
    }
    expectHas(par.err, "4 files · 4 passed · 0 failed");

    const parIntervals = traceIntervals(par.err, "run");
    const serIntervals = traceIntervals(ser.err, "run");
    for (
      const [jobs, got] of [["4", parIntervals], ["1", serIntervals]] as const
    ) {
      if (got.length !== 4) {
        throw new Error(
          `--jobs ${jobs} stamped ${got.length} run intervals, want 4 — ` +
            `is $VL_TEST_TRACE still wired?`,
        );
      }
    }

    const parPeak = peakConcurrency(parIntervals);
    if (parPeak !== 4) {
      throw new Error(
        `--jobs 4 ran at most ${parPeak} file(s) at once, want 4 — ` +
          `the runner is not scheduling files concurrently:\n${par.err}`,
      );
    }

    // The other side of the claim: `--jobs 1` is honoured rather than ignored.
    const serPeak = peakConcurrency(serIntervals);
    if (serPeak !== 1) {
      throw new Error(
        `--jobs 1 ran ${serPeak} files at once, want 1 — serial scheduling is ` +
          `not honoured:\n${ser.err}`,
      );
    }
  },
});

const SHARED = `${ROOT}/tests/fixtures/vl-test-shared`;

/** A report with the scheduling trace taken out — what a user reads. */
const reportOnly = (stderr: string): string =>
  stderr.split("\n").filter((l) => !l.startsWith("vl-test-trace ")).join("\n");

Deno.test({
  name:
    "vl-test: files COMPILE in parallel — each in its own compiler, stamped per file",
  ignore: !ENABLED,
  fn: async () => {
    // SP-041: the compiles used to run one after another inside the one compiler
    // instance, so N files importing one large module paid N full compiles in
    // series. The pool gives each file a fresh compiler instance, and `--jobs 1` is
    // a pool of one, so each file is a compile-cache action under it too. Read off
    // the schedule, as the run-phase test does.
    const { par, ser } = await tracedSlow();
    if (par.code !== 0 || ser.code !== 0) {
      throw new Error(`the slow fixtures must all pass:\n${par.err}\n${ser.err}`);
    }
    const parCompiles = traceIntervals(par.err, "compile");
    if (parCompiles.length !== 4) {
      throw new Error(
        `--jobs 4 stamped ${parCompiles.length} compile intervals, want 4 — ` +
          `did the brain stop handing files to the compile pool?\n${par.err}`,
      );
    }
    // At least two at once, not four: the host also caps the pool by available
    // memory, and a small CI runner may honestly hold fewer than four compilers.
    const peak = peakConcurrency(parCompiles);
    if (peak < 2) {
      throw new Error(
        `--jobs 4 compiled at most ${peak} file(s) at once — the compiles ` +
          `are serial:\n${par.err}`,
      );
    }
    // `--jobs 1` is a pool of one worker: every file stamped, one at a time.
    const serCompiles = traceIntervals(ser.err, "compile");
    if (serCompiles.length !== 4 || peakConcurrency(serCompiles) !== 1) {
      throw new Error(
        `--jobs 1 stamped ${serCompiles.length} compile intervals, at most ` +
          `${peakConcurrency(serCompiles)} at once; want 4, one at a time:\n${ser.err}`,
      );
    }
    if (reportOnly(par.err) !== reportOnly(ser.err)) {
      throw new Error(
        `the pooled and serial reports differ:\n--- jobs 4\n${par.err}\n--- jobs 1\n${ser.err}`,
      );
    }
  },
});

Deno.test({
  name:
    "vl-test: a pooled compile reports EXACTLY what the serial compile does — order, failures, exit",
  ignore: !ENABLED,
  fn: async () => {
    // The mixed set: a file that does not compile, a failing one, a trapping one,
    // skips. Every line of the report — file order, test order, the compile
    // failure's diagnostic and its position — must not depend on which path
    // compiled the files. The serial path is one instance compiling every file, as a
    // host without a pool does; `$VL_FUEL` turns the pool off, and `--jobs 1` is a pool
    // of one, so it is graded against both.
    const par = await runTest(FIXTURES, ["--jobs", "4"], { VL_TEST_TRACE: "1" });
    const ser = await runTest(FIXTURES, ["--jobs", "1"], { VL_FUEL: "1", VL_TEST_TRACE: "1" });
    const one = await runTest(FIXTURES, ["--jobs", "1"], { VL_TEST_TRACE: "1" });
    if (traceIntervals(ser.err, "compile").length !== 0) {
      throw new Error(`under $VL_FUEL the files must compile in one instance:\n${ser.err}`);
    }
    if (reportOnly(one.err) !== reportOnly(ser.err) || one.code !== ser.code) {
      throw new Error(
        `the pool of one and the serial reports differ:\n--- jobs 1\n${one.err}\n--- serial\n${ser.err}`,
      );
    }
    if (par.code !== 1 || ser.code !== 1) {
      throw new Error(`want exit 1 from both, got ${par.code} and ${ser.code}`);
    }
    if (traceIntervals(par.err, "compile").length !== 6) {
      throw new Error(`--jobs 4 did not pool all six files:\n${par.err}`);
    }
    if (reportOnly(par.err) !== reportOnly(ser.err)) {
      throw new Error(
        `the pooled and serial reports differ:\n--- jobs 4\n${par.err}\n--- jobs 1\n${ser.err}`,
      );
    }
    // The order itself, pinned: files sorted, the compile failure in its place.
    const files = lines(reportOnly(ser.err)).filter((l) => l.endsWith(".test.vl"));
    const want = ["broken", "fail", "generic", "pass", "trap", "union"].map(
      (n) => `${FIXTURES}/${n}.test.vl`,
    );
    if (JSON.stringify(files) !== JSON.stringify(want)) {
      throw new Error(
        `file order: want ${want.join(", ")}\ngot ${files.join(", ")}`,
      );
    }
  },
});

Deno.test({
  name:
    "vl-test: a pooled compile runs on the seed's stack — deep nesting compiles, and overflows like the serial path",
  ignore: !ENABLED,
  fn: async () => {
    // A pool worker runs the compiler seed, whose engine sizes its wasm stack for
    // the thread `main` runs on. Too small a native stack under it would ABORT the
    // process where the wasm should trap, so: on the normal stack 8,000 nested blocks
    // (enough to abort a default-stack worker, and cheaper to compile than as many
    // parentheses) compile in a worker, and under `VL_SEED_STACK=default` (the
    // small-stack fallback) pooled and serial both trap into the same banner.
    const dir = await makeTempDir({ prefix: "vl_test_deep_" });
    try {
      const n = 8000;
      await Deno.writeTextFile(
        `${dir}/deep.test.vl`,
        'import { expect, it, toEqual } from "std:test"\n' +
          "function f(): i32 {\n  let acc = 0\n  " +
          "{ acc = acc + 1 ".repeat(n) + "} ".repeat(n) +
          `\n  return acc\n}\nconst x = f() - ${n - 1}\n` +
          'it("deep", () => { expect(x).toEqual(1) })\n',
      );
      await Deno.writeTextFile(
        `${dir}/ok.test.vl`,
        'import { expect, it, toEqual } from "std:test"\n' +
          'it("ok", () => { expect(1).toEqual(1) })\n',
      );
      const big = await runTest(dir, ["--jobs", "2"], { VL_TEST_TRACE: "1" });
      if (big.code !== 0 || traceIntervals(big.err, "compile").length !== 2) {
        throw new Error(
          `the deep file should compile in a pool worker, got ${big.code}:\n${big.err}`,
        );
      }
      const small = { VL_SEED_STACK: "default" };
      const par = await runTest(dir, ["--jobs", "2"], small);
      const ser = await runTest(dir, ["--jobs", "1"], small);
      const head = (s: string) => s.split("\n")[0];
      for (const [jobs, r] of [["2", par], ["1", ser]] as const) {
        if (r.code !== 70 || !head(r.err).includes("deep.test.vl")) {
          throw new Error(
            `--jobs ${jobs}: want exit 70 and a banner naming deep.test.vl, ` +
              `got ${r.code}:\n${r.err}`,
          );
        }
      }
      if (head(par.err) !== head(ser.err)) {
        throw new Error(
          `pooled and serial banners differ:\n${head(par.err)}\n${head(ser.err)}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "vl-test: two files importing one stateful module each see it FRESH, pooled or serial",
  ignore: !ENABLED,
  fn: async () => {
    // Per-file isolation of a SHARED module's top-level state: each test file is
    // its own program, so `counter.vl`'s `count` starts at 0 for each. A later
    // change that compiles a shared module once per run has to keep this green.
    for (const jobs of ["4", "1"]) {
      const r = await runTest(SHARED, ["--jobs", jobs]);
      if (r.code !== 0) {
        throw new Error(
          `--jobs ${jobs}: want exit 0, got ${r.code}:\n${r.err}`,
        );
      }
      const got = lines(r.err).map((l) => l.trim());
      const want = [
        `${SHARED}/a.test.vl`,
        "ok   a sees the shared module fresh",
        "ok   a keeps its own state across its tests",
        `${SHARED}/b.test.vl`,
        "ok   b sees the shared module fresh",
        "ok   b keeps its own state across its tests",
        "2 files · 4 passed · 0 failed",
      ];
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        throw new Error(
          `--jobs ${jobs}: want\n${want.join("\n")}\ngot\n${got.join("\n")}`,
        );
      }
    }
  },
});

/** Each pool phase's worker count, from the `vl-test-trace workers` lines. */
const traceWorkers = (stderr: string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const line of stderr.split("\n")) {
    const m = line.match(/^vl-test-trace workers phase=(\w+) n=(\d+)$/);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
};

Deno.test({
  name: "vl-test: $VL_JOBS sets the worker count when --jobs is absent, and --jobs wins",
  ignore: !ENABLED,
  fn: async () => {
    const env = { VL_TEST_TRACE: "1" };
    const one = await runTest(SHARED, [], { ...env, VL_JOBS: "1" });
    const w1 = traceWorkers(one.err);
    if (one.code !== 0 || w1.collect !== 1 || w1.run !== 1 || w1.compile !== 1) {
      throw new Error(`VL_JOBS=1: want 1 worker per phase, got ${JSON.stringify(w1)}\n${one.err}`);
    }
    if (peakConcurrency(traceIntervals(one.err, "run")) !== 1) {
      throw new Error(`VL_JOBS=1: want disjoint run intervals\n${one.err}`);
    }
    const flag = await runTest(SHARED, ["--jobs", "2"], { ...env, VL_JOBS: "1" });
    const w2 = traceWorkers(flag.err);
    if (w2.run !== 2 || w2.collect !== 2) {
      throw new Error(`--jobs 2 over VL_JOBS=1: want 2, got ${JSON.stringify(w2)}`);
    }
    // An invalid value warns once and falls back to the default (one per core).
    for (const bad of ["0", "-3", "four"]) {
      const r = await runTest(SHARED, [], { ...env, VL_JOBS: bad });
      const warns = r.err.split("\n").filter((l) => l.startsWith("vl: ignoring VL_JOBS="));
      if (r.code !== 0 || warns.length !== 1) {
        throw new Error(`VL_JOBS=${bad}: want one warning and a passing run, got:\n${r.err}`);
      }
      if (!(traceWorkers(r.err).run >= 1)) {
        throw new Error(`VL_JOBS=${bad}: want a worker count, got:\n${r.err}`);
      }
    }
  },
});

Deno.test({
  name: "vl-test: toBeCloseTo is jest's tolerance over every numeric receiver",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${ROOT}/tests/fixtures/vl-test-close`);
    if (r.code !== 1) throw new Error(`want the two failing cases red, got ${r.code}:\n${r.err}`);
    expectHas(r.err, "1 file · 8 passed · 2 failed");
    expectHas(r.err, "expected 1.001 to be close to 1 to 3 digits");
    expectHas(r.err, 'expected "1" to be close to 1 to 2 digits');
  },
});

Deno.test({
  name: "vl-test: toBeNear takes an absolute tolerance, inclusive at the bound",
  ignore: !ENABLED,
  fn: async () => {
    const r = await runTest(`${ROOT}/tests/fixtures/vl-test-near`);
    if (r.code !== 1) throw new Error(`want the two failing cases red, got ${r.code}:\n${r.err}`);
    expectHas(r.err, "1 file · 8 passed · 2 failed");
    expectHas(r.err, "expected 1.004 to be near 1 within 0.001 (differs by 0.00");
    expectHas(r.err, 'expected "1" to be near 1 within 0.5');
  },
});

Deno.test({
  name: "vl-test: an f64 renders in its message; --show-output shows a passing test's output",
  ignore: !ENABLED,
  fn: async () => {
    // diderven DV-902 and DV-903, over one fixture with a printing pass and an f64 failure.
    const fixture = `${ROOT}/tests/fixtures/vl-test-output`;
    const quiet = await runTest(fixture);
    const shown = await runTest(fixture, ["--show-output"]);
    for (const r of [quiet, shown]) {
      if (r.code !== 1) throw new Error(`want the f64 case red, got ${r.code}:\n${r.err}`);
      expectHas(r.err, "expected 0.5 to equal 1.25");
    }
    // Neither a passing test's output (hidden by default) nor the f64 operands (the
    // old `<f64>` fallback echoed them) reach the default report.
    if (quiet.err.includes("--- captured output ---")) {
      throw new Error(`want no captured-output block without the flag:\n${quiet.err}`);
    }
    const ls = lines(shown.err);
    const at = ls.findIndex((l) => l.includes("ok   prints along the way"));
    if (
      at < 0 || !ls[at + 1]?.includes("--- captured output ---") ||
      !ls[at + 2]?.includes("printed by a passing test")
    ) {
      throw new Error(`want the output block under its ok line:\n${shown.err}`);
    }
  },
});

const ONCE = `${ROOT}/tests/fixtures/vl-test-once`;

Deno.test({
  name: "vl-test: a file's top level runs once — the run reuses collection's instance",
  ignore: !ENABLED,
  fn: async () => {
    // heregeat: collection instantiated each file and the run instantiated it again,
    // so top-level setup was paid twice. The fixture's top level appends one line to
    // a log per run, and `-t` selecting none of its tests must not add a second.
    const dir = await Deno.makeTempDir({ prefix: "vl-test-once-" });
    try {
      const log = `${dir}/log`;
      const r = await runTest(ONCE, [], { VL_TOP_LOG: log });
      if (r.code !== 0) throw new Error(`want both tests green, got ${r.code}:\n${r.err}`);
      expectHas(r.err, "1 file · 2 passed · 0 failed");
      const got = await Deno.readTextFile(log);
      if (got !== "top\n") {
        throw new Error(`want the top level run once, got the log ${JSON.stringify(got)}`);
      }
      await Deno.remove(log);
      const none = await runTest(ONCE, ["-t", "no such test"], { VL_TOP_LOG: log });
      const ran = await Deno.readTextFile(log);
      if (ran !== "top\n") {
        throw new Error(
          `-t selecting nothing: want one top-level run, got ${JSON.stringify(ran)}\n${none.err}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

const TOPLEVEL = `${ROOT}/tests/fixtures/vl-test-toplevel`;

Deno.test({
  name:
    "vl-test: a top level's output is the file's own block, shown as a test's would be",
  ignore: !ENABLED,
  fn: async () => {
    // #1346: collection ran the top level with the sink closed, so what it printed was lost.
    const quiet = await runTest(TOPLEVEL);
    if (quiet.code !== 1) {
      throw new Error(
        `want the failing file red, got ${quiet.code}:\n${quiet.err}`,
      );
    }
    const ls = lines(quiet.err);
    const at = ls.findIndex((l) => l.endsWith("fails.test.vl"));
    if (
      at < 0 || !ls[at + 1]?.includes("--- top-level output ---") ||
      !ls[at + 2]?.includes("top level of fails") ||
      !ls[at + 3]?.includes("ok   passes and prints")
    ) {
      throw new Error(
        `want the block under the failing file's header:\n${quiet.err}`,
      );
    }
    // A file with no failure keeps its top level quiet, as a passing test does.
    if (quiet.err.includes("top level of passes")) {
      throw new Error(
        `want no block for the passing file without --show-output:\n${quiet.err}`,
      );
    }
    const shown = await runTest(TOPLEVEL, ["--show-output"]);
    expectHas(shown.err, "top level of passes");
    const parsed = parseTestReport(shown.err);
    const files = parsed.topLevelOutputs.map((
      t,
    ) => [t.file?.split("/").pop(), t.output]);
    if (
      JSON.stringify(files) !==
        JSON.stringify([["fails.test.vl", "top level of fails"], [
          "passes.test.vl",
          "top level of passes",
        ]])
    ) {
      throw new Error(
        `want both blocks parsed to their files, got ${JSON.stringify(files)}`,
      );
    }
    // A passing test's `--show-output` block is unclassified already; the top-level lines are not.
    if (parsed.unmatched.some((l) => l.includes("top level of"))) {
      throw new Error(
        `want the top-level lines classified, got ${JSON.stringify(parsed.unmatched)}`,
      );
    }
  },
});

Deno.test({
  name:
    "vl-test: --json writes one document to stdout, every test's output included",
  ignore: !ENABLED,
  fn: async () => {
    // #1347 item 3.
    const r = await runTest(TOPLEVEL, ["--json"]);
    if (r.code !== 1) {
      throw new Error(
        `want exit 1 for the failing test, got ${r.code}:\n${r.err}`,
      );
    }
    if (r.err.trim() !== "") {
      throw new Error(`want no text report on stderr, got:\n${r.err}`);
    }
    const doc = JSON.parse(r.out);
    const got = JSON.stringify([
      doc.passed,
      doc.failed,
      doc.skipped,
      doc.files.map((
        f: {
          path: string;
          error: unknown;
          output: string;
          tests: Array<Record<string, string>>;
        },
      ) => [
        f.path.split("/").pop(),
        f.error,
        f.output,
        f.tests.map((t) => [t.name, t.status, t.output]),
      ]),
    ]);
    const want = JSON.stringify([2, 1, 0, [
      ["fails.test.vl", null, "top level of fails\n", [
        ["passes and prints", "passed", "from the passing test\n"],
        ["fails and prints", "failed", "from the failing test\n"],
      ]],
      ["passes.test.vl", null, "top level of passes\n", [[
        "only passes",
        "passed",
        "",
      ]]],
    ]]);
    if (got !== want) throw new Error(`want ${want}\ngot  ${got}`);
    if (!doc.files[0].tests[1].message.includes("expected 1 to equal 2")) {
      throw new Error(
        `want the failure message, got ${
          JSON.stringify(doc.files[0].tests[1])
        }`,
      );
    }
  },
});

Deno.test({
  name:
    "vl-test: --no-capture streams output under === RUN lines, one test at a time",
  ignore: !ENABLED,
  fn: async () => {
    // #1347 item 2. Collection runs every top level before the first test, and a trap in
    // a file's last test re-instantiates nothing.
    const r = await runTest(TOPLEVEL, ["--no-capture"]);
    if (r.code !== 1) {
      throw new Error(
        `want exit 1 for the failing test, got ${r.code}:\n${r.err}`,
      );
    }
    const got = lines(r.out).map((l) =>
      l.replace(/\S*\/(\w+\.test\.vl)/, "$1")
    );
    const want = [
      "=== RUN  fails.test.vl (top level)",
      "top level of fails",
      "=== RUN  passes.test.vl (top level)",
      "top level of passes",
      "=== RUN  fails.test.vl: passes and prints",
      "from the passing test",
      "=== RUN  fails.test.vl: fails and prints",
      "from the failing test",
      "=== RUN  passes.test.vl: only passes",
    ];
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      throw new Error(
        `want ${JSON.stringify(want, null, 1)}\ngot  ${
          JSON.stringify(got, null, 1)
        }`,
      );
    }
    // The report still lands on stderr, and its captured blocks are empty: nothing was kept.
    expectHas(r.err, "2 files · 2 passed · 1 failed");
    if (r.err.includes("--- captured output ---")) {
      throw new Error(`want no captured block under --no-capture:\n${r.err}`);
    }
    for (
      const [args, needle] of [
        [["--jobs", "2"], "it takes no --jobs above 1"],
        [["--json"], "which --json writes its report to"],
      ] as const
    ) {
      const bad = await runTest(TOPLEVEL, ["--no-capture", ...args]);
      if (bad.code !== 2) {
        throw new Error(`want a usage error for ${args}, got ${bad.code}`);
      }
      expectHas(bad.err, needle);
    }
  },
});
