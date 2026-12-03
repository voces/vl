// A checker instance outlives one program (the LSP, the case suite's shared module), so no check
// state may carry a fact of the last program into the next (D18108). The record storage rule's
// flag was left set by a program that judged a pair storing a field differently, and the next
// program's first record lift read it with the old field name.
//
// Loads the real seed (`build/vl-compiler.wasm`); absent, the suite self-ignores.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, exists } from "./support/tree.ts";

const ignore = !exists(COMPILER);
type Exports = Record<string, (...args: number[]) => number>;

const BEFORE = readFileSync(
  new URL("../cases/unions/layout-family-literal-set-beside-string.vl", import.meta.url), "utf8",
);

const LIFTED = `type A = { v: i32 }
type B = { s: string }
type C = { v: i32, s: string }
function g(a: A | B): string { match a { A => { return "A" } B => { return "B" } } }
const x: C = { v: 7, s: "a" }
const y: B = x
const z: A = x
print(g(y))
print(g(z))
print(g(x))
`;

const check = (exp: Exports, src: string): string[] => {
  exp.modReset();
  exp.srcReset();
  for (const ch of src) exp.srcPush(ch.codePointAt(0)!);
  if (exp.checkSrc() === 0) return [];
  const out: string[] = [];
  for (let i = 0; i < exp.diagCount(); i++) {
    const b = new Uint8Array(exp.diagMsgLen(i));
    for (let j = 0; j < b.length; j++) b[j] = exp.diagMsgAt(i, j);
    out.push(new TextDecoder().decode(b));
  }
  return out;
};

test("shared instance: a record lift checks the same after another program (D18108)", { skip: ignore }, () => {
    const exp = new WebAssembly.Instance(
      new WebAssembly.Module(readFileSync(COMPILER)),
      {},
    ).exports as unknown as Exports;
    const alone = check(exp, LIFTED);
    if (alone.length !== 0) throw new Error(`want: no diagnostics alone; got: ${alone.join(" | ")}`);
    check(exp, BEFORE);
    const after = check(exp, LIFTED);
    if (after.length !== 0) {
      throw new Error(`want: no diagnostics after another program; got: ${after.join(" | ")}`);
    }
  });
