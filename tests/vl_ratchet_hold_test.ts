// THE OWNER-FACING READING: `compiler/emit_mono.vl` opened in the editor.
//
// Every `kind-ladder-incomplete`, `sentinel-index-unguarded` and
// `arena-scan-outside-pass` finding in that file is debt the committed ratchets already
// hold at or above the file's count, so the editor must publish none of them. This
// drives the REAL lint over the REAL file against the REAL baselines, so the number
// cannot be asserted from a recording.
//
// Seed-backed, and named `vl_*` so ci-native's glob runs it (see
// tests/node/meta/ci_seed_coverage.ts).

import { loadWasmChecker } from "../lsp/src/wasmCheckerNode.ts";
import { applyRatchetHold, invalidateRatchetBaselines } from "../lsp/src/ratchetHold.ts";
import { COMPILER, ROOT, exists } from "./support/tree.ts";

const ENABLED = exists(COMPILER);
if (!ENABLED) {
  console.warn("[vl-ratchet-hold] skipped — no build/vl-compiler.wasm.");
}

const logs: string[] = [];
const TARGET = `${ROOT}/compiler/emit_mono.vl`;
// checkout-root-relative — the spelling `lint()`'s `path` argument wants, and the
// spelling `scaIsCompiler` (compiler/lint.vl) prefix-matches.
const REL = "compiler/emit_mono.vl";
const HELD_CODES = [
  "kind-ladder-incomplete",
  "sentinel-index-unguarded",
  "arena-scan-outside-pass",
];

/** Sibling modules off disk, the role the editor's workspace reader plays. */
const diskReader = (key: string): string | undefined => {
  try {
    return Deno.readTextFileSync(key);
  } catch {
    return undefined;
  }
};

/** The file's lint findings for the ratcheted codes, before any hold. Staged with
 * its real path and inside its module graph, the way the editor does (`server.ts`'s
 * `lintPathFor` + `lintInGraph`) — every one of `HELD_CODES` grades `compiler/` alone
 * (docs/internals/lint-rule-scope.md), and `sentinel-index-unguarded` reads the map
 * globals the file imports. */
const lintFindings = async (src: string) => {
  const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
  return await checker.lintInGraph(src, REL, TARGET, diskReader);
};
const rawFindings = async () => {
  const src = Deno.readTextFileSync(TARGET);
  return { src, diags: await lintFindings(src) };
};

Deno.test({
  name: "ratchet-hold: emit_mono.vl's ratcheted findings all sit at or under baseline",
  ignore: !ENABLED,
  fn: async () => {
    invalidateRatchetBaselines();
    const { diags } = await rawFindings();
    const held = diags.filter((d) => HELD_CODES.includes(String(d.code)));
    // Non-vacuity only: paying the ratchets moves findings out, so no size floor.
    if (held.length === 0) {
      throw new Error(
        `the premise of this test is that the file carries a held backlog; ` +
          `got only ${held.length} findings for ${HELD_CODES.join(", ")}`,
      );
    }
    const out = applyRatchetHold(diags, TARGET, ROOT, false);
    const stillHeld = out.filter((d) => HELD_CODES.includes(String(d.code)));
    if (stillHeld.length !== 0) {
      throw new Error(
        `want 0 ratcheted findings published for emit_mono.vl, got ${stillHeld.length}: ` +
          JSON.stringify(stillHeld.slice(0, 3).map((d) => d.message)),
      );
    }
  },
});

// The control for the graph staging above: check_relate_core.vl (carved out of typecheck.vl)
// reads map globals it imports (`fnDeclIx` from check_write_scan.vl), which one file's text
// cannot tell from a list, and hands ladder defaults to functions it imports, which one
// file's text cannot tell from an undeclared call. Without the graph both are hits the CLI's
// graph lint, and so the baseline, never counts.
const CONTROL_REL = "compiler/check_relate_core.vl";
const CONTROL = `${ROOT}/${CONTROL_REL}`;
Deno.test({
  name: "ratchet-hold: the editor reads an imported map global and function the way the CLI does",
  ignore: !ENABLED,
  fn: async () => {
    const src = Deno.readTextFileSync(CONTROL);
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    const aloneDs = checker.lint(src, CONTROL_REL);
    const graphDs = await checker.lintInGraph(src, CONTROL_REL, CONTROL, diskReader);
    for (const code of ["sentinel-index-unguarded", "kind-ladder-incomplete"]) {
      const count = (ds: { code?: unknown }[]) => ds.filter((d) => d.code === code).length;
      const alone = count(aloneDs);
      const inGraph = count(graphDs);
      if (inGraph >= alone) {
        throw new Error(
          `want fewer ${code} hits inside the module graph than alone; ` +
            `alone ${alone}, in graph ${inGraph}`,
        );
      }
    }
  },
});

Deno.test({
  name: "ratchet-hold: showHeld brings the same backlog back as greyed hints",
  ignore: !ENABLED,
  fn: async () => {
    invalidateRatchetBaselines();
    const { diags } = await rawFindings();
    const held = diags.filter((d) => HELD_CODES.includes(String(d.code)));
    const out = applyRatchetHold(diags, TARGET, ROOT, true);
    const shown = out.filter((d) => HELD_CODES.includes(String(d.code)));
    if (shown.length !== held.length) {
      throw new Error(
        `showHeld: want all ${held.length} back, got ${shown.length}`,
      );
    }
    const loud = shown.filter((d) => d.severity !== "hint");
    if (loud.length !== 0) {
      throw new Error(`showHeld: ${loud.length} came back louder than a hint`);
    }
  },
});

Deno.test({
  name: "ratchet-hold: ONE added ladder makes every kind-ladder finding loud",
  ignore: !ENABLED,
  fn: async () => {
    invalidateRatchetBaselines();
    const { src, diags } = await rawFindings();
    const before = diags.filter((d) => d.code === "kind-ladder-incomplete").length;

    // A two-arm ladder over a closed set with no default — the shape the rule names —
    // appended to the file's own text. It is the file's CONTENT that is graded, so
    // the buffer need never be written to disk.
    const added = src + [
      "",
      "function heldRatchetProbe(n: i32) {",
      "  const x = P.nodes[n]",
      "  if x is Ident { return 1 }",
      "  else if x is NumLit { return 2 }",
      "  0",
      "}",
      "",
    ].join("\n");
    const after = await lintFindings(added);
    const ladders = after.filter((d) => d.code === "kind-ladder-incomplete");
    if (ladders.length !== before + 1) {
      throw new Error(
        `the probe must add exactly one ladder: ${before} -> ${ladders.length}`,
      );
    }

    const out = applyRatchetHold(after, TARGET, ROOT, false);
    const published = out.filter((d) => d.code === "kind-ladder-incomplete");
    if (published.length !== before + 1) {
      throw new Error(
        `over baseline: want all ${before + 1} published, got ${published.length}`,
      );
    }
    for (const d of published) {
      if (d.severity !== "warning") {
        throw new Error(`want severity warning, got ${d.severity}`);
      }
      if (!d.message.startsWith("+1 over baseline: ")) {
        throw new Error(`want the "+1 over baseline: " prefix, got ${d.message}`);
      }
    }
    // The file's OTHER ratcheted codes did not move, so they stay held.
    const others = out.filter((d) =>
      d.code === "sentinel-index-unguarded" || d.code === "arena-scan-outside-pass"
    );
    if (others.length !== 0) {
      throw new Error(
        `adding a ladder must not unhold the other codes, got ${others.length}`,
      );
    }
    await Promise.resolve();
  },
});

// ── prefer-interpolation / compiler-no-interpolation: the path threaded THROUGH ──
//
// The critical half of this fix: `scaPath` (compiler/lint.vl) is set from the
// path a CALLER stages, and the LSP's `lint()` never staged one at all before
// this PR — so `scaIsCompiler("")` was always false and the CLI's `compiler/`
// exclusion never reached the editor. Once the interp-budget baseline's
// `compiler/` rows were removed (they "no longer count" — CLAUDE.md, "After
// editing compiler/*.vl"), `applyRatchetHold` had nothing left to hold
// typecheck.vl's ~150 real findings against, and every one would have
// published loud. `lint()` now takes the document's path and stages it
// (`lintPathReset`/`Push`/`Commit`, wired from `server.ts`'s `lintPathFor`)
// before the pass runs. These pin both halves against the REAL wasm checker on
// REAL and PLANTED sources, not a recording.

// The interpolation pair reads a file that builds its messages by concatenation, which
// typecheck.vl stopped doing once the per-kind checkers were carved out of it.
const INTERP_REL = "compiler/check_calls.vl";
const INTERP = `${ROOT}/${INTERP_REL}`;

Deno.test({
  name: "ratchet-hold: prefer-interpolation is EXCLUDED (not merely held) for a compiler/ file once its path is staged",
  ignore: !ENABLED,
  fn: async () => {
    invalidateRatchetBaselines();
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    const src = Deno.readTextFileSync(INTERP);
    const diags = await checker.lintInGraph(src, INTERP_REL, INTERP, diskReader); // staged, like the editor
    const found = diags.filter((d) => d.code === "prefer-interpolation");
    if (found.length !== 0) {
      throw new Error(
        `want 0 raw prefer-interpolation findings for ${INTERP_REL} — the exclusion, not ` +
          `a hold — got ${found.length}: ${JSON.stringify(found.slice(0, 3))}`,
      );
    }
    // Nothing for applyRatchetHold to filter — the interp-budget baseline's
    // compiler/ rows staying gone (316 -> 45) is safe BECAUSE the exclusion holds.
    const out = applyRatchetHold(diags, INTERP, ROOT, false);
    const published = out.filter((d) => d.code === "prefer-interpolation");
    if (published.length !== 0) {
      throw new Error(`want 0 published, got ${published.length}`);
    }
  },
});

Deno.test({
  name: "ratchet-hold: WITHOUT a staged path the exclusion does not apply — the control the regression hid behind",
  ignore: !ENABLED,
  fn: () => {
    invalidateRatchetBaselines();
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    const src = Deno.readTextFileSync(INTERP);
    const diags = checker.lint(src); // no second argument — the pre-fix call shape
    const found = diags.filter((d) => d.code === "prefer-interpolation").length;
    // Non-vacuity only: carves move findings between files, so no size floor.
    if (found === 0) {
      throw new Error(
        `the scoping fix's premise is that ${INTERP_REL} carries an unscoped ` +
          `prefer-interpolation count when no path is staged; got only ${found}`,
      );
    }
  },
});

Deno.test({
  name: "ratchet-hold: compiler-no-interpolation fires in the editor for a planted interpolation under compiler/, and nowhere else",
  ignore: !ENABLED,
  fn: () => {
    invalidateRatchetBaselines();
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    // Real interpolation (`\{x}`), not a `+` chain — this is the OTHER rule, the
    // hard refusal, not the advisory one asserted above.
    const planted = 'export function f(x: i32): string {\n  return "n=\\{x}"\n}\n';

    const under = checker.lint(planted, "compiler/probe.vl");
    const forbidden = under.filter((d) => d.code === "compiler-no-interpolation");
    if (forbidden.length !== 1 || forbidden[0].range.start.line !== 1) {
      throw new Error(
        `want one compiler-no-interpolation finding at line 2 (0-based line 1), ` +
          `got ${JSON.stringify(forbidden)}`,
      );
    }

    const elsewhere = checker.lint(planted, "src/probe.vl");
    const there = elsewhere.filter((d) => d.code === "compiler-no-interpolation");
    if (there.length !== 0) {
      throw new Error(
        `compiler-no-interpolation fired outside compiler/: ${JSON.stringify(there)}`,
      );
    }
  },
});
