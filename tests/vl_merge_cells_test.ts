// MERGE BY CELL — scripts/merge-cells.vl merges the one-cell-per-line corpus files by key. The
// controls: two sides changing different cells merge with no conflict, and two sides changing
// the same cell differently is a reported conflict with both versions kept, never a silent pick.
// The last case runs a real `git merge` through the `.gitattributes` entry. No assertion library.

import { ROOT } from "./support/tree.ts";

const VL = `${ROOT}/scripts/vl-host/target/release/vl`;
const ignore = !(() => {
  try {
    return Deno.statSync(VL).isFile;
  } catch {
    return false;
  }
})();

const expect = (ok: boolean, what: string, got: string) => {
  if (!ok) throw new Error(`want ${what}\n  got: ${got.trim()}`);
};

const sh = async (cmd: string, args: string[], cwd: string) => {
  const { code, stdout, stderr } = await new Deno.Command(cmd, {
    args,
    cwd,
    env: { VL_STD: `${ROOT}/std` },
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout) + dec.decode(stderr) };
};

/** Merges three versions of `name` with the driver; its exit, report, and the merged text. */
const merge = async (
  name: string,
  base: string,
  ours: string,
  theirs: string,
) => {
  const dir = await Deno.makeTempDir({ prefix: "vl-merge-cells-" });
  try {
    for (const [k, t] of [["O", base], ["A", ours], ["B", theirs]]) {
      await Deno.writeTextFile(`${dir}/${k}`, t);
    }
    const r = await sh(VL, [
      "run",
      `${ROOT}/scripts/merge-cells.vl`,
      "--",
      `${dir}/O`,
      `${dir}/A`,
      `${dir}/B`,
      name,
    ], ROOT);
    return { ...r, text: await Deno.readTextFile(`${dir}/A`) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const row = (cell: string, cls: string) =>
  `{"cell": "${cell}", "class": "${cls}", "msg": ""}\n`;

Deno.test({
  name:
    "merge-cells: a cellmap's disjoint changes merge, sorted, with no conflict",
  ignore,
  fn: async () => {
    const base = row("a1", "runs") + row("a3", "runs");
    const r = await merge(
      "baseline.jsonl",
      base,
      base + row("a2", "runs"),
      row("a1", "runs") + row("a3", "loud check reject") + row("a4", "runs"),
    );
    expect(r.code === 0, "exit 0", r.out);
    expect(
      r.text === row("a1", "runs") + row("a2", "runs") +
          row("a3", "loud check reject") + row("a4", "runs"),
      "a1, a2, a3 (theirs), a4, sorted, each once",
      r.text,
    );
  },
});

Deno.test({
  name:
    "merge-cells: one cell changed differently on both sides is a reported conflict",
  ignore,
  fn: async () => {
    const base = row("a1", "runs") + row("a2", "runs");
    const r = await merge(
      "baseline.jsonl",
      base,
      row("a1", "runs") + row("a2", "loud check reject"),
      row("a1", "runs") + row("a2", "loud emit reject") + row("a5", "runs"),
    );
    expect(r.code === 1, "exit 1", r.out);
    expect(r.out.includes("a2"), "the report names a2", r.out);
    expect(
      r.text.includes("loud check reject") &&
        r.text.includes("loud emit reject") &&
        r.text.includes("<<<<<<< ours: a2") &&
        r.text.includes(">>>>>>> theirs: a2"),
      "both versions of a2 between markers",
      r.text,
    );
    expect(
      r.text.startsWith(row("a1", "runs") + row("a5", "runs")),
      "the cells that merged, written once before the markers",
      r.text,
    );
  },
});

Deno.test({
  name:
    "merge-cells: the same change on both sides, and a delete one side made, merge cleanly",
  ignore,
  fn: async () => {
    const base = row("a1", "runs") + row("a2", "runs") + row("a3", "runs");
    const r = await merge(
      "expected.jsonl",
      base,
      row("a1", "runs") + row("a2", "x"),
      row("a1", "runs") + row("a2", "x") + row("a3", "runs"),
    );
    expect(r.code === 0, "exit 0", r.out);
    expect(
      r.text === row("a1", "runs") + row("a2", "x"),
      "a1, a2 once, a3 deleted",
      r.text,
    );
  },
});

const named = (header: string, cells: string[]) =>
  `{\n "note": "${header}",\n "cells": {\n${
    cells.map((c) => `  ${c}`).join(",\n")
  }\n }\n}\n`;

Deno.test({
  name:
    "merge-cells: a named set's cells merge by key and stay JSON; a two-sided change conflicts",
  ignore,
  fn: async () => {
    const c = (k: string, v: string) => `"${k}": {"class": "${v}"}`;
    const base = named("n", [c("a1", "runs"), c("a3", "runs")]);
    const ok = await merge(
      "census/set.json",
      base,
      named("n", [c("a1", "runs"), c("a2", "runs"), c("a3", "runs")]),
      named("n", [c("a1", "runs"), c("a3", "runs"), c("a4", "runs")]),
    );
    expect(ok.code === 0, "exit 0", ok.out);
    const j = JSON.parse(ok.text);
    expect(
      Object.keys(j.cells).join(",") === "a1,a2,a3,a4" && j.note === "n",
      "cells a1..a4 under the unchanged header",
      ok.text,
    );
    const bad = await merge(
      "census/set.json",
      base,
      named("n", [c("a1", "x"), c("a3", "runs")]),
      named("n", [c("a1", "y"), c("a3", "runs")]),
    );
    expect(bad.code === 1, "exit 1", bad.out);
    expect(bad.out.includes("a1"), "the report names a1", bad.out);
  },
});

Deno.test({
  name: "merge-cells: git merges a cellmap through the .gitattributes driver",
  ignore,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl-merge-cells-git-" });
    const git = (...a: string[]) =>
      sh("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], dir);
    try {
      await git("init", "-q", "-b", "main");
      await Deno.copyFile(`${ROOT}/.gitattributes`, `${dir}/.gitattributes`);
      await git(
        "config",
        "merge.vlcells.driver",
        `${VL} run ${ROOT}/scripts/merge-cells.vl -- %O %A %B %P`,
      );
      const f = "scripts/silent-sweep/distilled/baseline.jsonl";
      await Deno.mkdir(`${dir}/scripts/silent-sweep/distilled`, {
        recursive: true,
      });
      await Deno.writeTextFile(
        `${dir}/${f}`,
        row("a1", "runs") + row("a3", "runs"),
      );
      await git("add", "-A");
      await git("commit", "-qm", "base");
      await git("checkout", "-qb", "side");
      await Deno.writeTextFile(
        `${dir}/${f}`,
        row("a1", "runs") + row("a3", "runs") + row("a4", "runs"),
      );
      await git("commit", "-qam", "side");
      await git("checkout", "-q", "main");
      // Both sides append at the end: a text merge conflicts there, a merge by cell does not.
      await Deno.writeTextFile(
        `${dir}/${f}`,
        row("a1", "runs") + row("a3", "runs") + row("a2x", "runs"),
      );
      await git("commit", "-qam", "main");
      const m = await git("merge", "--no-edit", "-q", "side");
      expect(m.code === 0, "the merge succeeds", m.out);
      const t = await Deno.readTextFile(`${dir}/${f}`);
      expect(
        t ===
          row("a1", "runs") + row("a2x", "runs") + row("a3", "runs") +
            row("a4", "runs"),
        "a1, a2x, a3, a4, each once and sorted",
        t,
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
