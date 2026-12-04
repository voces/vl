// A lint rule that enforces the VL tree's own policy fires only inside that tree, seen from the
// editor: `wasmChecker.lint` fed the path `lintPathFor` answers (undefined outside a checkout,
// so "" in the seed). The CLI face is tests/vl/lint_rule_scope.test.vl; the rule classes are in
// docs/internals/lint-rule-scope.md. One fixture trips every INTERNAL code at `compiler/x.vl`,
// with `prefer-const` as the LANGUAGE control.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { lintPathFor, resetVlRootCache } from "../../lsp/src/vlRoot.ts";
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
  "compiler-no-interpolation",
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

/** The in-tree placement must carry every INTERNAL code, so the consumer cases above
 * cannot pass by a fixture that trips nothing. */
const wantInTree = (where: string, codes: Codes) => {
  const missing = INTERNAL.filter((c) => !codes.has(c));
  if (missing.length !== 0 || !codes.has(LANGUAGE)) {
    throw new Error(
      `${where}: want every INTERNAL code and ${LANGUAGE}; missing ` +
        `${JSON.stringify(missing)}, got ${JSON.stringify([...codes])}`,
    );
  }
};

const withTree = (fn: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "vl_lint_rule_scope_"));
  try {
    mkdirSync(`${dir}/compiler`);
    mkdirSync(`${dir}/src/compiler`, { recursive: true });
    writeFileSync(`${dir}/compiler/x.vl`, FIXTURE);
    writeFileSync(`${dir}/src/compiler/x.vl`, FIXTURE);
    writeFileSync(`${dir}/main.vl`, FIXTURE);
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// ── the editor face ─────────────────────────────────────────────────────────

test(
  "lint rule scope (editor): the path lintPathFor answers keeps INTERNAL codes out of a consumer file",
  { skip: SEED_SKIP },
  () =>
    withTree((dir) => {
      resetVlRootCache();
      const checker = loadWasmChecker(COMPILER, () => {})!;
      const codesAt = (path: string | undefined): Codes =>
        new Set(checker.lint(FIXTURE, path).map((d) => String(d.code)));

      // The temp root is no VL checkout, so the server stages nothing — "" in the seed.
      const staged = lintPathFor(`${dir}/main.vl`);
      if (staged !== undefined) {
        throw new Error(
          `lintPathFor outside a checkout: want undefined, got ${staged}`,
        );
      }
      wantConsumer("editor, no checkout", codesAt(staged));
      wantConsumer("editor, src/compiler/x.vl", codesAt("src/compiler/x.vl"));
      wantInTree("editor, compiler/x.vl", codesAt("compiler/x.vl"));
      // And back: a consumer file after an in-tree one sees no carried-over path.
      wantConsumer("editor, no checkout again", codesAt(undefined));
    }),
);
