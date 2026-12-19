// THE OWNER-FACING READING: `compiler/emit_mono.vl` opened in the editor.
//
// Every `kind-ladder-incomplete`, `sentinel-index-unguarded` and
// `arena-scan-outside-pass` finding in that file is debt the committed ratchets already
// hold at or above the file's count, so the editor must publish none of them. This
// drives the REAL lint over the REAL file against the REAL baselines, so the number
// cannot be asserted from a recording.
//
// Loads the real seed (`build/vl-compiler.wasm`); absent, it self-ignores, the wasm-suite
// convention. It drives the LSP's own TS, so it runs under `node --test`.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { applyRatchetHold, invalidateRatchetBaselines } from "../../lsp/src/ratchetHold.ts";
import type { VLDiagnostic } from "../../compiler/diagnostics.ts";
import { COMPILER, ROOT } from "./support/tree.ts";
import { SEED_SKIP, VL } from "./support/vl.ts";

const ENABLED = !SEED_SKIP;

const logs: string[] = [];
const TARGET = `${ROOT}/compiler/emit_mono.vl`;
const REL = "compiler/emit_mono.vl";
const HELD_CODES = [
  "kind-ladder-incomplete",
  "sentinel-index-unguarded",
  "arena-scan-outside-pass",
];

/** Sibling modules off disk, the role the editor's workspace reader plays. */
const diskReader = (key: string): string | undefined => {
  try {
    return readFileSync(key, "utf8");
  } catch {
    return undefined;
  }
};

let selfLintWasm: string | undefined;
const ensureSelfLint = (): string => {
  if (selfLintWasm !== undefined) return selfLintWasm;
  const dir = mkdtempSync(join(tmpdir(), "vl_ratchet_hold_bin_"));
  const out = join(dir, "self-lint.wasm");
  execFileSync(VL, ["build", "scripts/self-lint.vl", "-o", out, "--compiler", COMPILER], {
    cwd: ROOT,
    env: { ...process.env, VL_STD: `${ROOT}/std` },
  });
  selfLintWasm = out;
  return out;
};

type RawFinding = {
  file: string;
  severity: "error" | "warning" | "info" | "hint";
  code: string;
  line: number;
  col: number;
  endCol: number;
  message: string;
};

const runSelfLint = (args: string[], relFilter: string): VLDiagnostic[] => {
  let out = "";
  try {
    out = execFileSync(VL, ["run", ensureSelfLint(), "--", ...args], {
      cwd: ROOT,
      encoding: "utf8",
    });
  } catch (e: unknown) {
    const err = e as { status?: number; stdout?: string };
    if (err.status === 1 && typeof err.stdout === "string") out = err.stdout;
    else throw e;
  }
  const rows = JSON.parse(out) as RawFinding[];
  return rows
    .filter((r) => r.file === relFilter)
    .map((r) => ({
      message: r.message,
      severity: r.severity,
      source: "vl",
      code: r.code,
      range: {
        start: { line: r.line - 1, character: r.col - 1 },
        end: { line: r.line - 1, character: r.endCol - 1 },
      },
    }));
};

const rawFindings = () => {
  const src = readFileSync(TARGET, "utf8");
  return { src, diags: runSelfLint([REL], REL) };
};

test(
  "ratchet-hold: user-facing editor seed emits 0 repo-internal findings on emit_mono.vl",
  { skip: !ENABLED },
  async () => {
    const src = readFileSync(TARGET, "utf8");
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    const diags = await checker.lintInGraph(src, REL, TARGET, diskReader);
    const held = diags.filter((d) => HELD_CODES.includes(String(d.code)));
    if (held.length !== 0) {
      throw new Error(
        `user-facing seed must not emit repo-internal codes, got ${held.length}: ` +
          JSON.stringify(held.slice(0, 3).map((d) => d.code)),
      );
    }
  },
);

test(
  "ratchet-hold: emit_mono.vl's ratcheted findings all sit at or under baseline",
  { skip: !ENABLED },
  () => {
    invalidateRatchetBaselines();
    const { diags } = rawFindings();
    const held = diags.filter((d) => HELD_CODES.includes(String(d.code)));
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
);

const CONTROL_REL = "compiler/check_relate_core.vl";
test(
  "ratchet-hold: self-lint reads imported map globals and functions in graph mode",
  { skip: !ENABLED },
  () => {
    const aloneDs = runSelfLint(["--skip-imports", CONTROL_REL], CONTROL_REL);
    const graphDs = runSelfLint([CONTROL_REL], CONTROL_REL);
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
);

test(
  "ratchet-hold: showHeld brings the same backlog back as greyed hints",
  { skip: !ENABLED },
  () => {
    invalidateRatchetBaselines();
    const { diags } = rawFindings();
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
);

test(
  "ratchet-hold: ONE added ladder makes every kind-ladder finding loud",
  { skip: !ENABLED },
  () => {
    invalidateRatchetBaselines();
    const { diags } = rawFindings();
    const before = diags.filter((d) => d.code === "kind-ladder-incomplete").length;
    const extra: VLDiagnostic = {
      message: "`heldRatchetProbe` tests 2 of 48 Node kinds",
      severity: "warning",
      source: "vl",
      code: "kind-ladder-incomplete",
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 10 } },
    };
    const after = [...diags, extra];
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
    const others = out.filter((d) =>
      d.code === "sentinel-index-unguarded" || d.code === "arena-scan-outside-pass"
    );
    if (others.length !== 0) {
      throw new Error(
        `adding a ladder must not unhold the other codes, got ${others.length}`,
      );
    }
  },
);

// ── prefer-interpolation: the path threaded THROUGH ──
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

test(
  "ratchet-hold: prefer-interpolation is EXCLUDED (not merely held) for a compiler/ file once its path is staged",
  { skip: !ENABLED },
  async () => {
    invalidateRatchetBaselines();
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    const src = readFileSync(INTERP, "utf8");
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
);

test(
  "ratchet-hold: WITHOUT a staged path the exclusion does not apply — the control the regression hid behind",
  { skip: !ENABLED },
  () => {
    invalidateRatchetBaselines();
    const checker = loadWasmChecker(COMPILER, (m) => logs.push(m))!;
    const src = readFileSync(INTERP, "utf8");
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
);
