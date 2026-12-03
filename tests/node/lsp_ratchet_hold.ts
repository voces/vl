// THE EDITOR'S HALF OF THE PER-FILE RATCHETS (`lsp/src/ratchetHold.ts`).
//
// The gate's rule is that a file's count for a ratcheted code may only FALL. The
// editor published every finding regardless, so `compiler/typecheck.vl` opened with
// 213 Problems no gate asks anyone to fix. These tests pin the two rules to one: at or
// below its baseline a file publishes nothing for that code; above it, EVERY one of
// that code's findings publishes as a warning saying how far over the file is.
//
// No seed: `applyRatchetHold` is a pure re-grade of a diagnostic list against a
// baseline JSON, so this needs neither the seed nor the binary; it runs in
// `npm run test:node` with the other `node --test` files.

import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "./support/vl.ts";
import {
  applyRatchetHold,
  invalidateRatchetBaselines,
  RATCHET_CODES,
  workspaceRelative,
} from "../../lsp/src/ratchetHold.ts";
import type { VLDiagnostic } from "../../compiler/diagnostics.ts";

const diag = (code: string, line: number): VLDiagnostic => ({
  message: `${code} at ${line}`,
  severity: "warning",
  source: "vital",
  code,
  range: {
    start: { line, character: 2 },
    end: { line, character: 9 },
  },
});

/** A workspace holding one baseline file, written from `files`. */
const workspace = async (
  baseline: string,
  files: Record<string, Record<string, number>>,
): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "vl_ratchet_hold_"));
  await mkdir(`${dir}/scripts`, { recursive: true });
  await mkdir(`${dir}/compiler`, { recursive: true });
  await writeFile(
    `${dir}/${baseline}`,
    JSON.stringify({ total: {}, files }, null, 0),
  );
  invalidateRatchetBaselines();
  return dir;
};

const LADDER = "scripts/ladder-budget-baseline.json";
const CODE = "kind-ladder-incomplete";

test("ratchet-hold: a file AT its baseline publishes nothing for that code", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3, "kind-ladder-split": 0 },
  });
  const diags = [diag(CODE, 1), diag(CODE, 2), diag(CODE, 3)];
  const out = applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false);
  if (out.length !== 0) {
    throw new Error(
      `held file: want 0 published, got ${out.length}: ` +
        JSON.stringify(out.map((d) => d.message)),
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: BELOW the baseline is held too", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const out = applyRatchetHold(
    [diag(CODE, 1)],
    `${dir}/compiler/x.vl`,
    dir,
    false,
  );
  if (out.length !== 0) {
    throw new Error(`below baseline: want 0 published, got ${out.length}`);
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: ONE over the baseline publishes ALL of them, prefixed", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const diags = [diag(CODE, 1), diag(CODE, 2), diag(CODE, 3), diag(CODE, 4)];
  const out = applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false);
  if (out.length !== 4) {
    throw new Error(`over baseline: want all 4 published, got ${out.length}`);
  }
  for (const d of out) {
    if (d.severity !== "warning") {
      throw new Error(`over baseline: want severity warning, got ${d.severity}`);
    }
    if (!d.message.startsWith("+1 over baseline: ")) {
      throw new Error(`over baseline: want the "+1 over baseline: " prefix, got ${d.message}`);
    }
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: the excess is the file's, not the finding's", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 1 },
  });
  const out = applyRatchetHold(
    [diag(CODE, 1), diag(CODE, 2), diag(CODE, 3)],
    `${dir}/compiler/x.vl`,
    dir,
    false,
  );
  if (!out.every((d) => d.message.startsWith("+2 over baseline: "))) {
    throw new Error(
      `want every message prefixed "+2 over baseline: ", got ` +
        JSON.stringify(out.map((d) => d.message)),
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a file with NO baseline row has baseline 0", async () => {
  const dir = await workspace(LADDER, {
    "compiler/other.vl": { "kind-ladder-incomplete": 40 },
  });
  const out = applyRatchetHold(
    [diag(CODE, 7)],
    `${dir}/compiler/fresh.vl`,
    dir,
    false,
  );
  if (out.length !== 1 || !out[0].message.startsWith("+1 over baseline: ")) {
    throw new Error(
      `a new file's first finding must be loud, got ${JSON.stringify(out)}`,
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: showHeld turns a held finding into a greyed hint", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const diags = [diag(CODE, 1), diag(CODE, 2)];
  const out = applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, true);
  if (out.length !== 2) {
    throw new Error(`showHeld: want 2 published, got ${out.length}`);
  }
  for (const d of out) {
    if (d.severity !== "hint") {
      throw new Error(`showHeld: want severity hint, got ${d.severity}`);
    }
    if (d.tags?.[0] !== "unnecessary") {
      throw new Error(`showHeld: want the unnecessary tag, got ${JSON.stringify(d.tags)}`);
    }
    if (d.message.includes("over baseline")) {
      throw new Error(`showHeld: a held finding must not carry the excess prefix: ${d.message}`);
    }
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a NON-ratcheted code is untouched, held or not", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const other = diag("unused-variable", 9);
  const out = applyRatchetHold(
    [diag(CODE, 1), other],
    `${dir}/compiler/x.vl`,
    dir,
    false,
  );
  if (out.length !== 1 || out[0].message !== other.message) {
    throw new Error(
      `an unratcheted code must pass through unchanged, got ${JSON.stringify(out)}`,
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a workspace with NO baselines is untouched", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vl_ratchet_none_"));
  invalidateRatchetBaselines();
  const diags = [diag(CODE, 1), diag(CODE, 2)];
  const out = applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false);
  if (out.length !== 2) {
    throw new Error(
      `a workspace that is not this repo must see today's behaviour, got ${out.length}`,
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a code is not held OUTSIDE the trees its ratchet walks", async () => {
  // the comment baseline names `compiler/` only; a std comment is graded by
  // `std-comment-audience`, which has no baseline. So a std file's comment findings
  // must publish as they always did, not as "+N over baseline".
  const dir = await workspace("scripts/comment-budget-baseline.json", {});
  await mkdir(`${dir}/std`, { recursive: true });
  const out = applyRatchetHold(
    [diag("comment-shouting", 1)],
    `${dir}/std/fmt.vl`,
    dir,
    false,
  );
  if (out.length !== 1 || out[0].message.includes("over baseline")) {
    throw new Error(
      `out of tree: want the finding unchanged, got ${JSON.stringify(out)}`,
    );
  }
  // The same finding IN `compiler/` is over a zero baseline and so is loud.
  const inTree = applyRatchetHold(
    [diag("comment-shouting", 1)],
    `${dir}/compiler/lint.vl`,
    dir,
    false,
  );
  if (inTree.length !== 1 || !inTree[0].message.startsWith("+1 over baseline: ")) {
    throw new Error(
      `in tree: want it loud over a zero baseline, got ${JSON.stringify(inTree)}`,
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: prefer-interpolation is held in the repo's trees and nowhere else", async () => {
  // The compiler's standing `+` chains are baselined by `vl check --budget` over
  // compiler/, std/ and scripts/. Held there; a new chain in a held file is loud; and a
  // consumer's own file — any other tree — sees every suggestion, unchanged.
  const INTERP = "prefer-interpolation";
  const info = (line: number): VLDiagnostic => ({ ...diag(INTERP, line), severity: "info" });
  const dir = await workspace("scripts/interp-budget-baseline.json", {
    "compiler/typecheck.vl": { [INTERP]: 2 },
    "std/fs.vl": { [INTERP]: 1 },
    "scripts/fuzzgen.vl": { [INTERP]: 1 },
  });
  for (const [file, n] of [["compiler/typecheck.vl", 2], ["std/fs.vl", 1], ["scripts/fuzzgen.vl", 1]] as const) {
    const held = applyRatchetHold(
      Array.from({ length: n }, (_, i) => info(i + 1)),
      `${dir}/${file}`,
      dir,
      false,
    );
    if (held.length !== 0) {
      throw new Error(`${file} at its baseline: want 0 published, got ${JSON.stringify(held)}`);
    }
  }
  const over = applyRatchetHold([info(1), info(2), info(3)], `${dir}/compiler/typecheck.vl`, dir, false);
  if (over.length !== 3 || !over.every((d) => d.message.startsWith("+1 over baseline: "))) {
    throw new Error(`one over: want all three loud, got ${JSON.stringify(over)}`);
  }
  for (const file of ["src/app.vl", "tests/cases/strings/x.vl"]) {
    const mine = [info(1), info(2)];
    const out = applyRatchetHold(mine, `${dir}/${file}`, dir, false);
    if (out.length !== 2 || out.some((d, i) => d.message !== mine[i].message || d.severity !== "info")) {
      throw new Error(`${file} is user code: want every finding unchanged, got ${JSON.stringify(out)}`);
    }
  }
  const elsewhere = applyRatchetHold([info(1)], "/home/someone/game/main.vl", dir, false);
  if (elsewhere.length !== 1 || elsewhere[0].message !== info(1).message) {
    throw new Error(`outside the workspace: want it unchanged, got ${JSON.stringify(elsewhere)}`);
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a re-read picks up a baseline edited on disk", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const diags = [diag(CODE, 1), diag(CODE, 2), diag(CODE, 3)];
  if (applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false).length !== 0) {
    throw new Error("precondition: three findings against a baseline of 3 are held");
  }
  // Lower the baseline the way `--write-baseline` would. The cache is keyed on each
  // baseline's mtime+size, so the next call re-reads without any explicit hook.
  await writeFile(
    `${dir}/${LADDER}`,
    JSON.stringify({
      total: {},
      files: { "compiler/x.vl": { "kind-ladder-incomplete": 1 } },
    }),
  );
  const after = applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false);
  if (after.length !== 3 || !after[0].message.startsWith("+2 over baseline: ")) {
    throw new Error(
      `after the edit: want 3 loud at +2, got ${JSON.stringify(after.map((d) => d.message))}`,
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a same-size rewrite at the same mtime is still seen", async () => {
  // THE REGRESSION THIS FILE EXISTS FOR. Freshness was keyed on `mtimeMs:size`, and
  // `--write-baseline` typically rewrites ONE DIGIT — same size, so the key moved only
  // when the two writes landed in different milliseconds. Under a saturated `gate.sh`
  // they did not, and the test above ("a re-read picks up a baseline edited on disk")
  // failed there while passing alone.
  //
  // Both facts a stat key is made of are held fixed here BY CONSTRUCTION rather than by
  // how fast the box is: one digit keeps the size, and `utimes` puts the mtime back.
  // So this reds on a stat-keyed cache every time, on any machine.
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const path = `${dir}/${LADDER}`;
  const pinned = new Date(1_700_000_000_000);
  await utimes(path, pinned, pinned);

  const diags = [diag(CODE, 1), diag(CODE, 2), diag(CODE, 3)];
  if (applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false).length !== 0) {
    throw new Error("precondition: three findings against a baseline of 3 are held");
  }

  const before = await stat(path);
  const text = await readFileSync(path, "utf8");
  const edited = text.replace('"kind-ladder-incomplete":3', '"kind-ladder-incomplete":1');
  if (edited === text) {
    throw new Error(`precondition: the baseline is not spelled as expected: ${text}`);
  }
  await writeFile(path, edited);
  await utimes(path, pinned, pinned);
  const after = await stat(path);

  // The two halves of the old key, asserted unchanged — without this the test could
  // pass on a stat key just because the clock ticked.
  if (after.size !== before.size) {
    throw new Error(`the rewrite must not change the size: ${before.size} -> ${after.size}`);
  }
  if (after.mtime?.getTime() !== before.mtime?.getTime()) {
    throw new Error(
      `the rewrite must not change the mtime: ${before.mtime} -> ${after.mtime}`,
    );
  }

  const out = applyRatchetHold(diags, `${dir}/compiler/x.vl`, dir, false);
  if (out.length !== 3 || !out[0].message.startsWith("+2 over baseline: ")) {
    throw new Error(
      `a same-size rewrite at the same mtime must be seen; want 3 loud at +2, got ` +
        JSON.stringify(out.map((d) => d.message)),
    );
  }
  await rm(dir, { recursive: true, force: true });
});

test("ratchet-hold: a file outside the workspace is untouched", async () => {
  const dir = await workspace(LADDER, {
    "compiler/x.vl": { "kind-ladder-incomplete": 3 },
  });
  const out = applyRatchetHold([diag(CODE, 1)], "/elsewhere/x.vl", dir, false);
  if (out.length !== 1 || out[0].message.includes("over baseline")) {
    throw new Error(`outside the workspace: want it unchanged, got ${JSON.stringify(out)}`);
  }
  if (workspaceRelative(dir, "/elsewhere/x.vl") !== undefined) {
    throw new Error("workspaceRelative must refuse a path outside the root");
  }
  await rm(dir, { recursive: true, force: true });
});

// ── the table cannot drift from the baselines ───────────────────────────────
//
// `RATCHET_CODES` restates, in TypeScript, two facts each baseline owns: which baseline
// file holds a code, and which trees that baseline was measured over. A tree that drifts
// one way makes the editor report "+N over baseline" for a baseline that does not cover
// the file; the other way silences a file the gate does grade. Every baseline is held by
// `vl check --budget`, which declares both facts in its own `targets` and `total`.

const BASELINES = [
  "scripts/ladder-budget-baseline.json",
  "scripts/sentinel-budget-baseline.json",
  "scripts/byte-budget-baseline.json",
  "scripts/arena-write-budget-baseline.json",
  "scripts/walk-limit-budget-baseline.json",
  "scripts/unused-budget-baseline.json",
  "scripts/scan-budget-baseline.json",
  "scripts/comment-budget-baseline.json",
  "scripts/export-budget-baseline.json",
  "scripts/interp-budget-baseline.json",
];

/** A baseline's parsed `targets` and budgeted codes. */
const selfDeclared = (baseline: string): { trees: Set<string>; codes: string[] } => {
  const b = JSON.parse(readFileSync(`${ROOT}/${baseline}`, "utf8"));
  const targets: string[] = b.targets ?? [];
  return {
    trees: new Set(targets.map((t) => t.split("/")[0])),
    codes: Object.keys(b.total ?? {}),
  };
};

test("ratchet-hold: every code's baseline file exists and declares its targets", () => {
  for (const [code, scope] of RATCHET_CODES) {
    if (!BASELINES.includes(scope.baseline)) {
      throw new Error(`${code}: ${scope.baseline} is not a known ratchet baseline`);
    }
    if (selfDeclared(scope.baseline).trees.size === 0) {
      throw new Error(`${code}: ${scope.baseline} names no \`targets\` for vl check --budget`);
    }
  }
});

test("ratchet-hold: every code's trees match the ratchet that owns it", () => {
  for (const [code, scope] of RATCHET_CODES) {
    const want = selfDeclared(scope.baseline).trees;
    const got = new Set(scope.trees.map((t) => t.replace(/\/$/, "")));
    const missing = [...want].filter((t) => !got.has(t));
    const extra = [...got].filter((t) => !want.has(t));
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(
        `${code}: RATCHET_CODES says trees ${JSON.stringify([...got])}, but ` +
          `${scope.baseline} targets ${JSON.stringify([...want])}` +
          ` (missing ${JSON.stringify(missing)}, extra ${JSON.stringify(extra)})`,
      );
    }
  }
});

test("ratchet-hold: every code the baselines gate on is in the table", () => {
  // The baselines' own budgeted codes, so a code added to a ratchet cannot land with
  // the editor still publishing it as a live problem.
  const declared = new Set<string>();
  for (const baseline of BASELINES) {
    for (const c of selfDeclared(baseline).codes) declared.add(c);
  }
  const missing = [...declared].filter((c) => !RATCHET_CODES.has(c));
  if (missing.length > 0) {
    throw new Error(
      `a ratchet gates on ${JSON.stringify(missing)} but lsp/src/ratchetHold.ts does ` +
        `not hold it — the editor would keep publishing held debt for that code`,
    );
  }
});
