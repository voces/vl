// NATIVE `vl fmt` — formatting (format.vl / formatSrc) is VL; the file/dir/stdin
// policy (stdout vs `-w` write vs `--check` gate, the directory walk) is VL too,
// driven over the command-queue pump (CMD_READ_STDIN / CMD_WRITE_FILE / raw
// CMD_PRINT_OUT). The host only does the raw I/O.
//
// GATING: same as tests/selfhost_native_align_test.ts — env-gated
// (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed wasm.
//
// @test-timing native

import { makeTempDir } from "./support/filePath.ts";
import { COMPILER, ROOT, VL, exists, nativeEnv } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) console.warn("[vl-fmt] skipped — missing vl binary or seed wasm.");

const UNFORMATTED = "const   x=1\nprint( x )\n";
const FORMATTED = "const x = 1\nprint(x)\n";

const run = async (
  args: string[],
  stdin?: string,
): Promise<{ code: number; out: string; err: string }> => {
  const cmd = new Deno.Command(VL, {
    args: ["fmt", ...args, "--compiler", COMPILER],
    stdin: stdin === undefined ? "null" : "piped",
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  });
  const child = cmd.spawn();
  if (stdin !== undefined) {
    const w = child.stdin.getWriter();
    await w.write(new TextEncoder().encode(stdin));
    await w.close();
  }
  const { code, stdout, stderr } = await child.output();
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err: new TextDecoder().decode(stderr),
  };
};

// Another subcommand over a FILE. `vl fmt` returns unparseable input VERBATIM,
// so an idempotency check cannot tell a good layout from one the parser rejects
// (the lesson tests/vl_paren_newline_test.ts was written for) — a formatting rule
// that emits a NEW spelling has to prove that spelling re-parses and still runs.
const runOn = async (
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
  name: "vl-fmt: a file prints its formatted source to stdout (byte-exact)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, UNFORMATTED);
      const r = await run([f]);
      if (r.code !== 0 || r.out !== FORMATTED) {
        throw new Error(`expected formatted stdout, got code ${r.code}, out=${JSON.stringify(r.out)}`);
      }
      // The file on disk is untouched without -w.
      if ((await Deno.readTextFile(f)) !== UNFORMATTED) {
        throw new Error("stdout mode must not modify the file");
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: stdin that is not UTF-8 fails naming the byte, and prints nothing",
  ignore: !ENABLED,
  fn: async () => {
    // `const x = "` then a lone 0xff at offset 11: a replacement would format and exit 0.
    const bytes = new Uint8Array([...new TextEncoder().encode('const x = "'), 0xff, 0x22, 0x0a]);
    {
      const child = new Deno.Command(VL, {
        args: ["fmt", "--compiler", COMPILER],
        stdin: "piped",
        stdout: "piped",
        stderr: "piped",
        env: nativeEnv({ NO_COLOR: "1" }),
      }).spawn();
      const w = child.stdin.getWriter();
      await w.write(bytes);
      await w.close();
      const { code, stdout, stderr } = await child.output();
      const err = new TextDecoder().decode(stderr);
      if (code !== 1 || stdout.length !== 0 || !err.includes("not UTF-8") || !err.includes("offset 11")) {
        throw new Error(
          `vl fmt: want rc 1, no stdout and "not UTF-8 … offset 11"; got rc ${code}, ` +
            `stdout ${stdout.length} bytes, stderr ${JSON.stringify(err)}`,
        );
      }
    }
  },
});

Deno.test({
  name: "vl-fmt: stdin formats to stdout",
  ignore: !ENABLED,
  fn: async () => {
    const r = await run([], UNFORMATTED);
    if (r.code !== 0 || r.out !== FORMATTED) {
      throw new Error(`expected stdin→stdout format, got code ${r.code}, out=${JSON.stringify(r.out)}`);
    }
  },
});

Deno.test({
  name: "vl-fmt: import name lists sort, and wrap one-per-line when over 80 cols",
  ignore: !ENABLED,
  fn: async () => {
    // A short import: names sort, stays one line. A long import: sorts AND wraps to
    // one name per line with a trailing comma. An `as` alias sorts by its source name.
    const long =
      "import { mike, alpha, charlie } from \"./x\"\n" +
      "import { delta, bravo, echo, foxtrot, golf, hotel, india, juliet, kilo, lima, alpha, charlie } from \"./long\"\n" +
      "print(1)\n";
    const r = await run([], long);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes('import { alpha, charlie, mike } from "./x"')) {
      throw new Error(`short import not sorted/one-line:\n${r.out}`);
    }
    // The long import must be wrapped (a `{` at end of the import line, names indented).
    if (!/import \{\n {2}alpha,\n {2}bravo,\n/.test(r.out)) {
      throw new Error(`long import not wrapped + sorted one-per-line:\n${r.out}`);
    }
    if (!/\n} from "\.\/long"/.test(r.out)) {
      throw new Error(`wrapped import missing the \`} from "..."\` tail:\n${r.out}`);
    }
    // Idempotent: formatting the output again is a no-op.
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`import formatting not idempotent:\n${r2.out}`);
    }
  },
});

Deno.test({
  name: "vl-fmt: an instanced call nested in an instanced call keeps each call's type arguments",
  ignore: !ENABLED,
  fn: async () => {
    // The inner call's type arguments must not take the place of the outer's: the outer read
    // their end offsets after parsing its arguments, and printed the inner call twice.
    const src = "function a<T>(x: T): T { return x }\n" +
      "function b<T>(x: T): T { return x }\n" +
      "print(a<i32>( b<i32>(3)))\n" +
      "print(a<string>(b<string>(a<string>(\"s\"))))\n";
    const want = "function a<T>(x: T): T { return x }\n" +
      "function b<T>(x: T): T { return x }\n" +
      "print(a<i32>(b<i32>(3)))\n" +
      "print(a<string>(b<string>(a<string>(\"s\"))))\n";
    const r = await run([], src);
    if (r.code !== 0 || r.out !== want) {
      throw new Error(`want:\n${want}\ngot (code ${r.code}):\n${r.out}${r.err}`);
    }
  },
});

Deno.test({
  name: "vl-fmt: every compound assignment reprints its own operator, and a fused generic close re-spaces",
  ignore: !ENABLED,
  fn: async () => {
    // The printer reads the surface operator off the desugared node, so each of the eleven
    // `op=` forms must come back as itself. A generic close written flush against its `=`
    // lexes as one `>=` / `>>=` / `>>>=` token, and one flush against `==` as that token
    // plus `=`; the output re-spacing each proves it parsed, since unparseable input is
    // returned verbatim.
    const ops = ["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", ">>>"];
    const src = "type Box<T> = { v: T }\n" +
      "const a: Box<i32>= { v: 1 }\n" +
      "const b: Box<Box<i32>>= { v: { v: 2 } }\n" +
      "const c: Box<Box<Box<i32>>>= { v: { v: { v: 3 } } }\n" +
      "const d = a is Box<i32>== true\n" +
      "const e = b is Box<Box<i32>>== true\n" +
      "let x = 1\n" +
      ops.map((op) => `x${op}=a.v+1\n`).join("");
    const want = "type Box<T> = { v: T }\n" +
      "const a: Box<i32> = { v: 1 }\n" +
      "const b: Box<Box<i32>> = { v: { v: 2 } }\n" +
      "const c: Box<Box<Box<i32>>> = { v: { v: { v: 3 } } }\n" +
      "const d = a is Box<i32> == true\n" +
      "const e = b is Box<Box<i32>> == true\n" +
      "let x = 1\n" +
      ops.map((op) => `x ${op}= a.v + 1\n`).join("");
    const r = await run([], src);
    if (r.code !== 0 || r.out !== want) {
      throw new Error(`want:\n${want}\ngot (code ${r.code}):\n${r.out}${r.err}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`compound formatting not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: an empty lambda body stays `() => {}`, bound and passed as a callback",
  ignore: !ENABLED,
  fn: async () => {
    // It used to print as `() => {` / a blank line / `}`, which read as a body with a
    // statement missing. A body holding only a comment still expands, keeping the comment.
    const src = "const g = () => {}\n" +
      "function each(xs: i32[], cb: (i32) => void) { for x in xs { cb(x) } }\n" +
      "each([1], (_x) => {})\n" +
      "each([2], (_x) => {\n  // nothing\n})\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    for (const want of ["const g = () => {}\n", "each([1], (_x) => {})\n", "  // nothing\n"]) {
      if (!r.out.includes(want)) throw new Error(`want ${JSON.stringify(want)} in:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`empty-lambda formatting not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a `;`-joined one-liner is preserved when it fits, expanded when it overflows",
  ignore: !ENABLED,
  fn: async () => {
    // A short guard one-liner + a short top-level `;`-run are PRESERVED; an over-width
    // `;`-run is expanded to one statement per line; statements on SEPARATE source lines
    // are NEVER joined (we don't introduce `;`).
    const src =
      "function f(x: i32): i32 {\n" +
      "  if x > 0 { print(\"p\"); return 1 }\n" +
      "  return 0\n" +
      "}\n" +
      "const a = 1; const b = 2\n" +
      "print(aaaaaaaaaaaaaaaaaaaa); print(bbbbbbbbbbbbbbbbbbbb); print(cccccccccccccccccccc); print(d)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes('if x > 0 { print("p"); return 1 }')) {
      throw new Error(`short guard one-liner not preserved:\n${r.out}`);
    }
    if (!r.out.includes("const a = 1; const b = 2")) {
      throw new Error(`short top-level ;-run not preserved:\n${r.out}`);
    }
    // The over-width run must FULLY expand — no partial regroup of the tail.
    if (/print\(bbbbbbbbbbbbbbbbbbbb\); print\(/.test(r.out)) {
      throw new Error(`over-width ;-run was not fully expanded:\n${r.out}`);
    }
    if (!/print\(aaaaaaaaaaaaaaaaaaaa\)\n/.test(r.out)) {
      throw new Error(`over-width ;-run did not expand to one per line:\n${r.out}`);
    }
    // Idempotent.
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`; formatting not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a `match` renders one arm per line (or-patterns, wildcard), idempotent",
  ignore: !ENABLED,
  fn: async () => {
    // A `match` written across lines normalizes to one arm per line; one written on one line
    // stays there when it fits (docs/architecture/fmt.md, the width rule). Or-patterns keep
    // ` | `, the `_` wildcard is preserved, and re-formatting is a no-op.
    const src =
      "type K = \"a\" | \"b\" | \"c\"\n" +
      "function rank(k: K): i32 {\n" +
      "  match k { \"a\" => 1\n" +
      "    \"b\" | \"c\" => 2 }\n" +
      "}\n" +
      "function tag(k: K): i32 {\n" +
      "  match k { \"a\" => 1 _ => 9 }\n" +
      "}\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/match k \{\n {4}"a" => 1\n {4}"b" \| "c" => 2\n {2}\}/.test(r.out)) {
      throw new Error(`match not formatted one-arm-per-line with or-pattern:\n${r.out}`);
    }
    if (!r.out.includes('function tag(k: K): i32 { match k { "a" => 1, _ => 9 } }\n')) {
      throw new Error(`one-line match with its wildcard arm not kept on one line:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`match formatting not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: integer `match` arms keep their lexeme, sign and or-group (D1572)",
  ignore: !ENABLED,
  fn: async () => {
    // An integer-literal pattern is a `NumLit` (or a `Unary "-"` over one), not the `IsExpr` a
    // TYPE pattern is, so it renders through `expr` rather than `matchPatFmt`'s verbatim-slice
    // arm. Two things that path must not do: RE-BASE the lexeme (`0x10` printed as `16` is a
    // different file from the one the user wrote) and DROP the sign (`-1` printed as `1` is a
    // different PROGRAM). Both are asserted, then idempotency, then that the formatted text
    // still runs and prints what the original did — a round-trip that only compares text
    // cannot tell a preserved arm from a silently rewritten one.
    const src = "function len(id: i32): i32 {\n" +
      "  return match id { 0x10 => 14\n" +
      "    0x12 | 0x13 => 30\n" +
      "    -1 => 99 _ => 0 }\n" +
      "}\n" +
      "print(len(0x10))\n" +
      "print(len(0x13))\n" +
      "print(len(-1))\n" +
      "print(len(7))\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/ {4}0x10 => 14\n/.test(r.out)) {
      throw new Error(`hex arm lexeme not preserved:\n${r.out}`);
    }
    if (!/ {4}0x12 \| 0x13 => 30\n/.test(r.out)) {
      throw new Error(`integer or-group arm not preserved:\n${r.out}`);
    }
    if (!/ {4}-1 => 99\n/.test(r.out)) {
      throw new Error(`negative arm lost its sign:\n${r.out}`);
    }
    if (!/ {4}_ => 0\n/.test(r.out)) {
      throw new Error(`wildcard arm not preserved:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`integer match formatting not idempotent:\n${r2.out}`);
    }
    const dir = await makeTempDir({ prefix: "vl_fmt_intmatch_" });
    try {
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, r.out);
      const cmd = new Deno.Command(VL, {
        args: ["run", f, "--compiler", COMPILER],
        stdout: "piped",
        stderr: "piped",
        env: nativeEnv({ NO_COLOR: "1" }),
      });
      const { code, stdout, stderr } = await cmd.output();
      const out = new TextDecoder().decode(stdout);
      if (code !== 0) {
        throw new Error(
          `formatted integer match does not run: ${new TextDecoder().decode(stderr)}`,
        );
      }
      if (out !== "14\n30\n99\n0\n") {
        throw new Error(`formatted integer match changed the answers: ${out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a `match` arm's payload clause round-trips and canonicalizes its spacing",
  ignore: !ENABLED,
  fn: async () => {
    // A payload-binding clause (`Move{x, y}`, phase 2b) is NOT part of the pattern node's source
    // span — the pattern's `IsExpr` is minted before the clause is parsed — so a formatter that
    // renders the pattern from its verbatim slice DELETES every binding from the file. That is a
    // silent miscompile of the user's source, not a cosmetic drift, which is why this asserts the
    // clause SURVIVES before it asserts anything about spacing.
    const src = "type Move = { x: i32, y: i32 }\n" +
      "type Attack = { target: string }\n" +
      "type Cmd = Move | Attack\n" +
      "function f(c: Cmd) {\n" +
      "  return match c {\n" +
      "    Move{x,y} => x + y\n" +
      "    Attack{ target , } => target.length\n" +
      "  }\n" +
      "}\n" +
      "print(f({ x: 1, y: 2 }))\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/ {4}Move\{x, y\} => x \+ y\n/.test(r.out)) {
      throw new Error(`payload clause dropped or not canonicalized:\n${r.out}`);
    }
    if (!/ {4}Attack\{target\} => target\.length\n/.test(r.out)) {
      throw new Error(`trailing-comma payload clause not canonicalized:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`payload clause formatting not idempotent:\n${r2.out}`);
    }
    // The formatted source must still MEAN the same thing: re-checking it is what catches a
    // clause that round-tripped as text but lost a binding.
    const dir = await makeTempDir({ prefix: "vl_fmt_bind_" });
    try {
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, r.out);
      const chk = new Deno.Command(VL, {
        args: ["check", f, "--compiler", COMPILER],
        stdout: "piped",
        stderr: "piped",
        env: nativeEnv({ NO_COLOR: "1" }),
      });
      const { code, stdout } = await chk.output();
      if (code !== 0) {
        throw new Error(
          `formatted output no longer checks:\n${new TextDecoder().decode(stdout)}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: -w rewrites a drifted file in place (idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, UNFORMATTED);
      const r = await run(["-w", f]);
      if (r.code !== 0) throw new Error(`-w exited ${r.code}:\n${r.err}`);
      if ((await Deno.readTextFile(f)) !== FORMATTED) {
        throw new Error("file should be formatted in place after -w");
      }
      // Re-running --check sees no drift.
      const chk = await run(["--check", f]);
      if (chk.code !== 0) throw new Error(`expected clean --check after -w, got ${chk.code}:\n${chk.err}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: preserves `export` on type decls + doesn't duplicate field comments (idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/t.vl`;
      // An exported type with a trailing comment on its opening line + a field
      // comment — the two constructs the formatter used to mishandle (drop the
      // `export`, and re-emit the inline comments as own-line copies each pass).
      const src =
        "export type T = {                 // a T\n  a: i32, // first\n  b: i32,\n}\nprint(0)\n";
      await Deno.writeTextFile(f, src);
      const once = await run([f]);
      if (once.code !== 0) throw new Error(`fmt failed: ${once.err}`);
      if (!once.out.includes("export type T")) {
        throw new Error(`export dropped from type decl:\n${once.out}`);
      }
      const comments = (once.out.match(/\/\//g) ?? []).length;
      if (comments !== 2) {
        throw new Error(`expected exactly 2 comments (no duplication), got ${comments}:\n${once.out}`);
      }
      // Idempotent: formatting the formatted output is a no-op.
      const f2 = `${dir}/t2.vl`;
      await Deno.writeTextFile(f2, once.out);
      const twice = await run([f2]);
      if (twice.out !== once.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${once.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: an over-width union/struct type decl wraps one member/field per line (comments stay long; idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    // A union whose CODE exceeds 80 cols wraps with the first member on the `=`
    // line and each remaining member on its own `| …` line (the form the parser
    // accepts). A struct record wraps one field per line with a trailing comma and
    // the decl's trailing comment on the `}`. A decl that fits in code but only
    // overflows via a trailing COMMENT is left on one line (comments may be long).
    const src =
      "export type K = \"aa\" | \"bb\" | \"cc\" | \"dd\" | \"ee\" | \"ff\" | \"gg\" | \"hh\" | \"ii\" | \"jj\" | \"kk\" | \"ll\"\n" +
      "export type R = { aaaaaaaa: i32, bbbbbbbb: string, cccccccc: i32, dddddddd: string, ee: i32 } // a record\n" +
      "type Short = { a: i32, b: i32 } // this short decl is only long because of THIS trailing comment xxxxxx\n" +
      "print(0)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    // Union: first member on the `=` line, rest as `  | "…"`.
    if (!/export type K = "aa"\n {2}\| "bb"\n {2}\| "cc"\n/.test(r.out)) {
      throw new Error(`union not wrapped one-member-per-line:\n${r.out}`);
    }
    // Struct: one field per line, trailing comma, comment on the `}`.
    if (!/export type R = \{\n {2}aaaaaaaa: i32,\n/.test(r.out)) {
      throw new Error(`struct not wrapped one-field-per-line:\n${r.out}`);
    }
    if (!/ {2}ee: i32,\n\} \/\/ a record\n/.test(r.out)) {
      throw new Error(`struct close/comment not on the } line:\n${r.out}`);
    }
    // Comment-only-over-width decl stays on one line.
    if (!/type Short = \{ a: i32, b: i32 \} \/\/ this short decl/.test(r.out)) {
      throw new Error(`comment-only-over-width decl should NOT wrap:\n${r.out}`);
    }
    // No wrapped CODE line exceeds 80 (comments excluded).
    for (const line of r.out.split("\n")) {
      const code = line.replace(/\s*\/\/.*$/, "");
      if (code.length > 80) throw new Error(`over-width code line remains: ${line}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`type-decl wrapping not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a wrapped object literal indents fields/`}` to its own depth (no over- or under-indent)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // Each object is wide enough to force the multi-line (wrapped) form. The
      // statement is one indent deep (a function body) and the value is also
      // nested one object deep, exercising both directions the indent used to
      // drift: emitMultiline double-counting the statement indent (fields landed
      // at col 6, `}` at col 4) and a nested field value never deepening (it
      // landed back at col 2/0).
      const f = `${dir}/w.vl`;
      const src =
        "function f(): void {\n" +
        "  const body = { onefield: 1, twofield: 2, threefield: 3, fourfield: 4, fivefield: 5, sixfield: 6 }\n" +
        "  const wrap = { outerkey: { alphaval: 1, betaval: 2, gammaval: 3, deltaval: 4, epsival: 5, zeta: 6 } }\n" +
        "}\n";
      await Deno.writeTextFile(f, src);
      const once = await run([f]);
      if (once.code !== 0) throw new Error(`fmt failed: ${once.err}`);
      // `body`'s fields sit one level past `const body` (col 4), its `}` aligns
      // with the declaration (col 2). Col 6 / col 4 is the over-indent bug.
      if (!once.out.includes("\n    onefield: 1,\n") || !once.out.includes("\n  }\n")) {
        throw new Error(`expected fields at col 4, \`}\` at col 2, got:\n${once.out}`);
      }
      if (once.out.includes("\n      onefield: 1,")) {
        throw new Error(`over-indented fields (col 6):\n${once.out}`);
      }
      // The nested `outerkey` value deepens by one level: its key at col 4, its
      // own fields at col 6, its `}` at col 4 (vs the under-indent bug that put
      // them back at col 2 / col 0).
      if (
        !once.out.includes("\n    outerkey: {\n") ||
        !once.out.includes("\n      alphaval: 1,\n") ||
        !once.out.includes("\n    },\n")
      ) {
        throw new Error(`nested object did not deepen correctly:\n${once.out}`);
      }
      // Idempotent.
      const f2 = `${dir}/w2.vl`;
      await Deno.writeTextFile(f2, once.out);
      const twice = await run([f2]);
      if (twice.out !== once.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${once.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: aligns a trailing-comment run only when the author signals intent (≥2 spaces)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // First run: some line has ≥2 spaces before `//` → alignment intent, so the
      // run aligns to (widest fitting code)+1. A comment-LESS line is tolerated; a
      // line too wide for the 80-col budget keeps one space and doesn't drag the
      // column. Second run (blank-separated): all one space → no intent → left as
      // written, so unequal-width lines do NOT get force-aligned.
      const wide = "const " + "x".repeat(72) + " = 0"; // 82-col code, over the budget
      const f = `${dir}/c.vl`;
      const src =
        "const aaa = 1  // first\n" +     // 2 spaces → signals intent
        "const noComment = 5\n" +
        "const c = 3  // third\n" +
        `${wide} // outlier\n` +
        "print(0)\n" +
        "\n" +
        "const dd = 1 // x\n" +           // 1 space, on its own run
        "const eeeee = 22 // y\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      // Run 1 aligns to column 14 (widest fitting code `const aaa = 1` = 13).
      if (
        !r.out.includes("const aaa = 1 // first\n") ||      // 13 + 1 space
        !r.out.includes("const c = 3   // third\n")         // 11 + 3 spaces → col 14
      ) {
        throw new Error(`intent run not aligned to column 14:\n${r.out}`);
      }
      if (!r.out.includes("const noComment = 5\n")) {
        throw new Error(`comment-less line altered:\n${r.out}`);
      }
      if (!r.out.includes(`${wide} // outlier\n`)) {
        throw new Error(`outlier line should keep a single space:\n${r.out}`);
      }
      // Run 2: one space, differing widths — NOT force-aligned.
      if (!r.out.includes("const dd = 1 // x\n") || !r.out.includes("const eeeee = 22 // y\n")) {
        throw new Error(`one-space run should be left as written:\n${r.out}`);
      }
      // Idempotent.
      const f2 = `${dir}/c2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`alignment not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// ── list-literal layout (#2814) ──────────────────────────────────────────────
// A list literal that does not fit one line is FILLED — as many scalar literals per
// continuation line as fit the 80-column budget — with ONE intent rule: rows the author
// already wrote, two or more of them and every row the same width, are kept exactly: a
// 2-D table written as a 1-D list, or (width one) a list written one member per line so
// that two changes adding different members merge. Anything holding a
// struct, closure, nested list or any non-literal element stays one per line, and so does
// a literal carrying a comment, which pins the rows around it. There is no opt-out.

Deno.test({
  name: "vl-fmt: an over-wide list of scalar literals fills, and the filled text still runs",
  ignore: !ENABLED,
  fn: async () => {
    const src =
      "const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]\n" +
      "print(xs.length)\n" +
      "print(xs[24])\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes("const xs = [\n  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,\n  23, 24, 25,\n]\n")) {
      throw new Error(`scalar list did not fill:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`fill not idempotent:\n${r2.out}`);
    // Text equality cannot tell a filled list from a re-spelled one — run it.
    const dir = await makeTempDir({ prefix: "vl_fmt_fill_" });
    try {
      const f = `${dir}/a.vl`;
      await Deno.writeTextFile(f, r.out);
      const ran = await runOn("run", f);
      if (ran.code !== 0) throw new Error(`filled list does not run: ${ran.err}`);
      if (ran.out !== "25\n25\n") throw new Error(`filled list changed the answers: ${ran.out}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: uniform author rows are kept exactly, even when the list would fit one line",
  ignore: !ENABLED,
  fn: async () => {
    // A 4×4 identity matrix written as a 1-D list. It fits on one line, and collapsing it
    // is exactly what the intent rule exists to prevent — the row width is read before the
    // one-line form is tried.
    const src =
      "const eye = [\n" +
      "  1, 0, 0, 0,\n" +
      "  0, 1, 0, 0,\n" +
      "  0, 0, 1, 0,\n" +
      "  0, 0, 0, 1,\n" +
      "]\n" +
      "print(eye[5])\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes("const eye = [\n  1, 0, 0, 0,\n  0, 1, 0, 0,\n  0, 0, 1, 0,\n  0, 0, 0, 1,\n]\n")) {
      throw new Error(`uniform rows were not kept:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`kept rows not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a list and an or-pattern arm written one member per line stay one per line",
  ignore: !ENABLED,
  fn: async () => {
    const src =
      "type A = { a: i32 }\n" +
      "type B = { b: i32 }\n" +
      "type C = { c: i32 }\n" +
      "type U = A\n  | B\n  | C\n" +
      "const ks = [\n  \"A\",\n  \"B\",\n  \"C\",\n]\n" +
      "function f(u: U): i32 {\n  return match u {\n    A |\n    B => 1\n    C => 2\n  }\n}\n" +
      "function g(u: U): i32 {\n  return match u {\n    A | B => 1\n    C => 2\n  }\n}\n" +
      "print(ks.length + f({ c: 0 }) + g({ a: 0 }))\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes("const ks = [\n  \"A\",\n  \"B\",\n  \"C\",\n]\n")) {
      throw new Error(`one-per-line list was refilled:\n${r.out}`);
    }
    if (!r.out.includes("    A |\n      B => 1\n")) {
      throw new Error(`one-per-line or-patterns were joined:\n${r.out}`);
    }
    if (!r.out.includes("    A | B => 1\n")) {
      throw new Error(`one-line or-patterns were split:\n${r.out}`);
    }
    if (!r.out.includes("type U = A\n  | B\n  | C\n")) {
      throw new Error(`one-per-line type union was reflowed:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`one-per-line not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: the price — a list wrapped one per line for wide items keeps that layout once they shrink",
  ignore: !ENABLED,
  fn: async () => {
    // Wide items fill one per line; shortening them leaves a one-per-line list, which the
    // width-one rule keeps rather than refilling onto one line.
    const wide = "x".repeat(50);
    const src = `const ws = ["${wide}a", "${wide}b", "${wide}c"]\nprint(ws.length)\n`;
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes(`const ws = [\n  "${wide}a",\n  "${wide}b",\n  "${wide}c",\n]\n`)) {
      throw new Error(`wide list did not wrap one per line:\n${r.out}`);
    }
    const shrunk = r.out.replaceAll(wide, "");
    const r2 = await run([], shrunk);
    if (r2.code !== 0) throw new Error(`fmt failed: ${r2.err}`);
    if (r2.out !== shrunk) throw new Error(`shrunk one-per-line list was refilled:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: rows of unequal width are not an intent signal — the list fills",
  ignore: !ENABLED,
  fn: async () => {
    const src = "const r = [\n  1, 2, 3,\n  4, 5,\n  6, 7, 8, 9,\n]\nprint(r.length)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes("const r = [1, 2, 3, 4, 5, 6, 7, 8, 9]\n")) {
      throw new Error(`ragged rows were kept:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`ragged fill not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a list holding a struct, a nested list or a name stays one per line",
  ignore: !ENABLED,
  fn: async () => {
    const src =
      "const objs = [{ a: 1, b: 2 }, { a: 3, b: 4 }, { a: 5, b: 6 }, { a: 7, b: 8 }, { a: 9, b: 10 }]\n" +
      "const nest = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 15], [16, 17, 18]]\n" +
      "const one = 1\n" +
      "const refs = [one, one, one, one, one, one, one, one, one, one, one, one, one, one]\n" +
      "print(objs.length + nest.length + refs.length)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes("const objs = [\n  { a: 1, b: 2 },\n  { a: 3, b: 4 },\n")) {
      throw new Error(`struct elements were filled:\n${r.out}`);
    }
    if (!r.out.includes("const nest = [\n  [1, 2, 3, 4, 5],\n  [6, 7, 8, 9, 10],\n")) {
      throw new Error(`nested-list elements were filled:\n${r.out}`);
    }
    if (!r.out.includes("const refs = [\n  one,\n  one,\n")) {
      throw new Error(`identifier elements were filled:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`one-per-line not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a list that fits one line is left on one line",
  ignore: !ENABLED,
  fn: async () => {
    const src = "const s = [1, 2, 3]\nconst t = [\"a\", \"b\"]\nprint(s.length + t.length)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (r.out !== src) throw new Error(`a fitting list was reflowed:\n${r.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a comment inside a list literal pins its row (D1776)",
  ignore: !ENABLED,
  fn: async () => {
    // No reflow can place an expression-interior comment, and the old one handed it back
    // to the statement printer, which emitted it AFTER the whole declaration — the comment
    // then documented the next statement. A literal carrying one is reproduced from source
    // instead, so every row, the commented one included, stays exactly where it was.
    const src =
      "const c = [\n" +
      "  111111111, 222222222,\n" +
      "  // the second row\n" +
      "  333333333, 444444444,\n" +
      "  555555555, 666666666,\n" +
      "  777777777, 888888888,\n" +
      "]\n" +
      "function f(): i32 {\n" +
      "  const inner = [\n" +
      "    10,\n" +
      "    // a note\n" +
      "    20,\n" +
      "  ]\n" +
      "  return inner[0] + inner[1]\n" +
      "}\n" +
      "const t = [1, 2] // after the list\n" +
      "print(c.length + f() + t.length)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (r.out !== src) throw new Error(`a commented list moved:\n${r.out}`);
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`commented list not idempotent:\n${r2.out}`);
    // The pinned spelling still runs, and prints what the unformatted one did.
    const dir = await makeTempDir({ prefix: "vl_fmt_cmtlist_" });
    try {
      const f = `${dir}/c.vl`;
      await Deno.writeTextFile(f, r.out);
      const ran = await runOn("run", f);
      if (ran.code !== 0) throw new Error(`pinned list does not run: ${ran.err}`);
      if (ran.out !== "40\n") throw new Error(`pinned list changed the answers: ${ran.out}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment inside an object literal or a call's argument list pins its row (D1777)",
  ignore: !ENABLED,
  fn: async () => {
    // The list literal's defect at the other two brackets: the comment was still pending
    // when the construct finished, so the statement printer emitted it after the whole
    // declaration. Three shapes — a comment on its own line inside an object literal,
    // inside a call's argument list, and trailing an element of each.
    const src =
      "function g(x: i32, y: i32): i32 { return x + y }\n" +
      "const o = {\n" +
      "  a: 1,\n" +
      "  // the b field\n" +
      "  b: 2,\n" +
      "}\n" +
      "const t = {\n" +
      "  a: 3, // the a field\n" +
      "  b: 4,\n" +
      "}\n" +
      "const s = g(\n" +
      "  1,\n" +
      "  // the second argument\n" +
      "  2,\n" +
      ")\n" +
      "const u = g(\n" +
      "  5, // the first argument\n" +
      "  6,\n" +
      ")\n" +
      "print(o.a + o.b + t.a + t.b + s + u)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (r.out !== src) throw new Error(`a comment moved out of its construct:\n${r.out}`);
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`pinned comments not idempotent:\n${r2.out}`);
    const dir = await makeTempDir({ prefix: "vl_fmt_cmtgap_" });
    try {
      const f = `${dir}/g.vl`;
      await Deno.writeTextFile(f, r.out);
      const ran = await runOn("run", f);
      if (ran.code !== 0) throw new Error(`pinned construct does not run: ${ran.err}`);
      if (ran.out !== "24\n") throw new Error(`pinned construct changed the answers: ${ran.out}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment INSIDE an element is that element's, and does not freeze the list (D1787)",
  ignore: !ENABLED,
  fn: async () => {
    // The anchor reads the GAPS between items, not the whole span: a lambda body renders
    // itself and already hosts its own comments, so a badly laid out one is still
    // reformatted — in a list element, an object field and a call argument alike.
    const src =
      "function apply1(f: (i32) => i32) { return f(1) }\n" +
      "const zs = [\n" +
      "  (v: i32) => {\n" +
      "        // tripling\n" +
      "        const   w=v*3\n" +
      "        w\n" +
      "  },\n" +
      "]\n" +
      "const ws = apply1((v: i32) => {\n" +
      "      // doubling\n" +
      "      const   u=v*2\n" +
      "      u\n" +
      "})\n" +
      "print(zs[0](1) + ws)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!r.out.includes("    // tripling\n    const w = v * 3\n")) {
      throw new Error(`a list element's own body was frozen verbatim:\n${r.out}`);
    }
    if (!r.out.includes("  // doubling\n  const u = v * 2\n")) {
      throw new Error(`a call argument's own body was frozen verbatim:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) throw new Error(`element-comment layout not idempotent:\n${r2.out}`);
  },
});

Deno.test({
  name: "vl-fmt: a lone wide comment's spacing does not force-align the narrower lines",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // Only the WIDEST line carries ≥2 spaces; the narrower line has one. That is
      // not an alignment signal (you align by padding the SHORTER lines), so the
      // run is left as written — both end at one space.
      const f = `${dir}/r.vl`;
      const src = "const short = 1 // a\nconst longername = 2  // b\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      if (!r.out.includes("const short = 1 // a\n") || !r.out.includes("const longername = 2 // b\n")) {
        throw new Error(`widest line's spacing should not force alignment:\n${r.out}`);
      }
      const f2 = `${dir}/r2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a single-statement while/for body stays inline",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/l.vl`;
      const src =
        "function f(): void {\n" +
        "  while nx < slots.length && slots[nx] >= 0 { nx = nx + 1 }\n" +
        "  for i in 0 to n { sum = sum + i }\n" +
        "}\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      if (!r.out.includes("  while nx < slots.length && slots[nx] >= 0 { nx = nx + 1 }\n")) {
        throw new Error(`while one-liner was expanded:\n${r.out}`);
      }
      if (!r.out.includes("  for i in 0 to n { sum = sum + i }\n")) {
        throw new Error(`for one-liner was expanded:\n${r.out}`);
      }
      const f2 = `${dir}/l2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment inside a block stays in that block (no leak into the next branch)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // The then-branch holds ONLY a comment; the else-if branch has a statement.
      // The comment used to leak out of the empty branch and reappear inside the
      // following `else if` branch (it bound to the next emitted statement).
      const f = `${dir}/c.vl`;
      const src =
        "function classify(seg: string): i32 {\n" +
        "  if seg == \"\" {\n" +
        "    // skip\n" +
        "  } else if seg == \"..\" {\n" +
        "    pop()\n" +
        "  }\n" +
        "  0\n" +
        "}\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      // The comment sits in the then-branch (right after its `{`), NOT above pop().
      if (!r.out.includes("if seg == \"\" {\n    // skip\n  } else if")) {
        throw new Error(`comment not kept in the then-branch:\n${r.out}`);
      }
      if (r.out.includes("// skip\n    pop()")) {
        throw new Error(`comment leaked into the else-if branch:\n${r.out}`);
      }
      // Idempotent.
      const f2 = `${dir}/c2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: an overflowing if/while condition wraps in forced parens (idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // A condition too wide for one line wraps Prettier-style: `if (` / one
      // operand per line / `) {`, so the `)` row separates the condition from the
      // body. fmt ADDS the parens, so the re-parse sees a `Paren` node — the
      // formatter peels one layer before re-wrapping, keeping it idempotent. A
      // short condition stays inline.
      const f = `${dir}/c.vl`;
      const src =
        "function f(): void {\n" +
        "  if aaaaaaaaaa && bbbbbbbbbb && cccccccccc && dddddddddd && eeeeeeeeee && ffffffffff {\n" +
        "    step()\n" +
        "  }\n" +
        "  if short {\n" +
        "    g()\n" +
        "  }\n" +
        "}\n";
      await Deno.writeTextFile(f, src);
      const once = await run([f]);
      if (once.code !== 0) throw new Error(`fmt failed: ${once.err}`);
      // Paren form: `if (` then operands at +4, each after the first led by its
      // operator, then `) {`.
      if (
        !once.out.includes("  if (\n") ||
        !once.out.includes("\n    aaaaaaaaaa\n") ||
        !once.out.includes("\n    && bbbbbbbbbb\n") ||
        !once.out.includes("\n    && ffffffffff\n") ||
        !once.out.includes("\n  ) {\n")
      ) {
        throw new Error(`condition did not wrap in forced parens:\n${once.out}`);
      }
      // The short condition stays inline (no parens added).
      if (!once.out.includes("if short {")) {
        throw new Error(`short condition should stay inline:\n${once.out}`);
      }
      // Idempotent across the added-paren round-trip.
      const f2 = `${dir}/c2.vl`;
      await Deno.writeTextFile(f2, once.out);
      const twice = await run([f2]);
      if (twice.out !== once.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${once.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a single-statement function body stays inline; a compound one expands",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/f.vl`;
      const src =
        "export function rbyteLen(): i32 { return W.bytes.length }\n" +
        "function big(): i32 {\n  const x = 1\n  return x\n}\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      // The single-expression body is kept on one line (not expanded).
      if (!r.out.includes("export function rbyteLen(): i32 { return W.bytes.length }\n")) {
        throw new Error(`inline body was expanded:\n${r.out}`);
      }
      // The two-statement body stays multi-line.
      if (!r.out.includes("function big(): i32 {\n  const x = 1\n")) {
        throw new Error(`compound body should stay multi-line:\n${r.out}`);
      }
      const f2 = `${dir}/f2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: keeps a single blank line between/around comments (idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/b.vl`;
      // A blank separates a section header from the comment after it, and the
      // last comment from the code; consecutive comments with no blank stay
      // grouped. These separators used to be dropped.
      const src =
        "// section header\n\n// detail comment\nconst a = 1\n\n// group one\n// group two\nconst b = 2\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      if (!r.out.includes("// section header\n\n// detail comment\n")) {
        throw new Error(`blank between comments dropped:\n${r.out}`);
      }
      if (!r.out.includes("// group one\n// group two\n")) {
        throw new Error(`grouped comments wrongly separated:\n${r.out}`);
      }
      const f2 = `${dir}/b2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a function header wraps its params when the whole line overflows",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // The header is 84 cols including `export ` and ` {` — over the budget — so
      // the params wrap one-per-line with `): T {` on its own row. A short header
      // stays inline. (The width check used to omit `export ` + ` {`.)
      const f = `${dir}/f.vl`;
      const src =
        "export function mkLet(kw: string, name: string, ty: i32, init: i32, pos: i32): i32 {\n" +
        "  addNode(n)\n" +
        "}\n" +
        "function short(a: i32, b: i32): i32 { return a + b }\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      const wrapped =
        "export function mkLet(\n" +
        "  kw: string,\n  name: string,\n  ty: i32,\n  init: i32,\n  pos: i32,\n" +
        "): i32 {\n";
      if (!r.out.includes(wrapped)) {
        throw new Error(`params did not wrap one-per-line:\n${r.out}`);
      }
      if (!r.out.includes("function short(a: i32, b: i32): i32 { return a + b }\n")) {
        throw new Error(`short header should stay inline:\n${r.out}`);
      }
      const f2 = `${dir}/f2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: an else-if chain of single-statement clauses keeps one line when written on one, else one clause per line",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // Every clause body is one simple statement: a chain written on one line that fits stays
      // on one line (docs/architecture/fmt.md, the width rule); written across lines it takes
      // the per-clause layout (`else` on its own line, which the parser accepts). A clause with
      // a compound body falls back to the stable block layout.
      const one = `${dir}/one.vl`;
      const chain = "  if rc == 1 { s = 1 } else if rc == 2 { s = 2 } else { s = 3 }\n";
      await Deno.writeTextFile(one, "function f(rc: i32): i32 {\n  let s = 0\n" + chain + "  s\n}\n");
      const r1 = await run([one]);
      if (r1.code !== 0) throw new Error(`fmt failed: ${r1.err}`);
      if (!r1.out.includes(chain)) {
        throw new Error(`a one-line chain that fits did not stay one line:\n${r1.out}`);
      }
      const f = `${dir}/c.vl`;
      const src =
        "function f(rc: i32): i32 {\n" +
        "  let s = 0\n" +
        "  if rc == 1 { s = 1 } else if rc == 2 {\n    s = 2\n  } else { s = 3 }\n" +
        "  s\n" +
        "}\n";
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
      if (!r.out.includes("  if rc == 1 { s = 1 }\n  else if rc == 2 { s = 2 }\n  else { s = 3 }\n")) {
        throw new Error(`chain did not render per-clause:\n${r.out}`);
      }
      // A compound clause stays in block form.
      const g = `${dir}/g.vl`;
      const gsrc =
        "function g(rc: i32): i32 {\n" +
        "  let s = 0\n" +
        "  if rc == 1 { s = 1 } else if rc == 2 { s = 2\n    s = s + 1 }\n" +
        "  s\n" +
        "}\n";
      await Deno.writeTextFile(g, gsrc);
      const rg = await run([g]);
      if (rg.code !== 0) throw new Error(`fmt failed: ${rg.err}`);
      if (!rg.out.includes("  if rc == 1 {\n    s = 1\n  } else if rc == 2 {\n")) {
        throw new Error(`compound clause should use block form:\n${rg.out}`);
      }
      // Idempotent.
      const f2 = `${dir}/c2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: --check over a directory flags drift on stderr and exits nonzero",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      await Deno.writeTextFile(`${dir}/ok.vl`, FORMATTED);
      await Deno.mkdir(`${dir}/sub`);
      await Deno.writeTextFile(`${dir}/sub/bad.vl`, UNFORMATTED);
      const r = await run(["--check", dir]);
      if (r.code !== 1) throw new Error(`expected exit 1, got ${r.code}:\n${r.err}`);
      if (!r.err.includes(`${dir}/sub/bad.vl: not formatted`)) {
        throw new Error(`expected drift line for sub/bad.vl, got:\n${r.err}`);
      }
      if (r.err.includes(`${dir}/ok.vl`)) {
        throw new Error(`the already-formatted file must not be flagged:\n${r.err}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: an over-width call / `+`-chain wraps at its indent (one arg / operand per line, idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // The width check accounts for the leading indent, so a call (or `+`-chain)
      // that only overflows because it is nested wraps: a call breaks to one
      // argument per line with a trailing comma and `)` on its own line; a `+`-chain
      // breaks at the operators (operator LEADING each continuation line), a `-` link
      // included, since a line that begins with `- ` continues the one above (D3698). A
      // string literal that can't be split stays long, but the call
      // AROUND it still wraps.
      const f = `${dir}/w.vl`;
      const src =
        "function emitMapSet(a: i32, b: i32, c: i32, d: i32, e: i32): i32 { return a }\n" +
        "function foo(targetLonger: i32, fnIxLonger: i32): i32 {\n" +
        "  if targetLonger > 0 {\n" +
        "    return emitMapSet(targetLonger, targetLonger, targetLonger, targetLonger, fnIxLonger)\n" +
        "  }\n" +
        "  0\n" +
        "}\n" +
        "function g(): string {\n" +
        "  let resultValue = \"alpha\" + \"beta\" + \"gamma\" + \"delta\" + \"epsilon\" + \"zeta\" + \"eta\"\n" +
        "  resultValue\n" +
        "}\n" +
        "function h(alphaLonger: i32, betaLonger: i32, gammaLonger: i32): i32 {\n" +
        "  const differenceValue = alphaLonger + betaLonger - gammaLonger + alphaLonger - betaLonger\n" +
        "  differenceValue\n" +
        "}\n";
      await Deno.writeTextFile(f, src);
      const once = await run([f]);
      if (once.code !== 0) throw new Error(`fmt failed: ${once.err}`);
      // The over-width call breaks one arg per line, trailing comma, `)` on its own
      // line at the statement's own indent.
      if (
        !once.out.includes("    return emitMapSet(\n") ||
        !once.out.includes("\n      targetLonger,\n") ||
        !once.out.includes("\n      fnIxLonger,\n") ||
        !once.out.includes("\n    )\n")
      ) {
        throw new Error(`over-width call did not wrap one-arg-per-line:\n${once.out}`);
      }
      // The over-width `+`-chain breaks at the operators (operator leading).
      if (
        !once.out.includes("  let resultValue = \"alpha\"\n") ||
        !once.out.includes("\n    + \"beta\"\n") ||
        !once.out.includes("\n    + \"eta\"\n")
      ) {
        throw new Error(`over-width \`+\`-chain did not wrap at operators:\n${once.out}`);
      }
      // A chain holding `-` leads with its operators too: `- betaLonger` with the space
      // continues the line above (D3698).
      if (
        !once.out.includes("  const differenceValue = alphaLonger\n") ||
        !once.out.includes("\n    - gammaLonger\n") ||
        !once.out.includes("\n    + alphaLonger\n") ||
        !once.out.includes("\n    - betaLonger\n")
      ) {
        throw new Error(`a \`-\` chain did not lead with its operators:\n${once.out}`);
      }
      // No emitted non-comment, non-string line exceeds 80 columns.
      for (const line of once.out.split("\n")) {
        const code = line.replace(/\s*\/\/.*$/, "");
        if (code.length > 80 && !/"/.test(code)) {
          throw new Error(`line over 80 cols after wrap:\n${line}`);
        }
      }
      // Idempotent across the wrap.
      const f2 = `${dir}/w2.vl`;
      await Deno.writeTextFile(f2, once.out);
      const twice = await run([f2]);
      if (twice.out !== once.out) {
        throw new Error(`fmt not idempotent:\n--- once ---\n${once.out}\n--- twice ---\n${twice.out}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment in a non-collapsible if-expression branch keeps its line structure (no corruption, idempotent)",
  ignore: !ENABLED,
  fn: async () => {
    // The N2 repro: collapsing this branch onto one line would put `log(1)`,
    // `1`, AND the closing brace behind the `//` — commenting them out and
    // producing unparseable output. The formatter must keep the slice's line
    // structure instead.
    const src =
      "function pick(c: boolean): i32 {\n" +
      "  const x = if c {\n" +
      "    // pick one\n" +
      "    log(1)\n" +
      "    1\n" +
      "  } else {\n" +
      "    2\n" +
      "  }\n" +
      "  return x\n" +
      "}\n" +
      "function log(n: i32) { print(n) }\n" +
      "print(pick(true))\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    // The corruption: the comment swallowing the code that follows it.
    if (/\/\/ pick one .*log\(1\)/.test(r.out)) {
      throw new Error(`comment swallowed the branch body:\n${r.out}`);
    }
    // The comment stays on its own line, the branch body on the next.
    if (!/\/\/ pick one\n\s*log\(1\)\n/.test(r.out)) {
      throw new Error(`comment/body line structure not preserved:\n${r.out}`);
    }
    // Exactly one copy of the comment (not re-emitted after the statement too).
    const copies = (r.out.match(/\/\/ pick one/g) ?? []).length;
    if (copies !== 1) {
      throw new Error(`expected exactly 1 comment copy, got ${copies}:\n${r.out}`);
    }
    // Idempotent — and the re-format also proves the output still parses.
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`);
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment in a collapsible if-expression branch stays anchored (no relocation below the statement)",
  ignore: !ENABLED,
  fn: async () => {
    // The collapsible variant: without the comment this if-expression would
    // fold to `if c then 1 else 2`; with it, folding would tear the comment off
    // its branch and dump it below the statement. It must stay put.
    const src =
      "function pick(c: boolean): i32 {\n" +
      "  const x = if c {\n" +
      "    // pick one\n" +
      "    1\n" +
      "  } else {\n" +
      "    2\n" +
      "  }\n" +
      "  return x\n" +
      "}\n" +
      "print(pick(true))\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/\/\/ pick one\n\s*1\n/.test(r.out)) {
      throw new Error(`comment not anchored above its branch value:\n${r.out}`);
    }
    if (/return x\n[\s\S]*\/\/ pick one/.test(r.out)) {
      throw new Error(`comment relocated below the statement:\n${r.out}`);
    }
    const copies = (r.out.match(/\/\/ pick one/g) ?? []).length;
    if (copies !== 1) {
      throw new Error(`expected exactly 1 comment copy, got ${copies}:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`);
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment in a statement-position if branch is unchanged (regression guard)",
  ignore: !ENABLED,
  fn: async () => {
    // Statement-position `if` prints structurally (not via the slice fallback);
    // its comment handling must be unaffected by the fallback changes.
    const src =
      "const c = true\n" +
      "if c {\n" +
      "  // only\n" +
      "  print(1)\n" +
      "}\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/\/\/ only\n\s*print\(1\)\n/.test(r.out)) {
      throw new Error(`statement-position comment misplaced:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`);
    }
  },
});

// `vl check` runner for the safety-gate tests (the parse/type oracle).
const runCheck = async (path: string): Promise<{ code: number; err: string }> => {
  const cmd = new Deno.Command(VL, {
    args: ["check", path, "--compiler", COMPILER],
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  });
  const { code, stderr } = await cmd.output();
  return { code, err: new TextDecoder().decode(stderr) };
};

Deno.test({
  name: "vl-fmt: unparseable input gets a diagnostic + exit 2 and is never touched",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const bad = "const x =\n";
      const f = `${dir}/bad.vl`;
      await Deno.writeTextFile(f, bad);
      // Plain stdout mode: nothing printed, a stderr note, exit 2.
      const plain = await run([f]);
      if (plain.code !== 2) throw new Error(`expected exit 2, got ${plain.code}:\n${plain.err}`);
      if (plain.out !== "") throw new Error(`expected no stdout for a parse-error file:\n${plain.out}`);
      if (!/parse error/.test(plain.err) || !/not formatted/.test(plain.err)) {
        throw new Error(`expected a parse-error note on stderr:\n${plain.err}`);
      }
      // -w: exit 2, the file is untouched.
      const w = await run(["-w", f]);
      if (w.code !== 2) throw new Error(`expected -w exit 2, got ${w.code}:\n${w.err}`);
      if ((await Deno.readTextFile(f)) !== bad) throw new Error("-w must not touch a parse-error file");
      // --check over a dir with one bad + one drifted file: the parse error
      // outranks drift (exit 2) and BOTH notes surface.
      await Deno.writeTextFile(`${dir}/drift.vl`, UNFORMATTED);
      const chk = await run(["--check", dir]);
      if (chk.code !== 2) throw new Error(`expected --check exit 2, got ${chk.code}:\n${chk.err}`);
      if (!/bad\.vl: parse error/.test(chk.err) || !/drift\.vl: not formatted/.test(chk.err)) {
        throw new Error(`expected both the parse-error and drift notes:\n${chk.err}`);
      }
      // stdin: the input passes through (a mid-pipeline fmt never eats data),
      // with the note + exit 2 carrying the failure.
      const sin = await run([], bad);
      if (sin.code !== 2) throw new Error(`expected stdin exit 2, got ${sin.code}:\n${sin.err}`);
      if (sin.out !== bad) throw new Error(`stdin must pass unparseable input through:\n${sin.out}`);
      if (!/<stdin>.*parse error/.test(sin.err)) {
        throw new Error(`expected a <stdin> parse-error note:\n${sin.err}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: the round-trip gate — `fmt -w` never leaves a valid program broken",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      // A valid program from the formatter's historic worst case (a comment in a
      // non-collapsible if-expression branch — the N2 corruption repro). The
      // invariant under test is the GATE's guarantee, not the printer's output:
      // after `fmt -w` the file must still parse+check — either the printer
      // handled it (exit 0) or the gate kept the original bytes (exit 3, loud
      // note). Silent corruption is the one forbidden outcome.
      const src =
        "function pick(c: boolean): i32 {\n" +
        "  const x = if c {\n" +
        "    // pick one\n" +
        "    log(1)\n" +
        "    1\n" +
        "  } else {\n" +
        "    2\n" +
        "  }\n" +
        "  return x\n" +
        "}\n" +
        "function log(n: i32) { print(n) }\n" +
        "print(pick(true))\n";
      const f = `${dir}/gate.vl`;
      await Deno.writeTextFile(f, src);
      const pre = await runCheck(f);
      if (pre.code !== 0) throw new Error(`fixture must check clean before fmt:\n${pre.err}`);
      const w = await run(["-w", f]);
      if (w.code !== 0 && w.code !== 3) {
        throw new Error(`expected exit 0 (formatted) or 3 (gate), got ${w.code}:\n${w.err}`);
      }
      const after = await Deno.readTextFile(f);
      if (w.code === 3) {
        if (after !== src) throw new Error("gate exit 3 must leave the file byte-identical");
        if (!/formatter produced invalid output — file left unchanged/.test(w.err)) {
          throw new Error(`expected the loud gate note:\n${w.err}`);
        }
      }
      const post = await runCheck(f);
      if (post.code !== 0) {
        throw new Error(`fmt -w broke a valid program (gate failed):\n${after}\n${post.err}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment after the last statement of a body stays inside the closing brace",
  ignore: !ENABLED,
  fn: async () => {
    // Function declaration, arrow-lambda body, and match-arm block: each used to
    // leak a body-final comment past its `}` (after the program's final `}` for
    // a top-level function).
    const src =
      "function f() {\n" +
      "  print(1)\n" +
      "  // done here\n" +
      "}\n" +
      "const g = (n: i32) => {\n" +
      "  print(n)\n" +
      "  // tail\n" +
      "}\n" +
      "type K = \"a\" | \"b\"\n" +
      "function h(k: K): i32 {\n" +
      "  match k {\n" +
      "    \"a\" => {\n" +
      "      print(1)\n" +
      "      // chose a\n" +
      "      1\n" +
      "    }\n" +
      "    _ => 2\n" +
      "  }\n" +
      "}\n" +
      "f()\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/ {2}\/\/ done here\n\}/.test(r.out)) {
      throw new Error(`function-final comment leaked past its }:\n${r.out}`);
    }
    if (!/ {2}\/\/ tail\n\}/.test(r.out)) {
      throw new Error(`lambda-final comment leaked past its }:\n${r.out}`);
    }
    if (!/ {6}\/\/ chose a\n {6}1\n {4}\}/.test(r.out)) {
      throw new Error(`match-arm block comment misplaced:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`);
    }
  },
});

Deno.test({
  name: "vl-fmt: a comment inside an import name list keeps the import verbatim (no corruption, no duplication)",
  ignore: !ENABLED,
  fn: async () => {
    // Reflowing this list onto one line would put the names after the `//` —
    // and the `} from "…"` tail — inside the comment, silently deleting the
    // import. The import must stay as written, the comment emitted exactly once.
    const src =
      "import {\n" +
      "  alpha, // the first\n" +
      "  beta,\n" +
      "} from \"./x\"\n" +
      "print(alpha + beta)\n";
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);
    if (!/import \{\n {2}alpha, \/\/ the first\n {2}beta,\n\} from "\.\/x"/.test(r.out)) {
      throw new Error(`comment-bearing import not kept verbatim:\n${r.out}`);
    }
    const copies = (r.out.match(/\/\/ the first/g) ?? []).length;
    if (copies !== 1) {
      throw new Error(`expected exactly 1 comment copy, got ${copies}:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.out !== r.out) {
      throw new Error(`not idempotent:\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`);
    }
  },
});

// ── the D-FMTDECL pin (#1181) ────────────────────────────────────────────────
// An OVER-WIDTH one-line type decl whose RHS is a `{ … } | { … }` union. The
// parser makes that a `UnionDecl`, not a `TypeDecl` — but `wrapTypeDecl` used to
// re-derive "is this a struct record?" from the rendered text (`body[0] == '{'`),
// said yes, and peeled `body.slice(1, len - 1)` off a body whose first `}` is not
// its last. The result did not re-parse, so `vl fmt` exited 3 ("formatter produced
// invalid output — file left unchanged, please report") on source that `vl check`s
// clean and runs. #1181 threads the parser's own verdict down as `isRecord`.
//
// This is the FORMATTER half of that fix. Its parser half is pinned by
// tests/cases/parser/type-decl-brace-{union,intersection}-multiline.vl, but the
// formatter half cannot live in tests/cases: `tests/` is excluded from the
// `vl fmt --check` gate by construction (scripts/lint-self.sh never passes it in)
// and tests/cases_wasm_*_test.ts has no `@fmt` directive, so no corpus file can
// express "this must FORMAT clean". Hence the pin belongs here, driving `vl fmt`
// end to end. Filed as a hand-off by #1181; this closes it.
//
// The decl must stay over `fmtWidth` (80) on one line or `wrapTypeDecl` is never
// reached and the pin goes inert — the length is asserted, not assumed.
Deno.test({
  name:
    "vl-fmt: an over-width brace-leading union/intersection type decl formats (does not corrupt)",
  ignore: !ENABLED,
  fn: async () => {
    const decl =
      `type Shape = { kind: string, width: i32, height: i32 } | { kind: string, radius: i32, colour: string }`;
    if (decl.length <= 80) {
      throw new Error(
        `the fixture is ${decl.length} cols — under fmtWidth, so wrapTypeDecl is never reached and this pin is inert`,
      );
    }
    for (const src of [`${decl}\nprint("ok")\n`, `${decl.replace(" | ", " & ")}\nprint("ok")\n`]) {
      const r = await run([], src);
      if (r.code !== 0) {
        throw new Error(
          `vl fmt rejected valid source (rc ${r.code}) — the brace-leading decl was corrupted:\n${r.err}`,
        );
      }
      // The formatter's own round-trip guard is what exited 3, so a clean rc
      // already means "re-parses". Assert the decl SURVIVED too: a silently
      // dropped or truncated RHS would also be rc 0.
      const flat = r.out.replace(/\s+/g, " ");
      for (const want of ["type Shape =", "kind: string", "colour: string"]) {
        if (!flat.includes(want)) {
          throw new Error(`fmt lost \`${want}\` from the decl:\n${r.out}`);
        }
      }
      const r2 = await run([], r.out);
      if (r2.code !== 0 || r2.out !== r.out) {
        throw new Error(
          `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
        );
      }
    }
  },
});

// ── the flat-record modifier pin (webcraft P1.2) ─────────────────────────────
// `vl fmt` must not DELETE `flat` from `flat type N = { … }`.
//
// The hazard is structural, not hypothetical. `emitTypeOrUnionDecl` reprints a
// type declaration from a VERBATIM SOURCE SLICE starting at the declaration's
// `pos`, and `pos` was the `type` keyword's start — so a modifier written BEFORE
// `type` sits outside the slice and vanishes. `parseTypeDecl` now starts `pos` at
// the `flat` token instead. Measured, by building the compiler with that one line
// reverted: `vl fmt` silently dropped all four `flat` markers below AND the
// `export` on the second one (`exportPrefix` reads the token immediately before
// `pos`, which had become `flat` rather than `export`), turning checked layouts
// back into plain records at rc 0. A silent downgrade, not a diagnostic.
//
// It cannot live in tests/cases: `tests/` is excluded from the `vl fmt --check`
// gate and cases_wasm_*_test.ts has no `@fmt` directive (see the D-FMTDECL pin
// above). Four positions, because the slice/prefix interaction differs across
// them: bare, `export`-prefixed, over-width (so `wrapTypeDecl` is reached), and
// already-multiline.
Deno.test({
  name: "vl-fmt: the `flat` type modifier survives formatting (all four positions)",
  ignore: !ENABLED,
  fn: async () => {
    const wide =
      `flat type VeryWideFlatRecordNameForcingTheWrap = { alpha: i64, beta: i64, gamma: i64, delta: i64 }`;
    if (wide.length <= 80) {
      throw new Error(
        `the over-width fixture is ${wide.length} cols — under fmtWidth, so wrapTypeDecl is never reached and that cell is inert`,
      );
    }
    const src = [
      `flat type TValue = { value: i64, tt: i32, pad: i32 }`,
      `export flat type Node = { key: i32, next: i32 }`,
      wide,
      `flat type Multi = {`,
      `  a: i32,`,
      `  b: i64,`,
      `}`,
      `print(TValue.size + Node.size + VeryWideFlatRecordNameForcingTheWrap.size + Multi.size)`,
      ``,
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    const flatCount = (r.out.match(/^(export )?flat type /gm) ?? []).length;
    if (flatCount !== 4) {
      throw new Error(
        `fmt kept ${flatCount} of 4 \`flat\` modifiers — a dropped one silently downgrades a checked layout to a plain record:\n${r.out}`,
      );
    }
    if (!/^export flat type Node /m.test(r.out)) {
      throw new Error(
        `fmt lost the \`export\` or reordered it against \`flat\`:\n${r.out}`,
      );
    }
    const r2 = await run([], r.out);
    if (r2.code !== 0 || r2.out !== r.out) {
      throw new Error(
        `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
      );
    }
  },
});

// ── the trailing-lambda exception (roadmap P3) ───────────────────────────────
// `vl fmt` used to explode `it("adds", () => { … })` into a six-line vertical
// argument list STRUCTURALLY — at any column, because the list rule is "an
// argument spans lines ⇒ break every argument" and a block-bodied lambda always
// spans lines. `docs/internals/fmt-trailing-lambda-design.md` records the three
// rulings; these four tests are what pin them.
//
// They live here and not in tests/cases because the fmt gate never sees
// tests/cases (the #1278 lesson) — a formatting rule pinned only there is not
// pinned at all.
//
// SABOTAGE WITNESSES (both measured by rebuilding the compiler with the guard
// removed, see the design doc §5):
//   hug-nothing  — `isBlockLambda` forced to `false`: test A reddens
//                  ("the call exploded into a vertical argument list").
//   hug-everything — the `hasNewline(pre[j])` guard deleted: test B reddens
//                  (the two-lambda call hugs and emits a `}, () => {` seam).
Deno.test({
  name: "vl-fmt: a trailing block-bodied lambda hugs the call at ANY width (A)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      `function it(name: string, body: () => void) { body() }`,
      `function describe(name: string, body: () => void) { body() }`,
      ``,
      `it("adds", () => {`,
      `  print(1 + 1)`,
      `})`,
      ``,
      `describe("strings", () => {`,
      `  it("nests", () => {`,
      `    print(2)`,
      `  })`,
      `})`,
      ``,
      `const doubled = [1, 2, 3].map((v) => v + 1)`,
      `print(doubled.length)`,
      ``,
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`vl fmt rejected valid source: ${r.err}`);
    // The head line is 18 columns — nowhere near fmtWidth — so an exploded
    // result would prove the rule is structural rather than width-driven, which
    // is exactly the defect this closes.
    if (r.out.includes("it(\n") || r.out.includes('\n  "adds",\n')) {
      throw new Error(
        `a 18-column call still exploded into a vertical argument list:\n${r.out}`,
      );
    }
    for (const want of [`it("adds", () => {\n`, `\n})\n`, `  it("nests", () => {\n`, `\n  })\n`]) {
      if (!r.out.includes(want)) {
        throw new Error(`missing ${JSON.stringify(want)} in:\n${r.out}`);
      }
    }
    // An EXPRESSION-bodied lambda was already untouched and must stay so.
    if (!r.out.includes(`const doubled = [1, 2, 3].map((v) => v + 1)\n`)) {
      throw new Error(`an expression-bodied lambda changed:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.code !== 0 || r2.out !== r.out) {
      throw new Error(
        `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
      );
    }
  },
});

Deno.test({
  name: "vl-fmt: the hug is LAST-ARGUMENT-ONLY — two lambdas / lambda-then-arg break the call (B)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      `function two(a: () => void, b: () => void) {`,
      `  a()`,
      `  b()`,
      `}`,
      `function firstLam(f: (i32) => i32, k: i32): i32 { return f(k) }`,
      ``,
      `two(() => {`,
      `  print(1)`,
      `}, () => {`,
      `  print(2)`,
      `})`,
      ``,
      `print(firstLam((v) => {`,
      `  return v + 1`,
      `}, 7))`,
      ``,
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`vl fmt rejected valid source: ${r.err}`);
    // Ruling 2 — TWO lambdas: the FIRST one is not trailing, so the whole call
    // takes the vertical form (Prettier's rule, and the only one that keeps the
    // two bodies at the same depth).
    if (!r.out.includes("two(\n  () => {\n") || !r.out.includes("\n  () => {\n    print(2)")) {
      throw new Error(`the two-lambda call did not break vertically:\n${r.out}`);
    }
    if (r.out.includes("two(() => {") || r.out.includes("}, () => {")) {
      throw new Error(`the two-lambda call hugged (hug-everything):\n${r.out}`);
    }
    // Ruling 3 — a lambda FOLLOWED by another argument is not trailing.
    if (!r.out.includes("firstLam(\n    (v) => {\n") || !r.out.includes("\n    7,\n")) {
      throw new Error(`a non-trailing lambda hugged or mis-wrapped:\n${r.out}`);
    }
    if (r.out.includes("firstLam((v) => {")) {
      throw new Error(`a lambda followed by an argument hugged:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.code !== 0 || r2.out !== r.out) {
      throw new Error(
        `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
      );
    }
  },
});

Deno.test({
  name: "vl-fmt: a hugged lambda keeps every comment; an over-width head declines the hug (C)",
  ignore: !ENABLED,
  fn: async () => {
    // The comment half is the pin on the ONE-RENDER discipline: the lambda body
    // is rendered through the consuming comment cursor, so a hug that renders
    // speculatively and falls back would DELETE these three comments at rc 0.
    const filler = "x".repeat(69);
    const wideHead = `tag(1, "${filler}", () => {`;
    if (wideHead.length <= 80) {
      throw new Error(
        `the over-width fixture head is ${wideHead.length} cols — under fmtWidth, so the decline branch is never reached and that half is inert`,
      );
    }
    const src = [
      `function it(name: string, body: () => void) { body() }`,
      `function tag(a: i32, b: string, body: () => void) { body() }`,
      ``,
      `it("keeps comments", () => {`,
      `  // leading own-line comment`,
      `  print(1) // trailing comment`,
      `  // comment after the last statement`,
      `})`,
      ``,
      wideHead,
      `  print(2)`,
      `})`,
      ``,
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`vl fmt rejected valid source: ${r.err}`);
    for (
      const want of [
        "// leading own-line comment",
        "// trailing comment",
        "// comment after the last statement",
      ]
    ) {
      const hits = r.out.split(want).length - 1;
      if (hits !== 1) {
        throw new Error(`comment ${JSON.stringify(want)} appears ${hits}× (want 1):\n${r.out}`);
      }
    }
    if (!r.out.includes(`it("keeps comments", () => {\n`)) {
      throw new Error(`the commented lambda did not hug:\n${r.out}`);
    }
    // The over-width head declines: the call takes the vertical form, and no
    // emitted code line runs past fmtWidth on account of the hug.
    if (!r.out.includes("tag(\n  1,\n") || r.out.includes(wideHead)) {
      throw new Error(`an over-width head still hugged:\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.code !== 0 || r2.out !== r.out) {
      throw new Error(
        `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
      );
    }
  },
});

Deno.test({
  name: "vl-fmt: a real `vl test` file is fmt-clean AS WRITTEN (the shape the rule exists for)",
  ignore: !ENABLED,
  fn: async () => {
    // The fixtures under tests/fixtures/vl-test/ were written the way a test
    // file WANTS to read and carried a comment saying they were deliberately not
    // fmt-normalized. Under the trailing-lambda exception the readable form IS
    // the canonical form — pin that, so the claim in those comments stays true.
    for (
      const rel of [
        "tests/fixtures/vl-test/pass.test.vl",
        "tests/fixtures/vl-test/fail.test.vl",
        "tests/fixtures/vl-test/trap.test.vl",
        "tests/fixtures/vl-test/broken.test.vl",
        "tests/fixtures/vl-test-parallel/slow_a.test.vl",
      ]
    ) {
      const path = `${ROOT}/${rel}`;
      const onDisk = await Deno.readTextFile(path);
      const r = await run([path]);
      if (r.code !== 0) throw new Error(`vl fmt failed on ${rel}: ${r.err}`);
      if (r.out !== onDisk) {
        throw new Error(
          `${rel} is not fmt-clean as written — the trailing-lambda rule regressed:\n${
            diffFirstLine(onDisk, r.out)
          }`,
        );
      }
    }
  },
});

Deno.test({
  name: "vl-fmt: the width is COLUMNS, not bytes (a 60-col / 132-byte line stays on one line)",
  ignore: !ENABLED,
  fn: async () => {
    // #1848 made `string` UTF-8 bytes, so `.length` became a BYTE count — and
    // `compiler/format.vl` measured every line width with `.length`. A line holding a
    // non-ASCII character then measured 2-4x too wide and wrapped far too early. `fmtWidth`
    // is 80 COLUMNS; the lines below sit under that and over 80 BYTES, so each assertion
    // distinguishes the two units — nothing here could be pinned with ASCII.
    //
    // `wide` is the NEGATIVE control: genuinely over 80 columns, so it must still wrap. A
    // test without it would pass on "never wrap at all".
    const em = "—"; // EM DASH — one column, three UTF-8 bytes
    const cols = (s: string): number => [...s].length;
    const bytes = (s: string): number => new TextEncoder().encode(s).length;

    // Three paths reach `fmtWidth` with a rendered string: the binary chain
    // (`binaryChain`), the list reflow (`wrapList`), and the trailing-comment column
    // (`alignComments`). One case each.
    const chain = `const msg = "${em.repeat(12)}" + "${em.repeat(12)}" + "${em.repeat(12)}"`;
    const wide = `const wide = "${em.repeat(20)}" + "${em.repeat(20)}" + "${em.repeat(20)}"`;
    const call = `print("${em.repeat(8)}", "${em.repeat(8)}", "${em.repeat(8)}", "${em.repeat(8)}")`;
    // Guard the fixture itself: if these stop straddling 80 the test proves nothing.
    for (const [what, line, over] of [["chain", chain, false], ["call", call, false], ["wide", wide, true]] as const) {
      if (cols(line) >= 80 !== over || bytes(line) <= 80) {
        throw new Error(`fixture ${what} no longer straddles the width: ${cols(line)} cols, ${bytes(line)} bytes`);
      }
    }

    const dir = await makeTempDir({ prefix: "vl_fmt_" });
    try {
      const f = `${dir}/w.vl`;
      const src = chain + "\n" + wide + "\n" + call + "\n" +
        `const x = "${em.repeat(4)}"    // tail\n` + // 16 cols / 28 bytes of code
        "const yy = 2          // tail\n"; // 12 cols, padded → alignment intent
      await Deno.writeTextFile(f, src);
      const r = await run([f]);
      if (r.code !== 0) throw new Error(`fmt failed: ${r.err}`);

      // 1. The `+` chain fits in 80 columns (it does not in 80 bytes) — one line.
      if (!r.out.includes(chain + "\n")) {
        throw new Error(`a ${cols(chain)}-column / ${bytes(chain)}-byte chain was wrapped:\n${r.out}`);
      }
      // 2. The argument list likewise (`wrapList`'s one-line width sum).
      if (!r.out.includes(call + "\n")) {
        throw new Error(`a ${cols(call)}-column / ${bytes(call)}-byte call was wrapped:\n${r.out}`);
      }
      // 3. NEGATIVE control: over 80 COLUMNS still wraps.
      if (r.out.includes(wide + "\n")) {
        throw new Error(`a ${cols(wide)}-column line must still wrap:\n${r.out}`);
      }
      // 4. The trailing-comment column is a column: the two `// tail` comments line up
      //    visually. Measured in bytes they would sit 8 columns apart (the four em dashes).
      const at = (needle: string): number => {
        const line = r.out.split("\n").find((l) => l.startsWith(needle));
        if (line === undefined) throw new Error(`no ${JSON.stringify(needle)} line:\n${r.out}`);
        return cols(line.slice(0, line.indexOf("//")));
      };
      const [cx, cy] = [at("const x ="), at("const yy =")];
      if (cx !== cy) {
        throw new Error(`trailing comments misaligned: column ${cx} vs ${cy}\n${r.out}`);
      }

      // Idempotent — the alignment pass re-reads its own output.
      const f2 = `${dir}/w2.vl`;
      await Deno.writeTextFile(f2, r.out);
      const twice = await run([f2]);
      if (twice.out !== r.out) {
        throw new Error(`not idempotent:\n${diffFirstLine(r.out, twice.out)}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

/** The first differing line of two texts, for a legible failure. */
const diffFirstLine = (a: string, b: string): string => {
  const la = a.split("\n"), lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) {
      return `line ${i + 1}:\n  on disk: ${JSON.stringify(la[i])}\n  fmt out: ${JSON.stringify(lb[i])}`;
    }
  }
  return "(texts differ only in length)";
};

// ── THE `as` TRIO'S SUFFIX IS PART OF THE OPERATOR ──────────────────────────
//
// `asExpr` printed a bare `" as "` for all three members, so `vl fmt` silently rewrote
// `x as! T` and `x as? T` to `x as T`. That is a SEMANTIC change, not a cosmetic one — the
// three differ only in this token (`error-handling-design.md` §Trio: `as` propagates the
// remainder, `as?` coalesces to null, `as!` traps) — and it is the one thing a formatter
// may never do.
//
// It was latent rather than damaging: `lint-self.sh`'s fmt-check covers `compiler/ std/
// scripts/` only, and none of those use the trio, so no tracked file was ever rewritten.
// It would have bitten the first user to run `vl fmt` on code using it — turning an
// intended trap into a propagation that either fails to compile or, where the enclosing
// return happens to accept the remainder, silently changes what the program does.
//
// Asserted as a ROUND TRIP rather than against an expected string: the point is that the
// input survives, and a round-trip test cannot pass by agreeing with a wrong expectation.
Deno.test({
  name: "vl-fmt: `as` / `as?` / `as!` / `as%` keep their suffix through a round trip",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      'type A = { kind: "a", x: i32 }',
      'type B = { kind: "b", y: i32 }',
      'function mk(): A | B { return { kind: "a", x: 1 } }',
      "function propagate(): A | B {",
      "  const v = mk() as A",
      "  return v",
      "}",
      "function trap() {",
      "  const v = mk() as! A",
      "  print(v.x)",
      "}",
      "function coalesce() {",
      "  const v = mk() as? A",
      '  if v is A { print(v.x) } else { print("no") }',
      "}",
      "function wrap(n: i64) {",
      "  const v = n as% i32",
      "  print(v % 7)",
      "}",
      "propagate()",
      "trap()",
      "coalesce()",
      "wrap(5000000000)",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`fmt exited ${r.code}`);
    // `as% i32` beside a `%` remainder in the next line: the formatter must keep the suffix
    // attached to the cast and print the binary operator spaced, not merge the two readings.
    for (const want of ["as A", "as! A", "as? A", "as% i32", "v % 7"]) {
      if (!r.out.includes(want)) {
        throw new Error(`formatted output lost \`${want}\`:\n${r.out}`);
      }
    }
    // The bare `as` must appear ONCE, not three times — the failure mode is every
    // spelling collapsing onto it, which the three `includes` above cannot catch alone.
    const bare = r.out.split("\n").filter((l) => / as A$/.test(l.trimEnd())).length;
    if (bare !== 1) {
      throw new Error(`expected exactly one bare \`as A\`, found ${bare}:\n${r.out}`);
    }
    // Idempotent: formatting the formatted source changes nothing.
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error("fmt is not idempotent over the `as` family");
    }
  },
});

// ── interpolated literals reprint VERBATIM ───────────────────────────────────
// An interpolated literal desugars in the PARSER into the concatenation it
// means, so without the faithful-surface marker on the root `+` the formatter
// would print `"v=" + $tpl$render(x)` — a name no program can even spell. The
// rule it follows instead is the string literal's: the bytes between the
// delimiters are DATA, so they come back exactly as written, holes and all.
//
// BOTH QUOTED FORMS interpolate (`"v=\{x}"` and `` `v=\{x}` ``) and both reach
// the same marker, so both are pinned here — a holed `"…"` is the shape that
// would regress silently, since a hole-LESS string never leaves the plain
// `StrLit` path and would keep passing.
//
// The shapes that could each go wrong on their own:
//   · a hole-less literal, which is a plain `StrLit` and needs no marker;
//   · a literal with holes, whose root `+` carries the marker;
//   · a literal as an OPERAND of a real `+` chain, where the chain flattener
//     would otherwise flatten straight through the literal's own `+`;
//   · a literal whose text carries a BARE `{` or `${`, which is data now and
//     forever and must not acquire an escape on the way out.
//
// It lives here and not in tests/cases because the fmt gate never sees
// tests/cases (the #1278 lesson) — a formatting rule pinned only there is not
// pinned at all.
Deno.test({
  name: "vl-fmt: an interpolated literal reprints its own bytes, holes and all",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "const x = 5",
      'const plain = "no holes"',
      'const sHole = "v=\\{x} done"',
      'const sSpaced = "\\{ x + 1 }"',
      'const sChained = "a" + "b\\{x}c" + "d"',
      'const sBrace = "{plain} and ${x}"',
      'const multi = "line1',
      '  line2"',
      'const joined = "a \\',
      '    b"',
      "print(plain + sHole + sSpaced + sChained + sBrace)",
      "print(multi + joined)",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    // Every literal's own bytes must survive, character for character.
    const literals = [
      '"no holes"',
      '"v=\\{x} done"',
      '"\\{ x + 1 }"',
      '"b\\{x}c"',
      '"{plain} and ${x}"',
      '"line1\n  line2"',
      '"a \\\n    b"',
    ];
    for (const lit of literals) {
      if (!r.out.includes(lit)) {
        throw new Error(
          `fmt did not reproduce ${JSON.stringify(lit)} verbatim:\n${r.out}`,
        );
      }
    }
    // The desugar must not surface: neither the injected renderer's name nor a
    // concatenation standing in for an interpolated literal.
    if (r.out.includes("$tpl$")) {
      throw new Error(`fmt printed the desugared render call:\n${r.out}`);
    }
    if (r.out.includes('"v=" +')) {
      throw new Error(
        `fmt printed an interpolated literal as a concatenation:\n${r.out}`,
      );
    }
    const r2 = await run([], r.out);
    if (r2.code !== 0 || r2.out !== r.out) {
      throw new Error(
        `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
      );
    }
  },
});

// ── constraints phase 1: bounds survive formatting ───────────────────────────
// `vl fmt` reprints a function header from the AST, and until this pin the type
// parameter list was reprinted from `fnTyParams` alone — a `string[]` of bare
// names with no room for a bound. So `function describe<T: Showable>(…)` came
// back as `function describe<T>(…)`: a SILENT downgrade at rc 0 that turns a
// bounded generic into an unbounded one, changing what the body may do and what
// its call sites must satisfy. Exactly the shape of the `flat`-modifier hazard
// above, one construct later.
//
// The bound is recovered VERBATIM from source (`recoverType`, the same slice every
// other annotation in the header uses), so an inline literal keeps the author's
// spacing rather than the parser's synthetic re-render — which is why the second
// case asserts the spaces inside the braces.
//
// It cannot live in tests/cases: `tests/` is excluded from the `vl fmt --check`
// gate and cases_wasm_*_test.ts has no `@fmt` directive (the D-FMTDECL pin above).
Deno.test({
  name: "vl-fmt: a type-parameter BOUND survives formatting (alias, inline, multi-param)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type Showable = { toString(): string }",
      "function a<T: Showable>(x: T): string { return x.toString() }",
      "function b<T: { toString(): string }>(x: T): string { return x.toString() }",
      "function c<A: Showable, B>(x: A, y: B): string { return x.toString() }",
      'print("ok")',
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    for (
      const want of [
        "type Showable = { toString(): string }",
        "function a<T: Showable>(",
        "function b<T: { toString(): string }>(",
        "function c<A: Showable, B>(",
      ]
    ) {
      if (!r.out.includes(want)) {
        throw new Error(`fmt lost \`${want}\`:\n${r.out}`);
      }
    }
    // A dropped bound is the SILENT failure this pin exists for — an unbounded
    // reprint is still valid VL, so only an explicit absence check catches it.
    if (/function a<T>\(/.test(r.out) || /function c<A, B>\(/.test(r.out)) {
      throw new Error(`fmt DROPPED a bound (silent downgrade):\n${r.out}`);
    }
    const r2 = await run([], r.out);
    if (r2.code !== 0 || r2.out !== r.out) {
      throw new Error(
        `not idempotent (rc ${r2.code}):\n--- once ---\n${r.out}\n--- twice ---\n${r2.out}`,
      );
    }
  },
});

// ── member / call CHAINS are fit-or-break ────────────────────────────────────
// A leading `.` / `?.` on a new line continues the postfix chain (spec
// L4.2), which is what finally lets the formatter BREAK one: before
// the ruling any broken chain was re-joined by the next `vl fmt`, so the spelling
// was unusable in a tree `lint-self.sh` runs `fmt --check` over.
//
// The policy pinned here — compiler/format.vl's "member / call CHAIN layout"
// section states it in full:
//   · TWO OR MORE links, where a link starts at the first step CARRYING A CALL
//     (leading plain `.field` steps merge into the head);
//   · fit → inline, byte for byte as before the rule existed;
//   · over width → one `.link(args)` per line at one extra indent, from the
//     FIRST link.
//
// It lives here and not in tests/cases because the fmt gate never sees
// tests/cases and cases_wasm_*_test.ts has no `@fmt` directive.
Deno.test({
  name: "vl-fmt: a member chain fits inline or breaks one link per line",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "const xs = [1, 2, 3]",
      "const fits = xs.map((v) => v * 2).filter((v) => v > 2).length",
      "const wide = xs.map((valueOne) => valueOne * 2).filter((valueTwo) => " +
      "valueTwo > 2).map((valueThree) => valueThree + 1).length",
      "print(fits)",
      "print(wide)",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    // A chain that FITS is untouched — the whole point of measuring first.
    const inline =
      "const fits = xs.map((v) => v * 2).filter((v) => v > 2).length\n";
    if (!r.out.includes(inline)) {
      throw new Error(`fmt broke a chain that fits:\n${r.out}`);
    }
    // …and one that does NOT fit breaks from its FIRST link, one indent deeper.
    const broken = [
      "const wide = xs",
      "  .map((valueOne) => valueOne * 2)",
      "  .filter((valueTwo) => valueTwo > 2)",
      "  .map((valueThree) => valueThree + 1)",
      "  .length",
    ].join("\n");
    if (!r.out.includes(broken)) {
      throw new Error(
        `expected the broken chain form:\n${broken}\n--- got ---\n${r.out}`,
      );
    }
    // Breaking a chain is pointless if the lines it produced still overrun.
    for (const line of r.out.split("\n")) {
      if (line.length > 80) {
        throw new Error(`formatted line still over 80 columns: ${line}`);
      }
    }
    // The broken form must RE-PARSE and RUN. `vl fmt` returns unparseable input
    // verbatim, so idempotency alone passes on a spelling the parser rejects.
    const dir = await makeTempDir({ prefix: "vl_fmt_chain_" });
    try {
      const f = `${dir}/chain.vl`;
      await Deno.writeTextFile(f, r.out);
      const ran = await runOn("run", f);
      if (ran.code !== 0) {
        throw new Error(`the broken chain form does not run:\n${ran.err}`);
      }
      if (ran.out !== "2\n2\n") {
        throw new Error(
          `the broken chain changed the program: ${JSON.stringify(ran.out)}`,
        );
      }
      // Idempotent: formatting the BROKEN form reproduces it exactly.
      const again = await runOn("fmt", f);
      if (again.code !== 0 || again.out !== r.out) {
        throw new Error(
          `not idempotent over a broken chain (rc ${again.code}):\n` +
            `--- once ---\n${r.out}\n--- twice ---\n${again.out}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The THRESHOLD, pinned from the side that decides how much of the tree moves.
// A `.field` step BEFORE the first called step belongs to the HEAD, so the shape
// this compiler is made of — `P.toks.push({ … })`, a short field path whose only
// call takes a long argument — keeps `wrapList`'s answer instead of shattering
// into `P` / `.toks` / `.push({ … })`. Without the merge that one shape alone
// reformatted three files under compiler/ and scripts/, at every width, for the
// worse: the overflow is in the ARGUMENT, and the argument list already knew how
// to wrap it.
Deno.test({
  name: "vl-fmt: a plain field path before the first call is HEAD, not links",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type Tok = { kind: string, text: string, start: i32, line: i32, " +
      "col: i32 }",
      "type Reg = { toks: Tok[] }",
      "const reg: Reg = { toks: [] }",
      'reg.toks.push({ kind: "IDENT", text: "someIdentifier", start: 100, ' +
      "line: 7, col: 42 })",
      "print(reg.toks.length)",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (!r.out.includes("reg.toks.push(\n")) {
      throw new Error(
        `the chain rule took a one-link field path — want the wrapped argument ` +
          `list:\n${r.out}`,
      );
    }
    if (r.out.includes("\n  .toks")) {
      throw new Error(`a pre-call \`.field\` step opened a line:\n${r.out}`);
    }
    // A call-less field path never breaks, at any receiver length.
    if (!r.out.includes("print(reg.toks.length)")) {
      throw new Error(`a call-less field path was broken up:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
  },
});

// D1045 — A BODY-SCOPED `type` SURVIVES `vl fmt`, and the two ways it did not are
// both the parser's scoping mechanism leaking into the printer.
//
// The declaration is minted under a UNIQUE name (`P` -> `P$b1`) and HOISTED into
// `progStmts` so the checker and the emitter register it, while staying at its
// lexical position inside the block. Two consequences, both measured as `vl fmt`
// failures before they were fixed:
//
//   * the top-level statement walk reached the declaration a SECOND time and
//     printed a stray copy at the end of the file (the same reason `ImportDecl`
//     is filtered there);
//   * three printers take a name from the NODE rather than from the source span --
//     an `Ident`, an `is` check-type and an `as` target -- so a `flat type TV`'s
//     `TV.size` fold printed `TV$b1.size` and `11 as Id` printed `11 as Id$b1`,
//     neither of which re-parses. `vl fmt -w` refuses to write unparseable text,
//     so the symptom was `formatter produced invalid output`: `vl fmt` failing
//     outright on a legal program.
//
// The idempotency check is the assertion that matters -- a mangled spelling either
// trips the round-trip gate (rc != 0) or comes back changed.
Deno.test({
  name: "vl-fmt: a body-scoped `type` round-trips (no duplicate, no mangled name)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type P = { x: i32 }",
      "function shadows(): i32 {",
      "  type P = { x: i32, y: i32 }",
      "  const p: P = { x: 1, y: 2 }",
      "  return p.x + p.y",
      "}",
      "function nominal(): i32 {",
      "  type Id = new i32",
      "  const i: Id = 11 as Id",
      "  return i as i32",
      "}",
      "function flatRec(): i32 {",
      "  flat type TV = { a: i32, b: i32 }",
      "  return TV.size",
      "}",
      "print(shadows() + nominal() + flatRec())",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out.includes("$b")) {
      throw new Error(
        `a block-scope mangled name leaked into the output:\n${r.out}`,
      );
    }
    // Each local declaration appears exactly ONCE — the hoisted copy must not print.
    const count = (needle: string) => r.out.split(needle).length - 1;
    if (count("type P = { x: i32, y: i32 }") !== 1) {
      throw new Error(`the hoisted declaration printed twice:\n${r.out}`);
    }
    if (count("type Id = new i32") !== 1 || count("flat type TV") !== 1) {
      throw new Error(`a hoisted declaration printed twice:\n${r.out}`);
    }
    if (r.out !== src) {
      throw new Error(`already-canonical source was reformatted:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
  },
});

// D1644 — A BARE LAMBDA STATEMENT ROUND-TRIPS, and the way it did not is the printer
// reading a node's SHAPE where it needed the node's NAME.
//
// An arrow lambda parses to a nameless `FuncDecl`, the same node a `function`
// declaration parses to. `emitStatement`'s `FuncDecl` arm sent both to `emitFunction`,
// whose header is `function` + the name — so a nameless one printed `function(x: i32) x`,
// which is not VL syntax (`function` has no nameless spelling). `vl fmt` refuses to write
// unparseable text, so the symptom was `formatter produced invalid output` (rc 3) on a
// legal program, at every position: module scope, a function body, annotated or not.
//
// The assertions that matter are rc 0 and byte-identity with the canonical source: a
// `function(` spelling either trips the round-trip gate or shows up in the output.
Deno.test({
  name: "vl-fmt: a bare lambda statement round-trips (arrow syntax, not `function(`)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "(x: i32) => x",
      "(y: i32): i32 => y",
      "() => {",
      "  print(1)",
      "}",
      "function outer(): i32 {",
      "  (n: i32) => n",
      "  return 0",
      "}",
      "print(outer() + 7)",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out.includes("function(")) {
      throw new Error(
        `a nameless \`function\` header leaked into the output:\n${r.out}`,
      );
    }
    if (r.out !== src) {
      throw new Error(`already-canonical source was reformatted:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    // The output is not merely parseable — it still means the program it came from.
    const dir = await makeTempDir({ prefix: "vl_fmt_lambda_stmt_" });
    const file = `${dir}/main.vl`;
    await Deno.writeTextFile(file, r.out);
    const ran = await runOn("run", file);
    if (ran.code !== 0 || ran.out !== "7\n") {
      throw new Error(
        `formatted output did not run (rc ${ran.code}): ${JSON.stringify(ran.out)}\n${ran.err}`,
      );
    }
  },
});

// D1648 — A QUOTED OPERATOR NAME ROUND-TRIPS, and the way it did not is the declaration
// printer taking a name from the NODE where it needed the SOURCE.
//
// `function "+"` and `function +` name the same function: the parser strips the quotes and
// stores the bare operator, so the source spelling is gone from the node. `functionHeader`
// rebuilt the header from that name and printed every quoted operator unquoted. For nine of
// the ten that still re-parses, so the damage is a silent re-spelling; for `<` it is not —
// the type-parameter list's own `<` follows immediately and `<<` lexes as one token, so the
// output does not re-parse and `vl fmt` exits 3 leaving the file untouched. There is no legal
// unquoted spelling of that declaration: `function <<T>(…)` written by hand does not parse.
//
// An INDEX operator escaped, because its name is re-minted with its receiver (`[]@V`) and
// `opDeclOpOf` recognises that form and re-quotes it — the one family with a spelling.
Deno.test({
  name: "vl-fmt: a quoted operator name round-trips (quotes kept, `<` not fused)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type P = { x: i32 }",
      'function "<"<T>(self: P, other: P): boolean { return self.x < other.x }',
      'function "+"(self: P, other: P): P { return { x: self.x + other.x } }',
      "function -(self: P, other: P): P { return { x: self.x - other.x } }",
      "const a: P = { x: 1 }",
      "const b: P = { x: 2 }",
      "print(a < b)",
      "print((a + b).x)",
      "print((b - a).x)",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out.includes("function <<")) {
      throw new Error(`the quotes were dropped and the two \`<\` fused:\n${r.out}`);
    }
    // Both spellings survive as WRITTEN: the quoted ones stay quoted, the bare one stays bare.
    if (r.out !== src) {
      throw new Error(`already-canonical source was reformatted:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    const dir = await makeTempDir({ prefix: "vl_fmt_opname_" });
    const file = `${dir}/main.vl`;
    await Deno.writeTextFile(file, r.out);
    const ran = await runOn("run", file);
    if (ran.code !== 0 || ran.out !== "true\n3\n1\n") {
      throw new Error(
        `formatted output did not run (rc ${ran.code}): ${JSON.stringify(ran.out)}\n${ran.err}`,
      );
    }
  },
});

// D1649 — `export` NEEDS A DECLARATION TO NAME, and a formatter never deletes a token.
//
// `parseStmt` consumed the keyword unconditionally and dropped it from the AST, so three
// things were true at once: `export 55` checked clean, it exported nothing (there is no name
// to export), and `vl fmt` — which prints from the AST — re-emitted the statement without the
// token, silently turning the user's mistake into a different program under `vl fmt -w`.
//
// The refusal is at the parse stage, which is what makes the formatter's guarantee TOTAL
// rather than per-printer: `formatSrc` bails on any parse diagnostic, so the file comes back
// untouched for every statement form at once, including the ones nobody thought of.
Deno.test({
  name: "vl-fmt: `export` before a non-declaration is refused, and fmt does not delete it",
  ignore: !ENABLED,
  fn: async () => {
    const strays = [
      "export 55\nprint(1)\n",
      "export print(1)\n",
      "export (x: i32) => x\nprint(1)\n",
      "export if true { print(1) }\n",
      "export while false { }\nprint(1)\n",
      "function g(): i32 {\n  export 55\n  return 1\n}\nprint(g())\n",
    ];
    for (const src of strays) {
      const r = await run([], src);
      // Unparseable input comes back VERBATIM (rc 2) — the token is still there.
      if (r.code !== 2) {
        throw new Error(`expected fmt rc 2 (unparseable), got ${r.code} for:\n${src}`);
      }
      if (!r.out.includes("export")) {
        throw new Error(`fmt deleted the \`export\` token:\n${r.out}`);
      }
      const dir = await makeTempDir({ prefix: "vl_fmt_export_" });
      const file = `${dir}/main.vl`;
      await Deno.writeTextFile(file, src);
      const checked = await runOn("check", file);
      if (checked.code === 0) {
        throw new Error(`\`export\` before a non-declaration was accepted:\n${src}`);
      }
      // Diagnostics go to stderr; the stream is not the point, the sentence is.
      if (!(checked.out + checked.err).includes("`export` needs a declaration to name")) {
        throw new Error(
          `the refusal did not name the contract: ${checked.out}${checked.err}`,
        );
      }
    }
    // The controls: every spelling `export` may legally modify still formats and still runs.
    const ok = [
      "export const x = 1\nprint(x)\n",
      "export let y = 2\nprint(y)\n",
      "export function f(): i32 { return 3 }\nprint(f())\n",
      "export type T = { a: i32 }\nconst t: T = { a: 4 }\nprint(t.a)\n",
      "export flat type F = { a: i32 }\nprint(F.size)\n",
    ];
    for (const src of ok) {
      const r = await run([], src);
      if (r.code !== 0) {
        throw new Error(`a legal \`export\` stopped formatting (rc ${r.code}):\n${src}`);
      }
      if (!r.out.startsWith("export ")) {
        throw new Error(`fmt dropped a legal \`export\`:\n${r.out}`);
      }
    }
  },
});

// D1646 — A COMMENT KEEPS ITS PLACE AMONG `match` ARMS.
//
// `matchExprFmt` builds its arm lines as a string and had no comment flush of its own, so a
// comment written between two arms was still pending when the next arm rendered. A braced arm
// swallowed it into its BODY (one indent too deep, with a blank line after); a braceless arm
// has no body block to fall into, so it left the `match` altogether and landed after the
// closing brace — a comment about one arm describing the statement after the construct.
//
// The flush is per arm, at the arm's own indent, and the arm's own TRAILING comment is taken
// first: a trailing comment shares its arm's line, which is earlier than the next arm's, so an
// unconsumed one would be re-emitted as that arm's own-line lead.
Deno.test({
  name: "vl-fmt: a comment between `match` arms keeps its place",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type A = { a: i32 }",
      "type B = { b: i32 }",
      "type N = A | B",
      "",
      "function braced(n: N): i32 {",
      "  match n {",
      "    // above the first arm",
      "    A => {",
      "      return n.a",
      "    }",
      "    // between two braced arms",
      "    B => {",
      "      return n.b",
      "    }",
      "  }",
      "}",
      "function braceless(n: N): i32 {",
      "  return match n {",
      "    A => 1 // trailing, on the arm's own line",
      "    // between two braceless arms",
      "    B => 2",
      "    // after the last arm",
      "  }",
      "}",
      "print(braced({ a: 10 }) + braceless({ b: 0 }))",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out !== src) {
      throw new Error(`a comment moved (or the source was reflowed):\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    const dir = await makeTempDir({ prefix: "vl_fmt_match_cmt_" });
    const file = `${dir}/main.vl`;
    await Deno.writeTextFile(file, r.out);
    const ran = await runOn("run", file);
    if (ran.code !== 0 || ran.out !== "12\n") {
      throw new Error(
        `formatted output did not run (rc ${ran.code}): ${JSON.stringify(ran.out)}\n${ran.err}`,
      );
    }
  },
});

// D1647 — AN EMPTY `match` ARM BODY IS `{}`, like every other empty block in the language.
//
// `blockExpr` renders a block by emitting its statements into a swapped buffer and wrapping
// the result in braces; with no statements the (empty) body still took a line of its own, so
// an empty arm printed as three lines with a blank inside. Every other empty block —
// `function f() {}`, `if c {}`, `if c {} else {}`, `while c {}`, `for v in xs {}` — reaches
// `inlineBlockBody`, which answers `{}`.
//
// The collapse is the EMPTY case only. An arm whose body is a one-line non-empty block
// (`A => { return n.a }`) still expands: that is the ordinary block rule, not this one, and
// the control below pins it so a future widening has to be deliberate.
Deno.test({
  name: "vl-fmt: an empty `match` arm body prints as `{}`",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type A = { a: i32 }",
      "type B = { b: i32 }",
      "type C = { c: i32 }",
      "type N = A | B | C",
      "",
      "function pick(n: N, cond: boolean): i32 {",
      "  if cond {}",
      "  if cond {} else {}",
      "  while cond {}",
      "  match n {",
      "    A => {",
      "      return n.a",
      "    }",
      "    B => {}",
      "    _ => {}",
      "  }",
      "  0",
      "}",
      "function emptyFn() {}",
      "print(pick({ a: 1 }, false))",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out !== src) {
      throw new Error(`an empty body was expanded (or the source reflowed):\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    // The control: a one-line NON-empty arm body still expands. It is the ordinary block
    // rule, and collapsing it is not this fix's business.
    const nonEmpty = [
      "type A = { a: i32 }",
      "type B = { b: i32 }",
      "type N = A | B",
      "",
      "function pick(n: N): i32 {",
      "  match n {",
      "    A => { return n.a }",
      "    B => { return n.b }",
      "  }",
      "}",
      "print(pick({ a: 1 }))",
      "",
    ].join("\n");
    const c = await run([], nonEmpty);
    if (c.code !== 0) throw new Error(`vl fmt rejected the control (rc ${c.code}):\n${c.err}`);
    if (c.out.includes("A => { return n.a }")) {
      throw new Error(`a one-line NON-empty arm body collapsed:\n${c.out}`);
    }
  },
});

// D1646, THIRD ITEM — A COMMENT IS NEVER RELOCATED ACROSS A CLAUSE BOUNDARY.
//
// The same defect as the `match` arms, in the `if` chain: a comment written between
// `if a { … }` and `else if b { … }` migrated into the `else if` body, one indent too deep
// with a blank line after. The row that filed the `match` defect listed this spelling as a
// CONTROL that stays put; running it verbatim refuted that.
//
// The ruling (coordinator, 2026-09-05): a formatter never relocates a comment across a
// structural boundary, so the comment is hosted where it was written and the canonical fused
// `} else if` SPLITS — `}`, the comment lines, then the clause — but only when a comment sits
// there. Every chain without one keeps the fusion, which the last two cases pin.
Deno.test({
  name: "vl-fmt: a comment between `if` clauses is hosted where it was written",
  ignore: !ENABLED,
  fn: async () => {
    const kept = [
      // between `if` and `else if`
      [
        "function p(a: boolean, b: boolean): i32 {",
        "  if a {",
        "    return 1",
        "  }",
        "  // between `if` and `else if`",
        "  else if b {",
        "    return 2",
        "  }",
        "  return 3",
        "}",
        "print(p(false, true))",
        "",
      ].join("\n"),
      // between `else if` and `else`
      [
        "function p(a: boolean, b: boolean): i32 {",
        "  if a {",
        "    return 1",
        "  } else if b {",
        "    return 2",
        "  }",
        "  // between `else if` and `else`",
        "  // and a second comment line",
        "  else {",
        "    return 3",
        "  }",
        "}",
        "print(p(false, false))",
        "",
      ].join("\n"),
    ];
    for (const src of kept) {
      const r = await run([], src);
      if (r.code !== 0) {
        throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
      }
      if (r.out !== src) {
        throw new Error(`the comment moved (or the source was reflowed):\n${r.out}`);
      }
      const again = await run([], r.out);
      if (again.code !== 0 || again.out !== r.out) {
        throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
      }
      const dir = await makeTempDir({ prefix: "vl_fmt_chain_cmt_" });
      const file = `${dir}/main.vl`;
      await Deno.writeTextFile(file, r.out);
      const ran = await runOn("run", file);
      if (ran.code !== 0) {
        throw new Error(`formatted output did not run (rc ${ran.code}):\n${ran.err}`);
      }
    }
    // THE FUSION IS KEPT with no comment there — the split is comment-driven, not a new
    // layout. A chain whose bodies are too long for the per-clause one-line collapse takes
    // the block layout, which is where the fused `} else if` lives.
    const fused = [
      "function p(a: boolean, b: boolean): i32 {",
      "  if a {",
      "    const x = 1",
      "    return x",
      "  } else if b {",
      "    const y = 2",
      "    return y",
      "  } else {",
      "    const z = 3",
      "    return z",
      "  }",
      "}",
      "print(p(false, false))",
      "",
    ].join("\n");
    const f = await run([], fused);
    if (f.code !== 0) throw new Error(`vl fmt rejected the control (rc ${f.code}):\n${f.err}`);
    if (f.out !== fused) {
      throw new Error(`the fused chain was split with no comment to host:\n${f.out}`);
    }
    if (!f.out.includes("} else if b {") || !f.out.includes("} else {")) {
      throw new Error(`the fusion was lost:\n${f.out}`);
    }
  },
});

// D1651 — AN `import { … }` NAME LIST IS SORTED, and nothing else about an import moves.
//
// `fmtImport` reconstructs a braced import from the token stream and sorts its items before
// `wrapList` reflows them: a `{ … }` list is a SET, order carries no meaning, and sorting makes
// the wrapped one-per-line block read alphabetically so a duplicate or stale import stands out.
// The key is case-sensitive code-point order over the item's FULL text, so a capitalised type
// sorts before a lowercase function and an `a as b` item sorts by `a`.
//
// The two NON-rules are what this pins hardest, because a formatter must not re-order what the
// language treats as ordered: import STATEMENTS keep source order, and a comment inside the
// braces takes the verbatim path, which leaves the author's order alone.
Deno.test({
  name: "vl-fmt: an `import` name list is sorted; statements and annotated lists are not",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await makeTempDir({ prefix: "vl_fmt_imports_" });
    await Deno.writeTextFile(
      `${dir}/lib.vl`,
      "export const a = 1\nexport const b = 2\nexport const c = 3\nexport type Box = { v: i32 }\n",
    );
    await Deno.writeTextFile(`${dir}/lib2.vl`, "export const z = 9\n");

    const fmtFile = async (name: string, body: string) => {
      const p = `${dir}/${name}`;
      await Deno.writeTextFile(p, body);
      const { code, out, err } = await runOn("fmt", p);
      if (code !== 0) throw new Error(`vl fmt rejected ${name} (rc ${code}):\n${err}`);
      return out;
    };

    // SORTED: a capitalised type before the lowercase names, by code point.
    const unsorted = 'import { c, Box, a, b } from "./lib"\n\nprint(a + b + c)\n';
    const sorted = 'import { Box, a, b, c } from "./lib"\n\nprint(a + b + c)\n';
    const got = await fmtFile("sortme.vl", unsorted);
    if (got !== sorted) {
      throw new Error(`the name list was not sorted:\n${got}`);
    }
    // …and the sorted spelling is a fixed point.
    const again = await fmtFile("sorted.vl", sorted);
    if (again !== sorted) throw new Error(`not idempotent:\n${again}`);

    // NOT re-ordered: two import STATEMENTS keep the order the author wrote.
    const twoStmts = 'import { z } from "./lib2"\nimport { a, b, c } from "./lib"\n\n' +
      "print(a + b + c + z)\n";
    const kept = await fmtFile("stmts.vl", twoStmts);
    if (kept !== twoStmts) {
      throw new Error(`import statements were re-ordered:\n${kept}`);
    }

    // NOT re-ordered: a comment inside the braces takes the verbatim path, so the author's
    // order — which the comment may be about — survives.
    const annotated = "import {\n  c,\n  // c first: the comment is about this order\n" +
      '  a,\n  b,\n} from "./lib"\n\nprint(a + b + c)\n';
    const asWritten = await fmtFile("annotated.vl", annotated);
    if (asWritten !== annotated) {
      throw new Error(`an annotated name list was re-ordered:\n${asWritten}`);
    }

    // The sort never changes WHICH names are bound: the formatted program still runs.
    const ran = await runOn("run", `${dir}/sortme.vl`);
    if (ran.code !== 0 || ran.out !== "6\n") {
      throw new Error(`formatted output did not run (rc ${ran.code}): ${JSON.stringify(ran.out)}`);
    }
  },
});

// D1653 — AN `extern function` DECLARATION IS TOKEN-RECOVERED, NOT ARENA-WALKED.
//
// The parser banks an extern in the program-wide manifest and mints NO node (it has no body
// and no local index), so the arena walk the printer runs could not see it and the formatted
// program came back WITHOUT the declaration — `vl fmt` rc 0, and the output an `undeclared
// identifier` at every call. Recovered from `P.toks` the way `import` is, and placed by
// source line rather than hoisted, since an extern may be written anywhere at top level.
Deno.test({
  name: "vl-fmt: an `extern function` declaration survives, where it was written",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "// A header.",
      'import { pi } from "./lib"',
      "",
      "extern function nowMillis(): i64 // the host clock",
      "",
      "print(pi)",
      "",
      "// Declared after a statement, with its own comment.",
      "export extern function hostEcho(x: i32): i32",
      "",
      "print(hostEcho(3))",
      "",
      "extern function wrapped(",
      "  a: i32,",
      "  b: i32,",
      "): i32",
      "",
      "print(wrapped(1, 2))",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected the source (rc ${r.code}):\n${r.err}`);
    }
    for (
      const decl of [
        "extern function nowMillis(): i64",
        "export extern function hostEcho(x: i32): i32",
        "extern function wrapped(a: i32, b: i32): i32",
      ]
    ) {
      if (!r.out.includes(decl)) {
        throw new Error(`fmt dropped or re-spelled \`${decl}\`:\n${r.out}`);
      }
    }
    // POSITION, not just survival: `hostEcho` was written after the first `print`, so a
    // printer that hoisted every extern to the import block would still pass the check above.
    if (r.out.indexOf("hostEcho") < r.out.indexOf("print(pi)")) {
      throw new Error(`the extern was hoisted out of its place:\n${r.out}`);
    }
    if (!r.out.includes("extern function nowMillis(): i64 // the host clock")) {
      throw new Error(`the extern's trailing comment was lost:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    // The formatted program is still the same program: it re-parses and type-checks with
    // every extern in scope. (A dropped declaration reads as `undeclared identifier`, not as
    // a formatting difference, which is what made this silent.)
    const dir = await makeTempDir({ prefix: "vl_fmt_extern_" });
    try {
      await Deno.writeTextFile(`${dir}/lib.vl`, "export const pi = 3\n");
      await Deno.writeTextFile(`${dir}/main.vl`, r.out);
      const checked = await runOn("check", `${dir}/main.vl`);
      if (checked.code !== 0) {
        throw new Error(
          `the formatted program no longer checks (rc ${checked.code}):\n${checked.out}${checked.err}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
    // A comment INSIDE the declaration takes the verbatim path — collapsing it would splice
    // the return type onto the `//` line.
    const withComment = [
      "extern function commented(",
      "  // the first one",
      "  a: i32,",
      "  b: i32,",
      "): i32",
      "",
      "print(commented(1, 2))",
      "",
    ].join("\n");
    const c = await run([], withComment);
    if (c.code !== 0) {
      throw new Error(`vl fmt rejected the comment form (rc ${c.code}):\n${c.err}`);
    }
    if (!c.out.includes("// the first one") || !c.out.includes("): i32")) {
      throw new Error(`the comment inside the parameter list was lost:\n${c.out}`);
    }
    const c2 = await run([], c.out);
    if (c2.out !== c.out) {
      throw new Error(`the comment form is not idempotent:\n${c2.out}`);
    }
  },
});

// AN `extern let` / `extern const` IS PRINTED ONCE, WHERE IT WAS WRITTEN. Unlike an `extern
// function` it DOES mint a node (a `LetDecl`, so the checker and emitter treat it as a module
// global), so it reaches the printer twice — through the token recovery and through the arena
// walk — and the walk would print it as a plain `let`, dropping `extern`. The walk skips it.
Deno.test({
  name: "vl-fmt: an `extern let` / `extern const` survives once, in place and canonical",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "export   extern let  rax :  i64 // the accumulator",
      "print(rax)",
      "// Declared after a statement.",
      "extern const width: i32",
      "print(width)",
      "",
    ].join("\n");
    const r = await run([], src);
    const want = [
      "export extern let rax: i64 // the accumulator",
      "print(rax)",
      "// Declared after a statement.",
      "extern const width: i32",
      "print(width)",
      "",
    ].join("\n");
    if (r.code !== 0 || r.out !== want) {
      throw new Error(`want (rc 0):\n${want}\ngot (rc ${r.code}):\n${r.out}${r.err}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
  },
});

// The object-literal METHOD SHORTHAND is a surface form `vl fmt` canonicalises to the arrow
// field it desugars to. Both spellings are legal and the corpus is formatted, so the shorthand
// survives only in a test that reads its text — this one. `tests/cases/objects/method-*` hold
// the arrow spelling the formatter produces.
Deno.test({
  name: "vl-fmt: object method shorthand canonicalises to an arrow field, and the two agree",
  ignore: !ENABLED,
  fn: async () => {
    // Block body, expression body, and a parameterised one with a return annotation.
    const shorthand = [
      "const o = {",
      "  base: 7,",
      "  f() {",
      '    return "ok"',
      "  },",
      "  triple(x: i32) x + x + x,",
      "  add(a: i32, b: i32): i32 {",
      "    return a + b",
      "  },",
      "}",
      "print(o.f())",
      "print(o.triple(10))",
      "print(o.add(1, 2))",
      "print(o.base)",
      "",
    ].join("\n");
    const r = await run([], shorthand);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected the shorthand (rc ${r.code}):\n${r.err}`);
    }
    for (
      const arrow of [
        "f: () => {",
        "triple: (x: i32) => x + x + x,",
        "add: (a: i32, b: i32): i32 => {",
      ]
    ) {
      if (!r.out.includes(arrow)) {
        throw new Error(`the shorthand did not canonicalise to \`${arrow}\`:\n${r.out}`);
      }
    }
    const again = await run([], r.out);
    if (again.out !== r.out) {
      throw new Error(`the arrow form is not a fixed point:\n${again.out}`);
    }
    // THE SPELLINGS AGREE, which is what makes the canonicalisation a formatting change and
    // not a rewrite: the same printed output, and the same wasm byte for byte.
    const dir = await makeTempDir({ prefix: "vl_fmt_shorthand_" });
    try {
      const a = `${dir}/a.vl`;
      const b = `${dir}/b.vl`;
      await Deno.writeTextFile(a, shorthand);
      await Deno.writeTextFile(b, r.out);
      const ra = await runOn("run", a);
      const rb = await runOn("run", b);
      if (ra.code !== 0 || rb.code !== 0) {
        throw new Error(`a spelling did not run (${ra.code}/${rb.code}):\n${ra.err}${rb.err}`);
      }
      if (ra.out !== rb.out) {
        throw new Error(`the two spellings printed differently:\n${ra.out}\n---\n${rb.out}`);
      }
      const bytesOf = async (file: string): Promise<Uint8Array> => {
        const out = `${file}.wasm`;
        const { code, stderr } = await new Deno.Command(VL, {
          args: ["build", file, "-o", out, "--compiler", COMPILER],
          stdout: "piped",
          stderr: "piped",
          env: nativeEnv({ NO_COLOR: "1" }),
        }).output();
        if (code !== 0) {
          throw new Error(`build failed for ${file}: ${new TextDecoder().decode(stderr)}`);
        }
        return await Deno.readFile(out);
      };
      const wa = await bytesOf(a);
      const wb = await bytesOf(b);
      if (wa.length !== wb.length || !wa.every((v, i) => v === wb[i])) {
        throw new Error(
          `the two spellings emitted different wasm (${wa.length} vs ${wb.length} bytes)`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D3478 (sunpa SP-004) — a FIELD shorthand prints as written and a written `seq: seq` stays
// written; a literal that fits is one line, however it was wrapped. Covers sunpa's two lines,
// a one-field shorthand in body position (parenthesised, returned, an arrow body), a
// several-field one and a lone `{ id, }` as a body and a `match` arm (D3475), nesting, a
// comment inside the braces (the verbatim path) and a trailing comma. The round trip is
// graded three ways: the exact text, a fixed point, and byte-identical wasm for both.
Deno.test({
  name: "vl-fmt: a field written as shorthand stays shorthand, and the two spellings agree (D3478)",
  ignore: !ENABLED,
  fn: async () => {
    const head = [
      "type Intent = { seq: i32, moveX: i32, moveY: i32, aimX: i32, attack: boolean }",
      "type P = { id: i32 }",
      "type Q = { p: P, n: i32 }",
      "type R = { id: i32, n: i32 }",
      "function intents(seq: i32, moveX: i32, moveY: i32, aimX: i32) {",
      "  const attack = true",
      "  const pending: Intent[] = []",
      "  const i: Intent = { seq, moveX, moveY, aimX, attack }",
      "  pending.push({ seq, moveX, moveY, aimX, attack })",
    ];
    const tail = [
      "  pending.push(",
      "    {",
      "      seq, // the sequence number",
      "      moveX,",
      "      moveY,",
      "      aimX,",
      "      attack,",
      "    },",
      "  )",
      "  return i.seq + pending[1].moveX + pending[2].moveY + pending.length",
      "}",
      "function nested(id: i32, n: i32): Q { return ({ p: { id }, n }) }",
      "function wrapped(id: i32): P { return ({ id }) }",
      "function returned(id: i32): P { return { id } }",
      "const lambda = (id: i32): P => ({ id })",
      "function block(id: i32): i32 { return id }",
      "function pair(id: i32, n: i32): Q { return { p: { id }, n } }",
      "function bare(id: i32, n: i32): R { return { id, n } }",
      "function lone(id: i32): P { return { id, } }",
      "function arm(k: i32, id: i32, n: i32): R {",
      "  return match k {",
      "    0 => { id, n }",
      "    _ => { id: n, n }",
      "  }",
      "}",
      "print(intents(1, 2, 3, 4))",
      "const q = nested(6, 7)",
      "print(q.p.id + q.n + wrapped(8).id + returned(9).id + lambda(10).id + block(11))",
      "print(pair(1, 2).n + bare(3, 4).id + arm(0, 5, 6).id + arm(1, 7, 8).id)",
      "print(lone(9).id)",
      "",
    ];
    const input = [
      ...head,
      "  pending.push({",
      "    seq: seq,",
      "    moveX,",
      "    moveY: 3,",
      "    aimX,",
      "    attack,",
      "  })",
      "  pending.push({ seq, moveX, moveY, aimX, attack, })",
      "  pending.push({",
      "    seq, // the sequence number",
      "    moveX,",
      "    moveY,",
      "    aimX,",
      "    attack,",
      "  })",
      ...tail.slice(9),
    ].join("\n");
    const want = [
      ...head,
      "  pending.push({ seq: seq, moveX, moveY: 3, aimX, attack })",
      "  pending.push({ seq, moveX, moveY, aimX, attack })",
      ...tail,
    ].join("\n");
    const r = await run([], input);
    if (r.code !== 0) throw new Error(`vl fmt rejected the input (rc ${r.code}):\n${r.err}`);
    if (r.out !== want) {
      throw new Error(`want:\n${want}\n--- got:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.out !== r.out) throw new Error(`not a fixed point:\n${again.out}`);
    const dir = await makeTempDir({ prefix: "vl_fmt_field_shorthand_" });
    try {
      const a = `${dir}/a.vl`;
      const b = `${dir}/b.vl`;
      await Deno.writeTextFile(a, input);
      await Deno.writeTextFile(b, r.out);
      const ra = await runOn("run", a);
      const rb = await runOn("run", b);
      if (ra.code !== 0 || rb.code !== 0 || ra.out !== "10\n51\n18\n9\n" || rb.out !== ra.out) {
        throw new Error(
          `want 10, 51, 18 and 9 from both, got rc ${ra.code}/${rb.code}:\n${ra.out}${ra.err}---\n${rb.out}${rb.err}`,
        );
      }
      const bytesOf = async (file: string): Promise<Uint8Array> => {
        const out = `${file}.wasm`;
        const { code, stderr } = await new Deno.Command(VL, {
          args: ["build", file, "-o", out, "--compiler", COMPILER],
          stdout: "piped",
          stderr: "piped",
          env: nativeEnv({ NO_COLOR: "1" }),
        }).output();
        if (code !== 0) {
          throw new Error(`build failed for ${file}: ${new TextDecoder().decode(stderr)}`);
        }
        return await Deno.readFile(out);
      };
      const wa = await bytesOf(a);
      const wb = await bytesOf(b);
      if (wa.length !== wb.length || !wa.every((v, i) => v === wb[i])) {
        throw new Error(`input and output emitted different wasm (${wa.length} vs ${wb.length} bytes)`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D2292 — a CONTROL: the same shorthand, positioned so `looksLikeObject`'s own lookahead
// decides the enclosing `{` is an object rather than a block, not `parseObjLit`'s disjoint
// shorthand arm (which the test above exercises via `const o = { … }`, an expression position
// with no block/object ambiguity to resolve). `vl fmt` canonicalises every shorthand to an
// arrow field, so a fixture under `tests/cases/` cannot stay fmt-clean AND keep exercising this
// branch — only a raw, unformatted source read here can. This proves genuine same-line
// shorthand still resolves as a method; it does NOT exercise the same-line REQUIREMENT itself
// (both cases here already have their `{` on the same line) — the sibling test below does that.
Deno.test({
  name: "vl-fmt: a same-line method shorthand as a returned object's sole member is an object",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "function mk1() {",
      '  return { greet() { return "hi" } }',
      "}",
      "print(mk1().greet())",
      "",
      "function mk2() {",
      "  return { double(n: i32) { return n * 2 } }",
      "}",
      "print(mk2().double(4))",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected the shorthand (rc ${r.code}):\n${r.err}`);
    }
    for (const arrow of ["greet: () => {", "double: (n: i32) => {"]) {
      if (!r.out.includes(arrow)) {
        throw new Error(`the shorthand did not canonicalise to \`${arrow}\`:\n${r.out}`);
      }
    }
    const again = await run([], r.out);
    if (again.out !== r.out) {
      throw new Error(`the arrow form is not a fixed point:\n${again.out}`);
    }
    const dir = await makeTempDir({ prefix: "vl_fmt_shorthand_body_" });
    try {
      const a = `${dir}/a.vl`;
      const b = `${dir}/b.vl`;
      await Deno.writeTextFile(a, src);
      await Deno.writeTextFile(b, r.out);
      const ra = await runOn("run", a);
      const rb = await runOn("run", b);
      if (ra.code !== 0 || rb.code !== 0) {
        throw new Error(`a spelling did not run (${ra.code}/${rb.code}):\n${ra.err}${rb.err}`);
      }
      if (ra.out !== rb.out) {
        throw new Error(`the two spellings printed differently:\n${ra.out}\n---\n${rb.out}`);
      }
      // Both spellings run as an object with a method — never as a block whose two statements
      // are an unrelated call and a discarded trailing brace.
      if (ra.out !== "hi\n8\n") {
        throw new Error(`expected \`hi\\n8\\n\`, got ${JSON.stringify(ra.out)}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D2292 — the REGRESSION PIN, unlike the control above: each case here is a call whose
// argument list `parenLooksLikeParamList`'s removed positive check could never rule out on
// shape alone (zero arguments, a bare-identifier argument), reached through the same
// `looksLikeObject` LPAREN branch, with its `{` on the NEXT LINE — the shape that misparsed
// before this row and is closed only by the same-line rule. Raw, unformatted source for the
// same reason as the control: `vl fmt` never emits a call statement adjacent to a brace-led
// one without a line break between them, so this shape does not survive as a `tests/cases/`
// fixture (mk14/mk16 in call-first-stmt-then-brace-tail.vl commit it anyway, post-format,
// since neither is shorthand and both are already fmt-clean — this test exercises the exact
// same programs through a second, independent harness).
Deno.test({
  name: "vl-fmt: a call followed by a newline then a brace-led statement is a block, never a method",
  ignore: !ENABLED,
  fn: async () => {
    const cases: Array<{ src: string; want: string }> = [
      {
        src: [
          "type Q = { x: i32 }",
          "function mk(n: i32): Q {",
          '  print("mk")',
          "  {",
          '    print("in")',
          "  }",
          "  return { x: n }",
          "}",
          "print(mk(3).x)",
          "",
        ].join("\n"),
        want: "mk\nin\n3\n",
      },
      {
        src: [
          "type Q = { x: i32 }",
          "function foo() { print(\"foo\") }",
          "function mk(n: i32): Q {",
          "  foo()",
          "  {",
          '    print("in")',
          "  }",
          "  return { x: n }",
          "}",
          "print(mk(3).x)",
          "",
        ].join("\n"),
        want: "foo\nin\n3\n",
      },
      {
        src: [
          "type Q = { x: i32 }",
          "function mk(n: i32): Q {",
          "  print(n)",
          "  {",
          '    print("in")',
          "  }",
          "  return { x: n }",
          "}",
          "print(mk(3).x)",
          "",
        ].join("\n"),
        want: "3\nin\n3\n",
      },
    ];
    const dir = await makeTempDir({ prefix: "vl_fmt_call_then_brace_" });
    try {
      for (const [i, c] of cases.entries()) {
        const r = await run([], c.src);
        if (r.code !== 0) {
          throw new Error(`case ${i}: vl fmt rejected a plain call-then-brace block (rc ${r.code}):\n${r.err}`);
        }
        // Not shorthand, so formatting is a no-op — a change here would mean the shape was
        // read as something other than a call statement followed by an object statement.
        if (r.out !== c.src) {
          throw new Error(`case ${i}: vl fmt changed a call-then-brace block:\n${r.out}`);
        }
        const f = `${dir}/case${i}.vl`;
        await Deno.writeTextFile(f, c.src);
        const rr = await runOn("run", f);
        if (rr.code !== 0) {
          throw new Error(`case ${i}: did not run (rc ${rr.code}):\n${rr.err}`);
        }
        if (rr.out !== c.want) {
          throw new Error(`case ${i}: expected ${JSON.stringify(c.want)}, got ${JSON.stringify(rr.out)}`);
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D1880 — A MID-FILE `import` IS HOISTED ALONE, NOT WITH THE FILE'S COMMENTS.
//
// `emitImports` runs before the statement walk and emits every `import` at the top whatever
// line it was written on. It flushed EVERY pending comment before that line, so a mid-file
// import carried the whole file's comments into the import region and left the declarations
// they described bare. A hoist may take only the import's OWN lead: the contiguous run of
// own-line comments directly above it, with no blank line inside. Adjacency is what tells the
// two apart — a blank line makes the comment the previous declaration's.
Deno.test({
  name: "vl-fmt: a mid-file import is hoisted without the comments above it (D1880)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "const a = 1",
      "",
      "// this comment belongs to `b`",
      "const b = 2",
      "",
      "// the string renderer",
      "// on two lines",
      'import { toString } from "std:fmt"',
      "",
      "print(toString(a + b))",
      "",
    ].join("\n");
    const want = [
      "// the string renderer",
      "// on two lines",
      'import { toString } from "std:fmt"',
      "",
      "const a = 1",
      "",
      "// this comment belongs to `b`",
      "const b = 2",
      "",
      "print(toString(a + b))",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out !== want) {
      throw new Error(`want:\n${want}\n---\ngot:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    const dir = await makeTempDir({ prefix: "vl_fmt_import_cmt_" });
    try {
      const file = `${dir}/main.vl`;
      await Deno.writeTextFile(file, r.out);
      const ran = await runOn("run", file);
      if (ran.code !== 0 || ran.out !== "3\n") {
        throw new Error(
          `formatted output did not run (rc ${ran.code}): ${JSON.stringify(ran.out)}\n${ran.err}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D1880, SECOND ITEM — A FILE-HEADER COMMENT ABOVE TOP-OF-FILE IMPORTS STILL LEADS THEM.
//
// The narrowed rule applies only to an import HOISTED past code. One in the file's leading
// region moves nowhere, so it keeps taking the pending comments before it — which is what
// keeps a header separated from the imports by a blank line above them rather than below.
Deno.test({
  name: "vl-fmt: a file-header comment stays above top-of-file imports (D1880)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "// A file header comment, separated from the imports by a blank line.",
      "",
      'import { toString } from "std:fmt"',
      "",
      "// a lead on the first declaration",
      "const a = 1",
      "",
      "print(toString(a))",
      "",
    ].join("\n");
    const r = await run([], src);
    if (r.code !== 0) {
      throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    }
    if (r.out !== src) {
      throw new Error(`the header or the lead moved:\n${r.out}`);
    }
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
  },
});

// D1998 — A LABELLED LOOP OPENING A BLOCK ROUND-TRIPS, AND A MULTI-LINE `if`-EXPRESSION ARM
// KEEPS ITS STATEMENTS.
//
// A labelled loop `@B while …` first in a block is a block, so `vl fmt` must reproduce it byte for byte.
// An `if` expression whose arms are not one simple expression each used to go through the
// whitespace-collapsing slice (joining an arm's statements onto one line, which re-parsed
// `const t = 4` / `[t][0]` as an index), and an `else if` arm rendered only its FIRST
// statement. Both now render every arm as a block, and the output must still run the same —
// in a binding, an arrow body and a lambda passed as a call argument.
Deno.test({
  name: "vl-fmt: a labelled loop first in a block, and multi-line if-expression arms (D1998)",
  ignore: !ENABLED,
  fn: async () => {
    const witness = [
      "function f(c: boolean): i32 {",
      "  let n = 0",
      "  if c {",
      "    n = 1",
      "  } else {",
      "    @B while true {",
      "      n = 2",
      "      break @B",
      "    }",
      "  }",
      "  return n",
      "}",
      "print(f(false))",
      "",
    ].join("\n");
    const w = await run([], witness);
    if (w.code !== 0 || w.out !== witness) {
      throw new Error(`the labelled-loop witness did not round-trip (rc ${w.code}):\n${w.out}${w.err}`);
    }
    const cases: { src: string; want: string; prints: string }[] = [
      {
        src: [
          "function k(a: boolean, b: boolean): i32 {",
          "  let q = 0",
          "  const r = if a { 1 } else if b {",
          "    q = 5",
          "    q + 1",
          "  } else { 3 }",
          "  return r",
          "}",
          "print(k(false, true))",
          "",
        ].join("\n"),
        want: [
          "function k(a: boolean, b: boolean): i32 {",
          "  let q = 0",
          "  const r = if a {",
          "    1",
          "  } else if b {",
          "    q = 5",
          "    q + 1",
          "  } else {",
          "    3",
          "  }",
          "  return r",
          "}",
          "print(k(false, true))",
          "",
        ].join("\n"),
        prints: "6\n",
      },
      {
        src: [
          "function k(a: boolean): i32 {",
          "  const r = if a {",
          "    const t = 4",
          "    [t][0]",
          "  } else { 3 }",
          "  return r",
          "}",
          "print(k(true))",
          "",
        ].join("\n"),
        want: [
          "function k(a: boolean): i32 {",
          "  const r = if a {",
          "    const t = 4",
          "    [t][0]",
          "  } else {",
          "    3",
          "  }",
          "  return r",
          "}",
          "print(k(true))",
          "",
        ].join("\n"),
        prints: "4\n",
      },
      // an arrow body
      {
        src: [
          "function k(a: boolean): i32 {",
          "  const f = () => if a {",
          "    const t = 4",
          "    [t][0]",
          "  } else { 3 }",
          "  return f()",
          "}",
          "print(k(true))",
          "",
        ].join("\n"),
        want: [
          "function k(a: boolean): i32 {",
          "  const f = () => if a {",
          "    const t = 4",
          "    [t][0]",
          "  } else {",
          "    3",
          "  }",
          "  return f()",
          "}",
          "print(k(true))",
          "",
        ].join("\n"),
        prints: "4\n",
      },
      // an arrow body with an `else if` arm
      {
        src: [
          "function k(a: boolean): i32 {",
          "  let q = 0",
          "  const f = (x: i32) => if a {",
          "    q = x",
          "    q",
          "  } else if !a {",
          "    q = 5",
          "    -q",
          "  } else { 3 }",
          "  return f(2)",
          "}",
          "print(k(false))",
          "",
        ].join("\n"),
        want: [
          "function k(a: boolean): i32 {",
          "  let q = 0",
          "  const f = (x: i32) => if a {",
          "    q = x",
          "    q",
          "  } else if !a {",
          "    q = 5",
          "    -q",
          "  } else {",
          "    3",
          "  }",
          "  return f(2)",
          "}",
          "print(k(false))",
          "",
        ].join("\n"),
        prints: "-5\n",
      },
      // a lambda passed as a call argument
      {
        src: [
          "function k(xs: i32[]): i32[] {",
          "  return xs.map((x: i32) => if x > 1 {",
          "    const t = x * 2",
          "    [t][0]",
          "  } else { x })",
          "}",
          "print(k([1, 2])[1])",
          "",
        ].join("\n"),
        want: [
          "function k(xs: i32[]): i32[] {",
          "  return xs.map(",
          "    (x: i32) => if x > 1 {",
          "      const t = x * 2",
          "      [t][0]",
          "    } else {",
          "      x",
          "    },",
          "  )",
          "}",
          "print(k([1, 2])[1])",
          "",
        ].join("\n"),
        prints: "4\n",
      },
    ];
    const dir = await makeTempDir({ prefix: "vl_fmt_d1998_" });
    try {
      for (const c of cases) {
        const r = await run([], c.src);
        if (r.code !== 0 || r.out !== c.want) {
          throw new Error(`want:\n${c.want}\n---\ngot (rc ${r.code}):\n${r.out}${r.err}`);
        }
        const again = await run([], r.out);
        if (again.code !== 0 || again.out !== r.out) {
          throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
        }
        const file = `${dir}/main.vl`;
        await Deno.writeTextFile(file, r.out);
        const ran = await runOn("run", file);
        if (ran.code !== 0 || ran.out !== c.prints) {
          throw new Error(`formatted output ran wrong (rc ${ran.code}): want ${JSON.stringify(c.prints)}, got ${JSON.stringify(ran.out)}\n${ran.err}`);
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D3374 — A LABEL IS `@name`, AND AN OBJECT-LITERAL ARM PRINTS AS THE OBJECT.
//
// `vl fmt` spells a label `@B` at the declaration and the jump, and an `if`/`else` branch or a
// `match` arm whose braces are an object literal prints as that object, with no second pair of
// braces: the parser reads `{ name: … }` there as the object since the `@` ruling. Each output
// must be a fixed point and must still run the same.
Deno.test({
  name: "vl-fmt: labels print as `@B`, and an object arm prints as the object (D3374)",
  ignore: !ENABLED,
  fn: async () => {
    const cases: { src: string; want: string; prints: string }[] = [
      {
        src: "@outer  while true {\nfor x in [1, 0] { if x == 0 { break  @outer } }\n}\n" +
          "const v = @B { if 2 > 1 { break @B 3 }\n 4 }\n@L for i in 0 until 2 { continue  @L }\nprint(v)\n",
        want: "@outer while true {\n  for x in [1, 0] {\n    if x == 0 { break @outer }\n  }\n}\n" +
          "const v = @B {\n  if 2 > 1 { break @B 3 }\n  4\n}\n@L for i in 0 until 2 { continue @L }\nprint(v)\n",
        prints: "3\n",
      },
      {
        src: "function g(c: boolean) { return if c { a: 1 } else { a: 2 } }\n" +
          "const m = (k: i32) => match k { 1 => { a: 7 }, _ => { a: 8 } }\n" +
          "const p = if 2 > 1 { x: 1, y: 2 } else { x: 3, y: 4 }\n" +
          "print(g(false).a + m(1).a + p.y)\n",
        want: "function g(c: boolean) { return if c { a: 1 } else { a: 2 } }\n" +
          "const m = (k: i32) => match k { 1 => { a: 7 }, _ => { a: 8 } }\n" +
          "const p = if 2 > 1 { x: 1, y: 2 } else { x: 3, y: 4 }\n" +
          "print(g(false).a + m(1).a + p.y)\n",
        prints: "11\n",
      },
    ];
    const dir = await makeTempDir({ prefix: "vl_fmt_label_" });
    try {
      for (const c of cases) {
        const r = await run([], c.src);
        if (r.code !== 0 || r.out !== c.want) {
          throw new Error(`want:\n${c.want}\n---\ngot (rc ${r.code}):\n${r.out}${r.err}`);
        }
        const again = await run([], r.out);
        if (again.code !== 0 || again.out !== r.out) {
          throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
        }
        const file = `${dir}/main.vl`;
        await Deno.writeTextFile(file, r.out);
        const ran = await runOn("run", file);
        if (ran.code !== 0 || ran.out !== c.prints) {
          throw new Error(`formatted output ran wrong (rc ${ran.code}): want ${JSON.stringify(c.prints)}, got ${JSON.stringify(ran.out)}\n${ran.err}`);
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// D11800 — a comment between two links of a broken `.` / `?.` chain stays between them. An
// own-line comment keeps a line of its own above the link it was written above, a trailing
// one ends the link line it trailed, and the chain breaks from its first link (or from the
// commented link, when no link is called) instead of joining onto one line.
Deno.test({
  name: "vl-fmt: a comment between chain links keeps its place (D11800)",
  ignore: !ENABLED,
  fn: async () => {
    const src = [
      "type Inner = { n: i32 }",
      "type Box = { inner: Inner | null }",
      "const xs = [1, 2, 3]",
      "const c1 = xs",
      "  .map((v) => v * 2)",
      "  // the length of the doubled list",
      "  .length",
      "const c2 = xs.map((v) => v * 3) // trailing on the map line",
      "  .length",
      "const hit: Box = { inner: { n: 7 } }",
      "const o1 = hit",
      "  .inner",
      "  // the null-safe link follows a comment",
      "  ?.n",
      "type Held = { inner: Inner }",
      "function none(): Held | null { return null }",
      "const o2 = none()",
      "  ?.inner",
      "  /// still guarded by the `?.` above",
      "  .n",
      "function f() {",
      "  return xs",
      "    .map((v) => v * 4)",
      "    // a blank line after this comment is dropped",
      "",
      "    .filter((v) => v > 4)",
      "    .length",
      "}",
      "print(c1)",
      "print(c2)",
      "print(o1)",
      "print(o2)",
      "print(f())",
      "",
    ].join("\n");
    const want = src
      .replace(
        "const c2 = xs.map((v) => v * 3) // trailing on the map line\n",
        "const c2 = xs\n  .map((v) => v * 3) // trailing on the map line\n",
      )
      .replace("const o1 = hit\n  .inner\n", "const o1 = hit.inner\n")
      .replace("const o2 = none()\n  ?.inner\n", "const o2 = none()?.inner\n")
      .replace("is dropped\n\n", "is dropped\n");
    const r = await run([], src);
    if (r.code !== 0) throw new Error(`vl fmt rejected valid source (rc ${r.code}):\n${r.err}`);
    if (r.out !== want) throw new Error(`want:\n${want}\n---\ngot:\n${r.out}`);
    const again = await run([], r.out);
    if (again.code !== 0 || again.out !== r.out) {
      throw new Error(`not idempotent (rc ${again.code}):\n${again.out}`);
    }
    const dir = await makeTempDir({ prefix: "vl_fmt_link_cmt_" });
    try {
      for (const [name, text] of [["before.vl", src], ["after.vl", r.out]]) {
        const file = `${dir}/${name}`;
        await Deno.writeTextFile(file, text);
        const ran = await runOn("run", file);
        if (ran.code !== 0 || ran.out !== "3\n3\n7\nnull\n2\n") {
          throw new Error(`${name} ran wrong (rc ${ran.code}):\n${ran.out}${ran.err}`);
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
