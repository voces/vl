// The sweep's capability-matrix selection (scripts/matrix-select.sh, scripts/sweep.md "Matrix
// selection") over the committed area map: a pull request that flips `FNREP_FLIP` grades the
// fn-value templates #11583 broke beside its rotating shard, a record compare's change grades the
// equality templates #11640 broke, a narrowing change grades the narrowing templates, an unrelated
// compiler change does not, `matrix-full` grades every shard, and the shards a previous sweep
// failed are graded again. Each runs the real script in a
// scratch repository holding the two commits. No assertion library, per CLAUDE.md.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { command } from "../support/tree.ts";
const SCRIPT =
  new URL("../../../scripts/matrix-select.sh", import.meta.url).pathname;

const git = (dir: string, ...args: string[]) => {
  const r = command("git", {
    args: [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    cwd: dir,
  });
  if (!r.success) {
    throw new Error(
      `git ${args.join(" ")}: ${new TextDecoder().decode(r.stderr)}`,
    );
  }
  return new TextDecoder().decode(r.stdout).trim();
};

// The selection for a repository whose one compiler file `path` goes from `before` to `after`.
const select = (
  path: string,
  before: string,
  after: string,
  full = false,
  retry = "",
) => {
  const dir = mkdtempSync(join(tmpdir(), "matrix-select-"));
  try {
    git(dir, "init", "-q");
    mkdirSync(`${dir}/compiler`);
    writeFileSync(`${dir}/${path}`, before);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "base");
    const base = git(dir, "rev-parse", "HEAD");
    writeFileSync(`${dir}/${path}`, after);
    git(dir, "commit", "-q", "-am", "head");
    const head = git(dir, "rev-parse", "HEAD");
    const r = command("bash", {
      args: [SCRIPT, "pr", base, head],
      cwd: dir,
      env: {
        MATRIX_DAY: "337",
        MATRIX_FULL: full ? "1" : "0",
        ...(retry === "" ? {} : { MATRIX_RETRY: retry }),
      },
    });
    if (!r.success) {
      throw new Error(
        `matrix-select.sh: ${new TextDecoder().decode(r.stderr)}`,
      );
    }
    const out = new TextDecoder().decode(r.stdout);
    const shards = out.match(/^shards=(.*)$/m)?.[1] ?? "";
    const also = (out.match(/^also=(.*)$/m)?.[1] ?? "").split(",").filter((s) =>
      s !== ""
    );
    return { shards, also };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const BROKE = [
  "fn-value-lambda-result-null",
  "fn-value-null-result-into-generic-nullable",
];

test("matrix selection: a diff flipping FNREP_FLIP grades the fn-value templates", () => {
  const got = select(
    "compiler/emit_state.vl",
    "export const FNREP_FLIP = false\n",
    "export const FNREP_FLIP = true\n",
  );
  const missing = BROKE.filter((t) => !got.also.includes(t));
  if (got.shards !== "[2]" || missing.length > 0) {
    throw new Error(
      `want: shards [2] and also holding ${
        BROKE.join(", ")
      } (matrix-areas.txt's fn-value rule); ` +
        `got: shards ${got.shards}, missing ${
          missing.join(", ") || "none"
        } of ${got.also.length} also`,
    );
  }
});

test("matrix selection: a function-storage module's change grades the fn-value templates", () => {
  const got = select("compiler/emit_mono.vl", "const a = 1\n", "const a = 2\n");
  if (!BROKE.every((t) => got.also.includes(t))) {
    throw new Error(
      `want: the fn-value templates for a change to emit_mono.vl; got: ${got.also.length} also`,
    );
  }
});

test("matrix selection: a record compare's change grades the equality templates", () => {
  const got = select(
    "compiler/ir_lower.vl",
    "const s = structEqSide(a)\n",
    "const s = structEqSide(b)\n",
  );
  const want = [
    "apart-record-nullable-list-elem-row-eq",
    "box-field-struct-eq",
    "null-pair-compare",
  ];
  const missing = want.filter((t) => !got.also.includes(t));
  if (missing.length > 0) {
    throw new Error(
      `want: the equality templates (matrix-areas.txt's equality rules); ` +
        `got: missing ${
          missing.join(", ") || "none"
        } of ${got.also.length} also`,
    );
  }
});

test("matrix selection: a narrowing change grades the narrowing templates", () => {
  for (
    const [path, before, after] of [
      ["compiler/check_narrow_flow.vl", "const a = 1\n", "const a = 2\n"],
      [
        "compiler/check_flow.vl",
        "const k = narPinOf(a)\n",
        "const k = narPinOf(b)\n",
      ],
    ]
  ) {
    const got = select(path, before, after);
    const want = [
      "alias-of-narrowed-name",
      "atom-arm-narrowed-out-of-box-joined",
    ];
    const missing = want.filter((t) => !got.also.includes(t));
    if (missing.length > 0) {
      throw new Error(
        `want: the narrowing templates for a change to ${path} (matrix-areas.txt's narrowing ` +
          `rule); ` +
          `got: missing ${missing.join(", ")} of ${got.also.length} also`,
      );
    }
  }
});

test("matrix selection: an unrelated compiler change grades its rotating shard alone", () => {
  const got = select("compiler/lex.vl", "const a = 1\n", "const a = 2\n");
  if (got.shards !== "[2]" || got.also.length !== 0) {
    throw new Error(
      `want: shards [2], no also; got: shards ${got.shards}, also ${
        got.also.join(",")
      }`,
    );
  }
});

test("matrix selection: matrix-full grades every shard", () => {
  const got = select("compiler/lex.vl", "const a = 1\n", "const a = 2\n", true);
  if (got.shards !== "[1,2,3,4,5,6,7,8]") {
    throw new Error(`want: shards [1,2,3,4,5,6,7,8]; got: ${got.shards}`);
  }
});

test("matrix selection: the shards the previous sweep failed are graded again", () => {
  const got = select(
    "compiler/lex.vl",
    "const a = 1\n",
    "const a = 2\n",
    false,
    "6,3,x,9",
  );
  if (got.shards !== "[2,3,6]") {
    throw new Error(`want: shards [2,3,6]; got: ${got.shards}`);
  }
});
