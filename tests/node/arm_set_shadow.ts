// The arm-set shadow (union-unboxing design, U1; compiler/emit_arm_set.vl): the pre-body pass
// assigns each record delivered into a union its arm by `recArmOf`, and the shadow reports a
// delivery whose arm differs from the heap-prefix arm the box uses.
//
//   silent — D18028's witness (`C` into `A | B`) and D18073's nested prefix (`{a, b, c}` into
//            `P | W`): each shape's rows lead with the arm the rule assigns (U2), so the box's arm
//            is the rule's; likewise a name-order prefix and a width-rewritten return (D16401).
//   fires  — D18028's witness with the lead turned off (`armLeadOffSet`), the rows back at name
//            order: the control that keeps the shadow a working detector.
//
// Loads the real seed (`build/vl-compiler.wasm`); absent, the suite self-ignores.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists } from "./support/tree.ts";

const ignore = !exists(COMPILER);
type Exports = Record<string, (...args: number[]) => number>;
const compiled = ignore
  ? undefined
  : new WebAssembly.Module(readFileSync(COMPILER));

const diffs = (src: string, leadOff = false): string[] => {
  const exp = new WebAssembly.Instance(compiled!, {})
    .exports as unknown as Exports;
  exp.armSetShadowSet(1);
  if (leadOff) exp.armLeadOffSet(1);
  exp.modReset();
  exp.srcReset();
  for (const ch of src) exp.srcPush(ch.codePointAt(0)!);
  exp.compileSrc();
  const out: string[] = [];
  for (let i = 0; i < exp.armSetDiffCount(); i++) {
    const b = new Uint8Array(exp.armSetDiffLen(i));
    for (let j = 0; j < b.length; j++) b[j] = exp.armSetDiffAt(i, j);
    out.push(new TextDecoder().decode(b));
  }
  return out;
};

const WITNESS = `type A = { v: i32 }
type B = { s: string }
type C = { v: i32, s: string }
function f(a: A | B): boolean { return a is A }
const x: C = { v: 1, s: "a" }
print(f(x))
print(f({ s: "b" }))
`;

const NESTED = `type P = { a: i32 }
type W = { a: i32, b: string }
function arm(u: P | W): string { return match u { P => "P" W => "W" } }
function id<T>(x: T): T { return x }
const c = { a: 3, b: "c", c: 9 }
const u: P | W = c
if u is P { print("P") } else if u is W { print("W") }
print(arm(id(c)))
`;

test("arm-set shadow: silent where each shape leads with its ruled arm (D18028, D18073)", { skip: ignore }, () => {
    for (const src of [WITNESS, NESTED]) {
      const got = diffs(src);
      if (got.length !== 0) {
        throw new Error(`want no rows, got ${JSON.stringify(got)}`);
      }
    }
  });

test("arm-set shadow: fires on D18028's witness with the lead turned off", { skip: ignore }, () => {
    const got = diffs(WITNESS, true);
    if (
      got.length === 0 || !got.every((d) => d.includes("C into A | B: arm A"))
    ) {
      throw new Error(
        `want rows naming C into A | B at arm A, got ${JSON.stringify(got)}`,
      );
    }
  });

test("arm-set shadow: silent where the ruled arm is the heap-prefix arm", { skip: ignore }, () => {
    const prefix = WITNESS.replaceAll("v:", "a:").replaceAll("s:", "b:");
    const declared = `type A = { v: i32 }
type K = { id: i32 }
function kOf(k: K): K { return k }
function which(u: A | K) {
  return match u {
    A => "A"
    K => "K"
  }
}
print(which(kOf({ id: 1, v: 2 })))
`;
    for (const src of [prefix, declared]) {
      const got = diffs(src);
      if (got.length !== 0) {
        throw new Error(`want no rows, got ${JSON.stringify(got)}`);
      }
    }
  });
