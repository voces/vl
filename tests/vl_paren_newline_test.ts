// NATIVE parser: a newline may sit immediately after `(` and immediately before
// `)`. The self-host parser (compiler/parser.vl) had dropped the `skipNewlines`
// the TS host has around a parenthesized expression, so `vl fmt`'s parenthesised
// condition form —
//   if (
//     a &&
//     b
//   ) {
// — produced source the parser then REJECTED ("expected an expression but found
// NEWLINE"). `vl fmt` returns unparseable input verbatim, so an idempotency check
// can't catch it; this asserts the formatted output actually RE-PARSES.
//
// GATING: same as tests/selfhost_native_align_test.ts — env-gated
// (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed wasm.
//
// @test-timing native

import { COMPILER, VL, exists, nativeEnv } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-paren-newline] skipped — missing vl binary or seed wasm.");
}

const runVL = async (
  sub: string,
  file: string,
): Promise<{ code: number; out: string; err: string }> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: [sub, file, "--compiler", COMPILER],
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err: new TextDecoder().decode(stderr),
  };
};

Deno.test({
  name: "vl-parse: a newline after `(` / before `)` parses",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_paren_" });
    try {
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(
        f,
        "const x = (\n  1 + 2\n)\n" +
          "function f(a: i32, b: i32): i32 {\n" +
          "  if (\n    a == 1 &&\n    b == 2\n  ) {\n    return 1\n  }\n  return 0\n}\n" +
          "print(x)\n" +
          "print(f(1, 2))\n",
      );
      const r = await runVL("check", f);
      if (r.code !== 0) {
        throw new Error(`newline-in-parens should parse, got code ${r.code}:\n${r.err}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-parse: `vl fmt`'s parenthesised broken condition re-parses",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_paren_" });
    try {
      // A parenthesised condition too wide for one line → fmt keeps the author's parens and
      // breaks inside them; a condition with none breaks at its operators instead.
      const f = `${dir}/w.vl`;
      await Deno.writeTextFile(
        f,
        "function f(aaaaaaaa: i32, bbbbbbbb: i32, cccccccc: i32, dddddddd: i32, eeeeeeee: i32): i32 {\n" +
          "  if (aaaaaaaa == 1 && bbbbbbbb == 2 && cccccccc == 3 && dddddddd == 4 && eeeeeeee == 5) {\n" +
          "    return 1\n" +
          "  }\n  return 0\n}\n",
      );
      const fmt = await runVL("fmt", f);
      if (fmt.code !== 0) throw new Error(`fmt failed: ${fmt.err}`);
      if (!fmt.out.includes("  if (\n")) {
        throw new Error(`expected the parenthesised form, got:\n${fmt.out}`);
      }
      // The formatted output must itself parse (the bug #448's idempotency missed).
      const g = `${dir}/w.formatted.vl`;
      await Deno.writeTextFile(g, fmt.out);
      const chk = await runVL("check", g);
      if (chk.code !== 0) {
        throw new Error(`formatted parenthesised output did not re-parse, code ${chk.code}:\n${chk.err}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D1581 — a newline inside an open bracket is whitespace before a binary operator, so
// a continuation line may LEAD with the operator. `vl fmt` prints operators TRAILING,
// so the leading spelling is one fmt normalises AWAY: what has to hold is that the new
// spelling parses, that fmt's output for it re-parses and means the same thing, and
// that STATEMENT level is untouched (a lambda body's `v` NEWLINE `-v` is still two
// statements, so `sep(1)` is -1 and not 0).
Deno.test({
  name: "vl-parse: a continuation line inside brackets may lead with a binary operator",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_leadop_" });
    try {
      const src = "const a = 1\nconst b = 2\n" +
        "const ok = (a == 1\n  || b == 2)\n" +
        "const xs = [a * 4\n  + 8, 99]\n" +
        "const obj = { v: a\n  + 1 }\n" +
        "const sep = (x: i32) => {\n  let v = x\n  v\n  return -v\n}\n" +
        "print(ok)\nprint(xs[0])\nprint(obj.v)\nprint(sep(1))\n";
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, src);
      const r = await runVL("run", f);
      if (r.code !== 0) {
        throw new Error(`leading-operator continuation should run, got code ${r.code}:\n${r.err}`);
      }
      if (r.out !== "true\n12\n2\n-1\n") {
        throw new Error(`want "true\\n12\\n2\\n-1\\n", got ${JSON.stringify(r.out)}`);
      }
      // fmt rewrites it to the trailing-operator spelling; that output must re-parse
      // and print the same four lines.
      const fmt = await runVL("fmt", f);
      if (fmt.code !== 0) throw new Error(`fmt failed: ${fmt.err}`);
      const g = `${dir}/a.formatted.vl`;
      await Deno.writeTextFile(g, fmt.out);
      const again = await runVL("run", g);
      if (again.code !== 0) {
        throw new Error(`formatted output did not re-parse, code ${again.code}:\n${again.err}`);
      }
      if (again.out !== r.out) {
        throw new Error(
          `fmt changed the meaning: ${JSON.stringify(r.out)} vs ${JSON.stringify(again.out)}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The other half of the same rule, as the 2026-09-04 ruling left it: a line beginning with
// a token that cannot start an expression continues the previous expression at STATEMENT
// level too, so the leading `||` now runs. A `-` touching its operand keeps the newline a
// terminator — `a` NEWLINE `-a` is two statements (the spaced `- a` is D3698, below).
Deno.test({
  name: "vl-parse: statement level joins a leading operator but not a leading `-x`",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_leadop_" });
    try {
      const f = `${dir}/s.vl`;
      await Deno.writeTextFile(
        f,
        "function f() {\n  let a = 1\n  a\n  return -a\n}\nprint(f())\n",
      );
      const r = await runVL("run", f);
      if (r.code !== 0) throw new Error(`statement-level probe failed: ${r.err}`);
      if (r.out !== "-1\n") throw new Error(`want "-1\\n", got ${JSON.stringify(r.out)}`);

      const g = `${dir}/t.vl`;
      await Deno.writeTextFile(
        g,
        "const a = 1\nconst b = 2\nconst ok = a == 1\n  || b == 2\nprint(ok)\n",
      );
      const joined = await runVL("run", g);
      if (joined.code !== 0) {
        throw new Error(`a leading \`||\` at statement level must run: ${joined.err}`);
      }
      if (joined.out !== "true\n") {
        throw new Error(`want "true\\n", got ${JSON.stringify(joined.out)}`);
      }

      // `as` is a legal identifier, so a leading one joins only ahead of a named cast
      // target: `as = 12` after an expression statement stays an assignment.
      const h = `${dir}/u.vl`;
      await Deno.writeTextFile(
        h,
        "let as = 6\nprint(as)\nas = 12\nprint(as)\n",
      );
      const soft = await runVL("run", h);
      if (soft.code !== 0) throw new Error(`soft-keyword probe failed: ${soft.err}`);
      if (soft.out !== "6\n12\n") {
        throw new Error(`want "6\\n12\\n", got ${JSON.stringify(soft.out)}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D3698 (sunpa SP-040): a line-leading `-` followed by a space or tab continues the line
// above; `-x` stays a statement, and so does a `- 1 =>` match arm (D3699). `vl fmt` leads a broken `-` chain with `- b`, prints a
// negated negation as `-(-x)` (a statement-leading `- -x` would now join), and leaves a `-x`
// statement tight. Its output must re-parse, mean the same, and be a fixed point.
Deno.test({
  name: "vl-parse: a leading `- b` continues, `-x` does not, and fmt round-trips both (D3698)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_leadminus_" });
    try {
      const src = "function note(t: string) {\n  print(t)\n  return 100\n}\n" +
        "function cam(alphaLonger: f64, betaLonger: f64, gammaLonger: f64) {\n" +
        "  const w = alphaLonger * 3.0 - betaLonger * 3.5 - gammaLonger * 1.25 + alphaLonger * 2.0\n" +
        "  return w\n}\n" +
        "function joined(a: i32, b: i32) {\n  return a\n  - b\n}\n" +
        "function tight(x: i32) {\n  note(\"n\")\n  return -x\n}\n" +
        "function neg2(x: i32) {\n  return note(\"m\")\n  - -x\n}\n" +
        "function neg1(x: i32) {\n  return - -x\n}\n" +
        "function tabbed(a: i32, b: i32) {\n  const r = a\n\t-\tb\n  return r\n}\n" +
        "function commented(a: i32, b: i32) {\n  const r = a\n    // the subtrahend\n    - b\n  return r\n}\n" +
        "function ret(a: i32, b: i32) {\n  return a\n    - b\n}\n" +
        "function inParens(a: i32, b: i32) {\n  return (a\n    -b)\n}\n" +
        "function spacedOne(a: i32) {\n  const x = a\n  return x\n  - 1\n}\n" +
        "function arm(x: i32) {\n  return match x {\n    1 => 10\n    - 1 => 20\n    _ => 30\n  }\n}\n" +
        // A multi-line or-pattern, spaced at statement level and tight inside a call (D3699).
        "function orSpaced(x: i32) {\n  return match x {\n    3 => 10\n    - 1 |\n    - 2 => 20\n    _ => 30\n  }\n}\n" +
        "const orY = -2\n" +
        "function orTight() {\n  print(\n    match orY {\n      3 => 10\n      -1 |\n      -2 => 40\n      _ => 30\n    },\n  )\n  return 0\n}\n" +
        "print(\"\\{cam(2.0, 1.0, 4.0)}\")\nprint(joined(9, 4))\nprint(tight(5))\nprint(neg2(5))\n" +
        "print(neg1(5))\nprint(tabbed(6, 2))\nprint(commented(6, 2))\nprint(ret(5, 2))\n" +
        "print(inParens(5, 2))\nprint(spacedOne(4))\nprint(arm(-1))\n" +
        "print(orSpaced(-2))\norTight()\n";
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, src);
      const r = await runVL("run", f);
      if (r.code !== 0) throw new Error(`leading-minus probe failed, code ${r.code}:\n${r.err}`);
      const want = "1.5\n5\nn\n-5\nm\n105\n5\n4\n4\n3\n3\n3\n20\n20\n40\n";
      if (r.out !== want) throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(r.out)}`);
      const fmt = await runVL("fmt", f);
      if (fmt.code !== 0) throw new Error(`fmt failed: ${fmt.err}`);
      if (!fmt.out.includes("\n    - betaLonger * 3.5\n") || !fmt.out.includes("\n    - gammaLonger * 1.25\n")) {
        throw new Error(`fmt did not lead the broken \`-\` chain with \`- b\`:\n${fmt.out}`);
      }
      if (!fmt.out.includes("\n  return -x\n")) throw new Error(`fmt changed the \`-x\` statement:\n${fmt.out}`);
      if (!fmt.out.includes("\n  - b\n") && !fmt.out.includes("a - b")) {
        throw new Error(`fmt lost the joined subtraction:\n${fmt.out}`);
      }
      // `neg1`'s statement is a negated negation, kept as written (`- -x`: fmt adds no parenthesis,
      // docs/architecture/fmt.md); `neg2`'s joins as `note("m") - -x`. Neither leads a line.
      if (/(^|\n|\{)\s*- -x/.test(fmt.out) || !fmt.out.includes("return - -x")) {
        throw new Error(`fmt printed a negated negation that would join the line above:\n${fmt.out}`);
      }
      const g = `${dir}/a.formatted.vl`;
      await Deno.writeTextFile(g, fmt.out);
      const again = await runVL("run", g);
      if (again.code !== 0) throw new Error(`formatted output did not re-parse:\n${again.err}`);
      if (again.out !== r.out) {
        throw new Error(`fmt changed the meaning: ${JSON.stringify(r.out)} vs ${JSON.stringify(again.out)}`);
      }
      const twice = await runVL("fmt", g);
      if (twice.out !== fmt.out) throw new Error(`fmt is not a fixed point:\n${twice.out}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The NON-OPERATOR half of the continuing set: member access (`.`, `?.`), the `is` guard
// and all four `as` casts. None of these tokens can begin an expression, so a line leading
// with one continues the previous expression exactly as a binary operator does. `vl fmt`
// joins the two lines, so the leading spelling is one it normalises AWAY — which is why
// this lives here and not in `tests/cases/`, where the fixture that held it
// (`parser/newline-leads-with-member-is-as.vl`) lost it the first time the corpus was
// formatted. What has to hold is the same three things the D1581 test above asserts: the
// spelling parses, fmt's output for it re-parses, and it means the same thing.
Deno.test({
  name: "vl-parse: a continuation line may lead with `.`, `?.`, `is` or an `as` cast",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_leadmem_" });
    try {
      const src = "type Inner = { n: i32 }\n" +
        "type Box = { inner: Inner | null }\n" +
        "type A = { a: i32 }\n" +
        "type B = { b: string }\n" +
        "const p = { n: 3 }\n" +
        "const fld = p\n  .n\n" +
        "const xs = [1, 2, 3]\n" +
        "const meth = xs\n  .map((v) => v * 2)\n" +
        "const miss: Box = { inner: null }\n" +
        "const opt = miss\n  .inner\n  ?.n\n" +
        "function mk(): A | B { return { a: 4 } }\n" +
        "const v = mk()\n" +
        "const isA = v\n  is A\n" +
        "function widen(n: i32) {\n  return n\n    as i64\n}\n" +
        "const big: i64 = 9\n" +
        "const nar = big\n  as! i32\n" +
        "function tryNarrow(n: i64) {\n  return n\n    as? i32\n}\n" +
        "const wrapped = 300\n  as% u8\n" +
        "print(fld)\nprint(meth[2])\nprint(opt)\nprint(isA)\n" +
        "print(widen(5))\nprint(nar)\nprint(tryNarrow(11))\nprint(wrapped)\n";
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, src);
      const r = await runVL("run", f);
      if (r.code !== 0) {
        throw new Error(`leading-member continuation should run, got code ${r.code}:\n${r.err}`);
      }
      const want = "3\n6\nnull\ntrue\n5\n9\n11\n44\n";
      if (r.out !== want) {
        throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(r.out)}`);
      }
      const fmt = await runVL("fmt", f);
      if (fmt.code !== 0) throw new Error(`fmt failed: ${fmt.err}`);
      if (fmt.out.includes("\n  .n")) {
        throw new Error(`fmt left the continuation split, so this test measures nothing:\n${fmt.out}`);
      }
      const g = `${dir}/a.formatted.vl`;
      await Deno.writeTextFile(g, fmt.out);
      const again = await runVL("run", g);
      if (again.code !== 0) {
        throw new Error(`formatted output did not re-parse, code ${again.code}:\n${again.err}`);
      }
      if (again.out !== r.out) {
        throw new Error(
          `fmt changed the meaning: ${JSON.stringify(r.out)} vs ${JSON.stringify(again.out)}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The trivia between two links: a blank-line run and a comment line (`//` and `///`) are free
// before a leading `.` and before a leading `?.`, and the `?.` still short-circuits on null
// and reads through otherwise; a plain `.n` a line after `?.inner` is still guarded by it.
// `vl fmt` drops the blank lines between links, so `tests/cases/` cannot hold this layout and
// it lives here; a comment between links alone is `parser/leading-dot-comment-between-links.vl`.
Deno.test({
  name: "vl-parse: a blank line or a comment between links keeps a `.` / `?.` chain whole",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_leadtrivia_" });
    try {
      const src = "type Inner = { n: i32 }\n" +
        "type Box = { inner: Inner | null }\n" +
        "const xs = [1, 2, 3]\n" +
        "const c1 = xs\n  .map((v) => v * 2)\n  // the length of the doubled list\n  .length\n" +
        "const c2 = xs\n  .map((v) => v * 3)\n  /// a doc comment between links\n" +
        "  .filter((v) => v > 3)\n\n\n  .length\n" +
        "const hit: Box = { inner: { n: 7 } }\n" +
        "const miss: Box = { inner: null }\n" +
        "const o1 = hit\n  .inner\n  // the null-safe link follows a comment\n  ?.n\n" +
        "const o2 = miss\n  .inner\n\n\n  ?.n\n" +
        "const o3 = hit\n  .inner\n\n  ?.n\n" +
        "type Held = { inner: Inner }\n" +
        "function none(): Held | null { return null }\n" +
        "const o4 = none()\n  ?.inner\n  // still guarded by the `?.` above\n  .n\n" +
        "print(c1)\nprint(c2)\nprint(o1)\nprint(o2)\nprint(o3)\nprint(o4)\n";
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, src);
      const r = await runVL("run", f);
      if (r.code !== 0) {
        throw new Error(`a chain across trivia should run, got code ${r.code}:\n${r.err}`);
      }
      const want = "3\n2\n7\nnull\n7\nnull\n";
      if (r.out !== want) {
        throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(r.out)}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
