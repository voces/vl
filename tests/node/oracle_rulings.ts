// The oracle's readings that a coordinator ruling settled, each pinned by its case: what
// scripts/oracle/interp.ts prints for the program, which is the design's answer.

import { test } from "node:test";
import { interpret } from "../../scripts/oracle/oracle.ts";

function want(name: string, src: string, out: string[]) {
  const o = interpret(src);
  if (o.kind !== "ok" || o.out.join("\n") !== out.join("\n")) {
    throw new Error(`${name}: want ${JSON.stringify(out)}, got ${o.kind} ${JSON.stringify(o.out)} ${o.msg}`);
  }
}

// unfiled: D18446 (ISSUES-7 files its row)
// D18446 (D17968's ruling): a write pins an unwritten list's element whether or not the code holding
// it runs, a loop body over the empty list included.
test("oracle: a write in a loop body never entered pins the list (D18446)", () => {
  want("D18446", [
    "function t(x) {",
    '  if x is string[] { print("collection") } else { print("other") }',
    "  for s in x { x.push(s) }",
    "}",
    "function either(c, a, b) { if c { return a }",
    "  return b }",
    "const q = either(true, [], [1])",
    "t(q)",
  ].join("\n"), ["other"]);
});

// Coordinator ruling 2026-12-04: an empty literal takes its destination's type. Called through a join
// with an annotated lambda, the hole function's parameter is the lambda's `string[]`.
test("oracle: an empty literal handed through a join takes the join's parameter type", () => {
  want("join", [
    "function g(x) {",
    '  if x is i32[] { print("i32s") } else { print("other") }',
    "  return x",
    "}",
    "const f = if true { g } else { (q: string[]) => q }",
    "f([])",
  ].join("\n"), ["other"]);
});

// The same ruling at a join: the empty arm's destination is the join, which `[""]` fixes at
// `string[]`, so the value is a `string[]`, not an unwritten list.
test("oracle: an empty list arm of a join takes the other arm's list type", () => {
  want("i2", [
    'const v: i32[] | string[] = if true { [] } else { [""] }',
    'if v is i32[] { print("i32s") } else { print("strs") }',
  ].join("\n"), ["strs"]);
});

// The same ruling through a nullable function binding: `F | null` has one function arm, so the hole
// function's parameter is that arm's `i32[]` and the empty literal handed through it is one.
test("oracle: an empty literal handed through a nullable function binding takes its parameter type", () => {
  want("nullable", [
    "function g(x) {",
    '  if x is string[] { print("strs") } else { print("other") }',
    "}",
    "function run() {",
    "  const f: ((p: i32[]) => void) | null = g",
    "  if f != null { f([]) }",
    "}",
    "run()",
  ].join("\n"), ["other"]);
});

// D17977's arm order holds for a record a union holds through a function that hands it back
// unannotated: a `C` in `P | W` takes `P` (first width-conforming arm) on both sides of the call.
test("oracle: a record keeps its union arm through an unannotated function", () => {
  want("arm", [
    "type P = { a: i32 }",
    "type W = { a: i32, b: string }",
    "type C = { a: i32, b: string, c: i32 }",
    "function id(x) { return x }",
    'const c: C = { a: 7, b: "", c: 100 }',
    "const u: P | W = c",
    "const v = id(u)",
    'if v is P { print("P") } else if v is W { print("W") } else { print("none") }',
  ].join("\n"), ["P"]);
});
