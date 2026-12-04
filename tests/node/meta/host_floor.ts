// THE HOST FLOOR AGREEMENT. The imports beneath `std:fs`, `std:args`, `std:process` and
// `std:env` are stated once, by `FS_FLOOR` in compiler/check_intrinsics.vl: the slot order
// and signature of each import. Everything else reads it:
//
//   - the emitter's per-slot predicates, the checker's declarations and the builtin list;
//   - `HOST_FLOOR` in scripts/vl-host/src/main.rs, which pairs each name with a handler and
//     takes its signature from the table through build.rs (cargo test floor_).
//
// This file holds HOST_FLOOR to the table's names, refuses a signature spelled in HOST_FLOOR
// and a floor name spelled by hand in the checker or the builtin list.
// Every check is a function of source text, and each one is shown red on a perturbed copy.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "../support/tree.ts";
import { INTRINSICS_SRC, parseFloorRows } from "../support/hostFloor.ts";

const read = (p: string) => readFileSync(`${ROOT}/${p}`, "utf8");
const MAIN_RS = read("scripts/vl-host/src/main.rs");
const BUILD_RS = read("scripts/vl-host/build.rs");
const DERIVED = ["check_core_state.vl", "driver.vl"].map((f) => ({
  f: `compiler/${f}`,
  src: read(`compiler/${f}`),
}));

// A floor import's name, in every source.
const FLOOR_NAME = /^__(fs|args|proc|env)_[a-z_]*__$/;

// The difference between two name sets, or [] when they agree.
function differ(what: string, want: string[], got: string[]): string[] {
  const w = [...want].sort().join(", ");
  const g = [...got].sort().join(", ");
  return w === g ? [] : [`${what}\n  want: ${w}\n  got:  ${g}`];
}

// The text from `head` to the next line that is a lone `}`, `]` or `];` at column 0.
function block(src: string, head: string, what: string): string {
  const at = src.indexOf(head);
  if (at < 0) throw new Error(`${what}: \`${head}\` not found`);
  const rest = src.slice(at);
  const end = rest.search(/\n(}|];?)\n/);
  if (end < 0) throw new Error(`${what}: no end after \`${head}\``);
  return rest.slice(0, end);
}

// `HOST_FLOOR`'s names, in `main.rs`; a name listed twice is a problem of its own.
function hostNames(mainRs: string): string[] {
  const body = block(mainRs, "const HOST_FLOOR:", "main.rs");
  return [...body.matchAll(/\(\s*"([^"]+)",\s*floor_[a-z_]+,?\s*\)/g)].map((
    m,
  ) => m[1]);
}

// HOST_FLOOR against the table: the same names, each once, and no signature restated.
function hostProblems(intrinsics: string, mainRs: string, buildRs: string) {
  const slots = parseFloorRows(intrinsics).map((r) => r.name);
  const host = hostNames(mainRs);
  const bad = differ("main.rs HOST_FLOOR against FS_FLOOR", slots, host);
  if (new Set(host).size !== host.length) {
    bad.push("main.rs HOST_FLOOR: a name listed twice");
  }
  const sigs = [
    ...block(mainRs, "const HOST_FLOOR:", "main.rs").matchAll(
      /"[^"]*=>[^"]*"/g,
    ),
  ].map((m) => m[0]);
  if (sigs.length > 0) {
    bad.push(`main.rs HOST_FLOOR spells a signature: ${sigs.join(", ")}`);
  }
  if (!buildRs.includes("compiler/check_intrinsics.vl")) {
    bad.push("build.rs does not read FS_FLOOR");
  }
  return bad;
}

// The floor names `src` spells as string literals.
function spelledNames(src: string): string[] {
  return [...src.matchAll(/"(__[a-z_]+__)"/g)].map((m) => m[1]).filter((n) =>
    FLOOR_NAME.test(n)
  );
}

// The checker and the builtin list read the table rather than spelling a floor name.
function derivedProblems(files: { f: string; src: string }[]): string[] {
  return files.flatMap(({ f, src }) =>
    spelledNames(src).map((n) => `${f}: "${n}" spelled by hand`)
  );
}

function clean(what: string, bad: string[]) {
  if (bad.length > 0) throw new Error(`${what}\n  ${bad.join("\n  ")}`);
}

// A perturbation whose text is absent, which voids the control rather than passing it.
class VoidControl extends Error {}

// A control must make its check report, or make the table's reader throw.
function red(what: string, run: () => string[]) {
  let bad: string[];
  try {
    bad = run();
  } catch (e) {
    if (e instanceof VoidControl) throw e;
    return;
  }
  if (bad.length === 0) throw new Error(`control stayed green: ${what}`);
}

// `src` with `from` replaced once.
function perturb(src: string, from: string, to: string): string {
  if (!src.includes(from)) {
    throw new VoidControl(`control text not found: ${from}`);
  }
  return src.replace(from, to);
}

test("host floor: the table parses", () => {
  const rows = parseFloorRows(INTRINSICS_SRC);
  if (rows.length < 10) {
    throw new Error(`parsed too little: want >=10 slots, got ${rows.length}`);
  }
});

test("host floor: HOST_FLOOR names the table's imports and states no signature", () => {
  clean("HOST_FLOOR", hostProblems(INTRINSICS_SRC, MAIN_RS, BUILD_RS));
});

test("host floor: the checker and the builtin list read the table", () => {
  clean("a floor name not read from FS_FLOOR", derivedProblems(DERIVED));
});

test("host floor: every check is red on a perturbed source", () => {
  const row = '  "__env_get__", "(u8[]) => u8[]", "",';
  red("a malformed FS_FLOOR row", () =>
    hostProblems(
      perturb(INTRINSICS_SRC, row, '  "__env_get__", "(u8[]) => u8[]",'),
      MAIN_RS,
      BUILD_RS,
    ));
  red("a renamed FS_FLOOR row", () =>
    hostProblems(
      perturb(INTRINSICS_SRC, row, row.replace("__env_get__", "__env_got__")),
      MAIN_RS,
      BUILD_RS,
    ));
  red("a HOST_FLOOR row dropped", () =>
    hostProblems(
      INTRINSICS_SRC,
      perturb(MAIN_RS, '    ("__env_get__", floor_env_get),\n', ""),
      BUILD_RS,
    ));
  red("a HOST_FLOOR row restating its signature", () =>
    hostProblems(
      INTRINSICS_SRC,
      perturb(
        MAIN_RS,
        '("__env_get__", floor_env_get)',
        '("__env_get__", "(u8[]) => u8[]", floor_env_get)',
      ),
      BUILD_RS,
    ));
  red(
    "the checker spelling a floor name",
    () =>
      derivedProblems([{ f: "control.vl", src: 'const n = "__fs_read__"' }]),
  );
});
