// The union-instance judgment (compiler/check_union_inst.vl) is idempotent: a re-check pass
// runs it again on a program whose arguments its first run already noted, and it must note the
// same parameters at the same members. D17994's witness, built with -O: the second run used to
// skip every argument the first had noted, leaving the copy `ts` with no instanced member.
//
// Loads the real seed (`build/vl-compiler.wasm`); absent, the suite self-ignores.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists } from "./support/tree.ts";

const ignore = !exists(COMPILER);
type Exports = Record<string, (...args: number[]) => number>;

const WITNESS = `function ts(self: i32 | i64 | boolean | f64): string {
  if self is boolean { return "b" }
  if self is i32 { return "i" }
  if self is f64 { return "f" }
  return "l"
}
function inc(a) { return a + 1 }
function boxed(h) { return { v: h(5) } }
const r: { h: (n: i32) => i32 } = { h: inc }
print(ts(r.h(8)))
print(boxed(inc).v)
`;

const noted = (exp: Exports): string => {
  const out: number[] = [];
  for (let k = 0; k < exp.unionInstNotedCount(); k++) {
    out.push(exp.unionInstNotedAt(k));
  }
  return out.sort((a, b) => a - b).join(",");
};

test("union-inst: a second run of the judgment notes the same set (D17994)", { skip: ignore }, () => {
    const exp = new WebAssembly.Instance(
      new WebAssembly.Module(readFileSync(COMPILER)),
      {},
    ).exports as unknown as Exports;
    exp.setOptimized(1);
    exp.modReset();
    exp.srcReset();
    for (const ch of WITNESS) exp.srcPush(ch.codePointAt(0)!);
    exp.compileSrc();
    const first = noted(exp);
    if (first === "") {
      throw new Error("want: the compile notes ts's parameter; got: an empty set");
    }
    exp.unionInstRenote();
    const second = noted(exp);
    if (second !== first) {
      throw new Error(`want the set a re-run notes: ${first}; got: ${second}`);
    }
  });
