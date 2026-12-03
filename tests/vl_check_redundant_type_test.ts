// NATIVE `vl check` — the redundant-type-annotation lint + `--fix` (lean on
// inference). A `let x: T = init` whose initializer ALREADY infers to exactly `T`
// carries a redundant annotation: removing `: T` yields the identical type. The
// checker (compiler/typecheck.vl) flags it during the `LetDecl` check — comparing
// the init's CONTEXT-FREE type (typed before the annotation is consulted) to the
// annotation — and cli.vl surfaces a `hint` + a `--fix` that rewrites
// `let x: T = init` → `let x = init`.
//
// Conservatism is the rule: only flag when removal is PROVABLY type-identical. The
// widening / hole cases (`let x: i64 = 5`, `: f64 = 5`, an `: i64[] = []` its pushes
// infer as `i32[]`, `: i32 | null = null`) are NOT flagged — the type the init and its
// uses infer differs from the annotation, so the annotation is load-bearing.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) + needs the built binary + seed.
//
// @test-timing native

import { COMPILER, VL, exists, nativeEnv } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-check-redundant-type] skipped — missing vl binary or seed wasm.");
}

// `vl check <file> --concise` → captured stderr (diagnostics) + exit code.
const check = async (source: string): Promise<{ code: number; err: string }> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_redun_" });
  const file = `${dir}/probe.vl`;
  await Deno.writeTextFile(file, source);
  try {
    const { code, stderr } = await new Deno.Command(VL, {
      args: ["check", file, "--concise", "--compiler", COMPILER],
      stdout: "null",
      stderr: "piped",
      env: nativeEnv({ NO_COLOR: "1" }),
    }).output();
    return { code, err: new TextDecoder().decode(stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

// `vl run <file>` → its stdout.
const run = async (source: string): Promise<string> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_redun_run_" });
  const file = `${dir}/probe.vl`;
  await Deno.writeTextFile(file, source);
  try {
    const { stdout } = await new Deno.Command(VL, {
      args: ["run", file, "--compiler", COMPILER],
      stdout: "piped",
      stderr: "null",
      env: nativeEnv({ NO_COLOR: "1" }),
    }).output();
    return new TextDecoder().decode(stdout);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

// `vl check <file> --fix` → the file's text AFTER the run.
const fix = async (source: string): Promise<{ after: string; err: string }> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_redun_fix_" });
  const file = `${dir}/probe.vl`;
  await Deno.writeTextFile(file, source);
  try {
    const { stderr } = await new Deno.Command(VL, {
      args: ["check", file, "--fix", "--compiler", COMPILER],
      stdout: "null",
      stderr: "piped",
      env: nativeEnv({ NO_COLOR: "1" }),
    }).output();
    return { after: await Deno.readTextFile(file), err: new TextDecoder().decode(stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const redundantLines = (err: string): string[] =>
  err.split("\n").filter((l) => l.includes("redundant type annotation"));

Deno.test({
  name: "vl-check-redundant-type: flags `let`/`const` whose init already infers to the annotation",
  ignore: !ENABLED,
  fn: async () => {
    const r = await check(
      "let a: i32 = 5\nlet b: string = \"hi\"\nb = \"ho\"\na = 6\nprint(a + b.length)\n",
    );
    const hits = redundantLines(r.err);
    if (hits.length !== 2) {
      throw new Error(`expected 2 redundant hints, got ${hits.length}:\n${r.err}`);
    }
    if (!hits[0].includes("`a` is inferred as `i32`")) {
      throw new Error(`expected the i32 hint, got:\n${hits[0]}`);
    }
    if (!hits[1].includes("`b` is inferred as `string`")) {
      throw new Error(`expected the string hint, got:\n${hits[1]}`);
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: does NOT flag widening / hole annotations (load-bearing)",
  ignore: !ENABLED,
  fn: async () => {
    // i64/f64 widen the i32-default literal; an `i64[]` its `push(1)` would infer as `i32[]` and a
    // union element need their annotations (DECISIONS.md, "Map() infers its key and value from its
    // uses"); `null` needs its nullable type; a `const` bound to a string literal would otherwise
    // hold the literal's type (D2198) — none is redundant. The program checks clean, so the
    // absence of a hint is not a program with errors withholding them.
    const r = await check(
      "let w: i64 = 5\nlet f: f64 = 5\nlet xs: i64[] = []\nlet u: (i32 | string)[] = []\n" +
        "let n: i32 | null = null\nconst m: string = \"debug\"\nxs.push(1)\nu.push(1)\n" +
        "print(w)\nprint(f)\nprint(xs.length + u.length)\nprint(n ?? 0)\nprint(m.length)\n",
    );
    if (r.code !== 0) throw new Error(`want a clean check, got rc ${r.code}:\n${r.err}`);
    const hits = redundantLines(r.err);
    if (hits.length !== 0) {
      throw new Error(`expected NO redundant hints, got ${hits.length}:\n${r.err}`);
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: does NOT flag a list of only `null` (removing it is refused)",
  ignore: !ENABLED,
  fn: async () => {
    // Each list's elements are `null`-typed reads, a hole binding, or an `if` of such lists; without
    // the annotation the checker refuses "a list of only `null` has no element type". `y` is the
    // control that must still be flagged.
    const r = await check(
      "const a: null[] = [null, null]\nconst k = 0\nlet x = null\n" +
        "const b: null[] = [a[k], a[1]]\nconst d: null[] = [x]\n" +
        "const e: null[] = if a.length > 1 { [a[0]] } else { [a[1]] }\n" +
        "const y: i32 = k + 1\nprint(b.length + d.length + e.length + y)\n",
    );
    const hits = redundantLines(r.err);
    if (hits.length !== 1 || !hits[0].includes("`y`")) {
      throw new Error(`want one redundant hint, on \`y\`; got ${hits.length}:\n${r.err}`);
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: --fix removes `: T`, keeps a multi-token init intact, idempotent",
  ignore: !ENABLED,
  fn: async () => {
    const src =
      "let a: i32 = 5\nconst b: i32 = 1 + 2\nlet c: string = \"hi\" + \"x\"\n" +
      "let xs: i32[] = [1, 2, 3]\nprint(a + b + c.length + xs.length)\n";
    const r = await fix(src);
    const want =
      // `: T` gone; the initializers (incl. `1 + 2`, `[1, 2, 3]`) are untouched.
      // (prefer-const independently rewrites the never-reassigned `let`s.)
      "const a = 5\nconst b = 1 + 2\nconst c = \"hi\" + \"x\"\n" +
      "const xs = [1, 2, 3]\nprint(a + b + c.length + xs.length)\n";
    if (r.after !== want) {
      throw new Error(`unexpected --fix result:\n${JSON.stringify(r.after)}`);
    }
    // Re-fixing the result changes nothing (no redundant annotations remain).
    const r2 = await fix(r.after);
    if (r2.after !== want) {
      throw new Error(`--fix not idempotent:\n${JSON.stringify(r2.after)}`);
    }
    if (redundantLines((await check(r.after)).err).length !== 0) {
      throw new Error(`fixed source still reports a redundant annotation:\n${r.after}`);
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: --fix leaves widening / hole annotations in place",
  ignore: !ENABLED,
  fn: async () => {
    // `xs.push(1)` would infer `i32[]` and `u.push(1)` an `i32[]`, so `: i64[]` and the union are
    // load-bearing.
    const src = "let w: i64 = 5\nlet xs: i64[] = []\nlet u: (i32 | string)[] = []\n" +
      "xs.push(1)\nu.push(1)\nprint(w + xs.length + u.length)\n";
    const r = await fix(src);
    // The annotations must survive (prefer-const may independently flip `let`→`const`,
    // so assert on the `name: T = …` shape, not the keyword).
    for (const keep of ["w: i64 = 5", "xs: i64[] = []", "u: (i32 | string)[] = []"]) {
      if (!r.after.includes(keep)) {
        throw new Error(`a load-bearing annotation (${keep}) was wrongly removed:\n${r.after}`);
      }
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: --fix removes an empty list's annotation its stores infer",
  ignore: !ENABLED,
  fn: async () => {
    // `xs.push(1)` infers exactly `i32[]`, so `: i32[]` is redundant (the owner's 2026-12-03 Map()
    // ruling, applied to `[]`); the fixed program checks clean and prints the same value.
    const src = "let xs: i32[] = []\nxs.push(1)\nprint(xs.length + (xs[0] ?? 0))\n";
    const r = await fix(src);
    if (r.after.includes("xs: i32[]") || !r.after.includes("const xs = []")) {
      throw new Error(`want the annotation removed, got:\n${r.after}`);
    }
    const c = await check(r.after);
    if (c.code !== 0 || redundantLines(c.err).length !== 0) {
      throw new Error(`want the fixed program clean, got rc ${c.code}:\n${c.err}`);
    }
    const [before, after] = [await run(src), await run(r.after)];
    if (before !== "2\n" || after !== before) {
      throw new Error(`want "2" before and after, got ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: module-aware — reports + fixes the ENTRY's findings, not a dep's",
  ignore: !ENABLED,
  fn: async () => {
    // A graph compile merges modules, so each finding is attributed to its owning
    // module (`redunModuleAt`) and only the ENTRY's (module 0) are reported/fixed.
    // The check resolves imports first, so an import-DEPENDENT redundancy
    // (`let e: i32 = f()`, `f` imported) is detected reliably too.
    const dir = await Deno.makeTempDir({ prefix: "vl_redun_mod_" });
    try {
      // dep has its own redundant annotation (`let z: i32 = 9`) — must NOT be touched.
      await Deno.writeTextFile(
        `${dir}/dep.vl`,
        "export function f(): i32 {\n  let z: i32 = 9\n  return z\n}\n",
      );
      await Deno.writeTextFile(
        `${dir}/entry.vl`,
        // `e` is import-dependent (= f()); `arr` is an empty-array hole (keep).
        "import { f } from \"./dep\"\nlet e: i32 = f()\nlet arr: i32[] = []\narr.push(e)\nprint(arr.length)\n",
      );
      // Report (real path so imports resolve): the entry's `e` IS flagged; the
      // dep's `z` is NOT (different module).
      const rep = await new Deno.Command(VL, {
        args: ["check", `${dir}/entry.vl`, "--concise", "--compiler", COMPILER],
        stdout: "null",
        stderr: "piped",
        env: nativeEnv({ NO_COLOR: "1" }),
      }).output();
      const err = new TextDecoder().decode(rep.stderr);
      const hits = redundantLines(err);
      if (hits.length !== 1 || !hits[0].includes("`e`")) {
        throw new Error(`expected exactly the entry's \`e\` flagged, got:\n${err}`);
      }
      // --fix: removes the entry's `e` annotation, keeps the empty-array `arr`, and
      // leaves dep.vl untouched.
      await new Deno.Command(VL, {
        args: ["check", `${dir}/entry.vl`, "--fix", "--compiler", COMPILER],
        stdout: "null",
        stderr: "null",
        env: nativeEnv({ NO_COLOR: "1" }),
      }).output();
      const entryAfter = await Deno.readTextFile(`${dir}/entry.vl`);
      const depAfter = await Deno.readTextFile(`${dir}/dep.vl`);
      if (entryAfter.includes(": i32 = f()") || !/\b(let|const) e = f\(\)/.test(entryAfter)) {
        throw new Error(`entry's import-dependent annotation not removed:\n${entryAfter}`);
      }
      if (!entryAfter.includes("arr: i32[] = []")) {
        throw new Error(`empty-array annotation wrongly removed:\n${entryAfter}`);
      }
      if (!depAfter.includes("let z: i32 = 9")) {
        throw new Error(`a dependency file was wrongly modified:\n${depAfter}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "vl-check-redundant-type: flags a redundant RETURN annotation (scalar/string/string[]), and --fix keeps it",
  ignore: !ENABLED,
  fn: async () => {
    // `f`/`g`/`ss` infer exactly their annotation; `widen` (i32 body → i64),
    // `obj`/`gen` (generic `self`) are NOT flagged. `ss` returns a `string[]` built
    // from a load-bearing local (`const xs: string[] = []`, whose bare-`[]` init keeps
    // its annotation) — the RETURN annotation is redundant but the LOCAL is not.
    const src =
      "function f(a: i32, b: i32): i32 { return b }\n" +
      "function g(): string { return \"hi\" }\n" +
      "function ss(): string[] {\n  const xs: string[] = []\n  xs.push(\"a\")\n  return xs\n}\n" +
      "function widen(): i64 { return 5 }\n" +
      "function gen(self): i32 { return self.x }\n" +
      "print(f(1, 2) + g().length + ss().length + widen() + gen({x: 1}))\n";
    const hits = redundantLines((await check(src)).err);
    if (hits.length !== 3) {
      throw new Error(`expected exactly f + g + ss flagged, got ${hits.length}:\n${hits.join("\n")}`);
    }
    if (!hits[0].includes("`f`") || !hits[1].includes("`g`") || !hits[2].includes("`ss`")) {
      throw new Error(`expected f + g + ss, got:\n${hits.join("\n")}`);
    }
    // The hint stands, but `--fix` keeps every return annotation: a signature is
    // documentation even on a private helper (diderven DV-103, DV-302, DV-503).
    const r = await fix(src);
    if (r.after !== src) {
      throw new Error(`--fix must leave return annotations alone:\n${r.after}`);
    }
    if (!r.after.includes("function widen(): i64") || !r.after.includes("function gen(self): i32")) {
      throw new Error(`a load-bearing/excluded return was wrongly removed:\n${r.after}`);
    }
  },
});

// `vl check` over a two-file project (entry + sibling) → captured stderr.
const checkProject = async (
  entry: string,
  util: string,
): Promise<{ code: number; err: string }> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_redun_proj_" });
  await Deno.writeTextFile(`${dir}/main.vl`, entry);
  await Deno.writeTextFile(`${dir}/util.vl`, util);
  try {
    const { code, stderr } = await new Deno.Command(VL, {
      args: ["check", `${dir}/main.vl`, "--concise", "--compiler", COMPILER],
      stdout: "null",
      stderr: "piped",
      env: nativeEnv({ NO_COLOR: "1" }),
    }).output();
    return { code, err: new TextDecoder().decode(stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

Deno.test({
  name: "vl-check-redundant-type: finding messages demangle in a multi-module compile (D9 slot 5)",
  ignore: !ENABLED,
  fn: async () => {
    // The merge renames every top-level decl — the ENTRY's own `P` becomes `P$m0`
    // and the dep's `Pair` becomes `Pair$m1`. Both findings quote a rendered type;
    // the render goes through the user pathway (`tyToStrUser`), so the messages
    // must carry the SOURCE names.
    const util = "export type Pair = { a: i32, b: i32 }\n" +
      "export function mk(): Pair { return { a: 1, b: 2 } }\n";
    const entry = 'import { mk } from "./util"\n' +
      "type P = { a: i32 }\n" +
      "function mkP(): P { return { a: 1 } }\n" +
      "const q: P = mkP()\n" + // redundant: inferred `P` (was `P$m0`)
      "const p2 = mk()\n" +
      "const r = p2 ?? p2\n" + // dead ??: `Pair` is never null (was `Pair$m1`)
      "print(q.a + r.a)\n";
    const { err } = await checkProject(entry, util);
    if (!err.includes("`q` is inferred as `P`")) {
      throw new Error(`expected the demangled redundant-annotation hint, got:\n${err}`);
    }
    if (!err.includes("`Pair` is never null")) {
      throw new Error(`expected the demangled dead-coalesce warning, got:\n${err}`);
    }
    if (err.includes("$m")) {
      throw new Error(`a mangled name leaked into a finding message:\n${err}`);
    }
  },
});
