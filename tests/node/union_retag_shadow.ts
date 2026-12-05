// The union retag shadow (U6c; compiler/ir_union.vl): with it on, each union delivery the IR
// builder makes compares the retag today's emitter writes (the checker's per-node rows, or the
// box plan's retag, wideRetag, numRebox or narrowBox arm) with `unionRetagOf`, the retag decided
// by the delivery's two types alone.
//
//   silent — one fixture per retag owner: D2974's member widening (per-node rows, a global's
//            folded `??`, a generic's per-instance banks), D2690's map member retag at a join,
//            the box plan's record-arm, re-box and numeric re-box arms.
//   fires  — the literal-union join with `unionRetagOf`'s base fold turned off
//            (`retagFoldOffSet`): the control that keeps the shadow a working detector.
//
// Loads the real seed (`build/vl-compiler.wasm`); absent, the suite self-ignores.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists, ROOT } from "./support/tree.ts";

const ignore = !exists(COMPILER);
type Exports = Record<string, (...args: number[]) => number>;
const compiled = ignore
  ? undefined
  : new WebAssembly.Module(readFileSync(COMPILER));

const shadow = (
  path: string,
  foldOff = false,
): { rows: string[]; sites: number } => {
  const src = readFileSync(`${ROOT}/${path}`, "utf8");
  const exp = new WebAssembly.Instance(compiled!, {})
    .exports as unknown as Exports;
  exp.retagShadowSet(1);
  if (foldOff) exp.retagFoldOffSet(1);
  exp.modReset();
  exp.srcReset();
  for (const ch of src) exp.srcPush(ch.codePointAt(0)!);
  exp.compileSrc();
  const rows: string[] = [];
  for (let i = 0; i < exp.retagShadowRowCount(); i++) {
    const b = new Uint8Array(exp.retagShadowRowLen(i));
    for (let j = 0; j < b.length; j++) b[j] = exp.retagShadowRowAt(i, j);
    rows.push(new TextDecoder().decode(b));
  }
  return { rows, sites: exp.retagShadowSiteCount() };
};

const SILENT = [
  "tests/cases/unions/union-member-widened-delivery.vl",
  "tests/cases/literal-unions/dead-coalesce-widens-member-at-delivery.vl",
  "tests/cases/generics/scalar-box-widen-retag-per-instance.vl",
  "tests/cases/generics/scalar-box-widen-retag-per-instance-reversed.vl",
  "tests/cases/generics/map-box-retag-per-instance.vl",
  "tests/cases/maps/twin-map-box-joined-into-union.vl",
  "tests/cases/unions/wider-record-arm-box-retagged-into-union-positions.vl",
  "tests/cases/unions/narrowed-box-reboxed-under-wider-arm-positions.vl",
  "tests/cases/unions/numeric-union-reboxed-at-wider-row-positions.vl",
];

test("union retag shadow: silent at every retag owner's fixture", { skip: ignore }, () => {
  for (const path of SILENT) {
    const got = shadow(path);
    if (got.rows.length !== 0) {
      throw new Error(`${path}: want no rows, got ${JSON.stringify(got.rows)}`);
    }
    if (got.sites === 0) {
      throw new Error(`${path}: want deliveries compared, got none`);
    }
  }
});

test("union retag shadow: fires on a literal-union join with the base fold off", { skip: ignore }, () => {
  const path = "tests/cases/literal-unions/coalesce-litunion-int-default-arith.vl";
  if (shadow(path).rows.length !== 0) {
    throw new Error(`${path}: want no rows with the fold on`);
  }
  const got = shadow(path, true).rows;
  if (
    got.length === 0 ||
    !got.every((r) => r.includes("into 1 | 2 | 5000000000 | f64"))
  ) {
    throw new Error(
      `want rows naming the delivery into 1 | 2 | 5000000000 | f64, got ${JSON.stringify(got)}`,
    );
  }
});
