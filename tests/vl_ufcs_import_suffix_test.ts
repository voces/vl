// NATIVE `vl check --json` over D1230's "add this import" suffix — the exact line a
// reader can paste, appended to the `is not imported` sentence. EXACT message
// comparison, which is the half `tests/cases/modules/ufcs-not-imported*` cannot do: an
// `@error-at` directive matches by SUBSTRING, so the corpus tier passes whether the
// suffix is there or not, and it cannot see the negative (two-candidate) control at all.
//
// The rows: the entry already imports something else from the module (extend it), the
// module is only in the graph transitively (insert a fresh import), and two candidate
// modules (no suffix — the fix is a CHOICE, and no single line is right).
//
// GATING: same as tests/vl_check_json_test.ts — env-gated (`SELFHOST_NATIVE_ALIGN=1`)
// AND requires the built binary + seed wasm.
//
// @test-timing native

import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-ufcs-import-suffix] skipped — missing vl binary or seed wasm.");
}

type Diag = { severity: string; message: string };

const checkJson = async (dir: string, entry: string): Promise<Diag[]> => {
  const { stdout } = await new Deno.Command(VL, {
    args: ["check", `${dir}/${entry}`, "--json", "--compiler", COMPILER],
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std` },
  }).output();
  const out = new TextDecoder().decode(stdout).trim();
  return JSON.parse(out) as Diag[];
};

// Every ERROR message for a single-file program.
const errorsOf = async (dir: string, src: string): Promise<string[]> => {
  await Deno.writeTextFile(`${dir}/x.vl`, src);
  const diags = await checkJson(dir, "x.vl");
  return diags.filter((d) => d.severity === "error").map((d) => d.message);
};

// Every ERROR message for a multi-file program, `files` keyed by name with `entry.vl`
// the one checked.
const errorsOfFiles = async (
  dir: string,
  files: Record<string, string>,
): Promise<string[]> => {
  for (const [name, src] of Object.entries(files)) {
    await Deno.writeTextFile(`${dir}/${name}`, src);
  }
  const diags = await checkJson(dir, "entry.vl");
  return diags.filter((d) => d.severity === "error").map((d) => d.message);
};

const eq = (got: string[], want: string[], what: string) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

Deno.test({
  name: "ufcs-import suffix: the entry already imports another name from the module",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_ufcs_suffix_" });
    try {
      // A STRING receiver has no declaring module, so type-bound resolution never fires
      // and `trim` still needs importing (D1230's domain). `std:str` is already imported
      // for `join`, so the fix EXTENDS that import rather than opening a second one.
      eq(
        await errorsOf(
          dir,
          'import { join } from "std:str"\n\nprint("hi".trim())\n',
        ),
        [
          "'trim' is not imported — a free `trim(self: …)` accepting string is " +
          'exported by "std:str"; a UFCS call resolves only names in scope, so ' +
          "import `trim` from there — add `trim` to the existing " +
          '`import { … } from "std:str"`',
        ],
        "std:str, join already imported",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "ufcs-import suffix: a relative module the entry already imports from",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_ufcs_suffix_" });
    try {
      // `area` is an ORPHAN: `Box`'s home ("./base") does not export it, so type-bound
      // resolution does not fire. It lives in "./lib", which the entry already imports
      // (for `helper`), so the fix EXTENDS that relative import.
      eq(
        await errorsOfFiles(dir, {
          "base.vl": "export type Box = { v: i32 }\n\n" +
            "export function box(v: i32): Box { return { v: v } }\n",
          "lib.vl": 'import { Box } from "./base"\n\n' +
            "export function area(self: Box): i32 { return self.v * self.v }\n\n" +
            "export function helper(): i32 { return 0 }\n",
          "entry.vl": 'import { box } from "./base"\nimport { helper } from "./lib"\n\n' +
            "print(box(2).area())\n\nprint(helper())\n",
        }),
        [
          "'area' is not imported — a free `area(self: …)` accepting Box is " +
          'exported by "./lib"; a UFCS call resolves only names in scope, so ' +
          "import `area` from there — add `area` to the existing " +
          '`import { … } from "./lib"`',
        ],
        "./lib orphan, helper already imported",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "ufcs-import suffix: the module is in the graph only transitively — no existing import to extend",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_ufcs_suffix_" });
    try {
      // The entry names only `./dep`; `./dep` is what imports `std:fmt`. Nothing in
      // THIS file names `std:fmt`, so the fix has to insert a fresh import.
      eq(
        await errorsOfFiles(dir, {
          "dep.vl": 'import { toString } from "std:fmt"\n\n' +
            'export function tag(n: i32): string { return "#" + toString(n) }\n',
          "entry.vl": 'import { tag } from "./dep"\n\n' +
            'print(tag(3))\n\nprint("ab".padLeft(5, "."))\n',
        }),
        [
          "'padLeft' is not imported — a free `padLeft(self: …)` accepting string " +
          'is exported by "std:fmt"; a UFCS call resolves only names in scope, so ' +
          "import `padLeft` from there — add `import { padLeft } from " +
          '"std:fmt"`',
        ],
        "std:fmt reachable only through ./dep",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "ufcs-import suffix: NEGATIVE CONTROL — two candidate modules, no suffix",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_ufcs_suffix_" });
    try {
      // Two ORPHAN modules export `label(self: Tag)`; `Tag`'s home ("./base") exports
      // none, so type-bound resolution does not fire and both are live candidates. The
      // fix is a CHOICE between "./left" and "./right", so no single pasteable line is
      // right and the sentence stops at "from there".
      eq(
        await errorsOfFiles(dir, {
          "base.vl": "export type Tag = { n: i32 }\n\n" +
            "export function tag(n: i32): Tag { return { n: n } }\n",
          "left.vl": 'import { Tag } from "./base"\n\n' +
            'export function label(self: Tag): string { return "L" }\n\n' +
            "export function leftMark(): i32 { return 0 }\n",
          "right.vl": 'import { Tag } from "./base"\n\n' +
            'export function label(self: Tag): string { return "R" }\n\n' +
            "export function marker(): i32 { return 1 }\n",
          "entry.vl": 'import { tag } from "./base"\n' +
            'import { leftMark } from "./left"\n' +
            'import { marker } from "./right"\n\n' +
            "print(tag(1).label())\n\nprint(leftMark())\n\nprint(marker())\n",
        }),
        [
          "'label' is not imported — a free `label(self: …)` accepting Tag is " +
          'exported by "./left", "./right"; a UFCS call resolves only names in ' +
          "scope, so import `label` from there",
        ],
        "two candidates, no pasteable line",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "ufcs-import suffix: the entry binds its own same-named method — an ALIASED import (D1984)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_ufcs_suffix_" });
    try {
      // `area` is an ORPHAN in "./lib", and the entry declares its own `area(self: { w: string })`,
      // whose inline-object `self` overlaps every receiver kind, so importing the plain name would
      // collide with it (a local `area(self: string)` would not: receiver overloading). The line to paste aliases the
      // import after the receiver's type and names the call it enables.
      eq(
        await errorsOfFiles(dir, {
          "base.vl": "export type Box = { v: i32 }\n\n" +
            "export function box(v: i32): Box { return { v: v } }\n",
          "lib.vl": 'import { Box } from "./base"\n\n' +
            "export function area(self: Box): i32 { return self.v * self.v }\n\n" +
            "export function helper(): i32 { return 0 }\n",
          "entry.vl": 'import { box } from "./base"\nimport { helper } from "./lib"\n\n' +
            "function area(self: { w: string }): i32 { return self.w.length }\n\n" +
            'print(box(2).area())\n\nprint(helper())\n\nconst o = { w: "ab" }\nprint(o.area())\n',
        }),
        [
          "'area' is not imported — a free `area(self: …)` accepting Box is " +
          'exported by "./lib"; a UFCS call resolves only names in scope, and this ' +
          "module already binds `area`, so import it from there under another " +
          "name — add `area as areaBox` to the existing " +
          '`import { … } from "./lib"` and call `.areaBox(…)`',
        ],
        "./lib orphan beside a local area",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test({
  name: "ufcs-import suffix: the proposed alias is itself bound — the next free one is proposed",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_ufcs_suffix_" });
    try {
      // The entry binds both `area` and `areaBox`, so `area as areaBox` would collide in its
      // turn; the sentence proposes `areaBox2` instead.
      eq(
        await errorsOfFiles(dir, {
          "base.vl": "export type Box = { v: i32 }\n\n" +
            "export function box(v: i32): Box { return { v: v } }\n",
          "lib.vl": 'import { Box } from "./base"\n\n' +
            "export function area(self: Box): i32 { return self.v * self.v }\n\n" +
            "export function helper(): i32 { return 0 }\n",
          "entry.vl": 'import { box } from "./base"\nimport { helper } from "./lib"\n\n' +
            "function area(self: { w: string }): i32 { return self.w.length }\n\n" +
            "function areaBox(n: i32): i32 { return n }\n\n" +
            'print(box(2).area())\n\nprint(helper())\n\nconst o = { w: "ab" }\nprint(o.area())\n\n' +
            "print(areaBox(1))\n",
        }),
        [
          "'area' is not imported — a free `area(self: …)` accepting Box is " +
          'exported by "./lib"; a UFCS call resolves only names in scope, and this ' +
          "module already binds `area`, so import it from there under another " +
          "name — add `area as areaBox2` to the existing " +
          '`import { … } from "./lib"` and call `.areaBox2(…)`',
        ],
        "./lib orphan beside a local area and areaBox",
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
