// A lint rule that enforces the VL tree's own policy never fires in the editor's lint, seen
// through `wasmChecker.lint`. The CLI face is tests/vl/lint_rule_scope.test.vl. One fixture trips
// every INTERNAL code when self-lint grades it under `compiler/`, with `prefer-const` as the
// LANGUAGE control.

import { test } from "node:test";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";

/** The INTERNAL codes this fixture trips under `compiler/`. `comment-block-too-long`,
 * `comment-history` and `comment-shouting` share one block; the measurement line
 * carries `comment-measurement-uncited`. */
const INTERNAL = [
  "arena-scan-outside-pass",
  "arena-slot-write",
  "arena-write-after-lower",
  "comment-block-too-long",
  "comment-history",
  "comment-measurement-uncited",
  "comment-shouting",
  "compiler-interpolation",
  "kind-ladder-incomplete",
  "literal-byte-write",
  "sentinel-index-unguarded",
  "walk-limit",
] as const;
/** The LANGUAGE control: it fires wherever the file sits. */
const LANGUAGE = "prefer-const";

const FIXTURE = `type Node = { nKid: i32 }
let nodes: Node[] = []
let sNames: string[] = []

// a block that runs past the four-line budget on purpose
// second line
// third line, which was slower before the rewrite
// fourth line measured 3,000 calls at 45 ms each
// fifth line, ALWAYS SHOUTING here
function holeOf(n: Node) {
  if n.nKid < 0 { return -1 }
  return n.nKid
}
function readIt(n: Node) {
  const kid = nodes[n.nKid]
  return kid.nKid
}
function pick(k: string): i32 {
  if k == "nulbool" { return 1 }
  if k == "f64list" { return 2 }
  if k == "u8list" { return 3 }
  return -1
}
function perThing(seed: i32) {
  let i = 0
  let n = seed
  while i < sNames.length {
    n = n + i
    i = i + 1
  }
  return n
}
function wU8(b: i32) { return b }
const P = { nodes: nodes }
function put(n: Node) {
  P.nodes[0] = n
  return 0
}
function lower(t: { fnBody: i32 }) {
  t.fnBody = 1
  return 0
}
function deep(n: i32, depth: i32): i32 {
  if depth > 8 { return n }
  return deep(n + 1, depth + 1)
}
function label(x: i32): string { return "n=\\{x}" }
let total = holeOf({ nKid: 1 }) + readIt({ nKid: 0 }) + pick("x") + perThing(1) + wU8(0x7f) + put({ nKid: 2 }) + lower({ fnBody: 0 }) + deep(0, 0)
print(label(total))
`;

type Codes = Set<string>;

const internalIn = (codes: Codes): string[] =>
  INTERNAL.filter((c) => codes.has(c));

/** The placement under test must carry no INTERNAL code and still carry the control. */
const wantConsumer = (where: string, codes: Codes) => {
  const leaked = internalIn(codes);
  if (leaked.length !== 0) {
    throw new Error(
      `${where}: a repo-policy code fired outside the VL tree: ${
        JSON.stringify(leaked)
      }`,
    );
  }
  if (!codes.has(LANGUAGE)) {
    throw new Error(
      `${where}: the LANGUAGE control ${LANGUAGE} must still fire, got ${
        JSON.stringify([...codes])
      }`,
    );
  }
};

// ── the editor face ─────────────────────────────────────────────────────────

test(
  "lint rule scope (editor): user-facing wasmChecker.lint never fires INTERNAL codes",
  { skip: SEED_SKIP },
  () => {
    const checker = loadWasmChecker(COMPILER, () => {})!;
    wantConsumer("editor", new Set(checker.lint(FIXTURE).map((d) => String(d.code))));
  },
);
