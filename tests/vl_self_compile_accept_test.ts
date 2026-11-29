// SELF-COMPILE FUEL, AN ACCEPTED RISE — scripts/self-compile-time.sh grades the per-PR tier on the
// baseline a tree accepts (its baseline moved off the base's, and the ledger's new last line names
// it), not on the base's measured L2. The controls: an unaccepted rise reds, a baseline move with no
// ledger line reds, and a ledger line naming another PR reds. A scratch git repository holds the
// script, a base commit and a tree commit; `--pair` hands it a stage 4 reading, so nothing is built.
// No assertion library, per CLAUDE.md.

import { ROOT } from "./support/tree.ts";

const BASE_FUEL = 100_000_000_000;
const RISEN = 101_200_000_000; // +1.2% on the base, past the +1% tier

const baseline = (fuel: number) =>
  JSON.stringify(
    {
      fuel,
      collections: 20,
      peak_live_kib: 1_300_000,
      factor: 1.5,
      tier: 0.01,
      commit: "x",
      note: "test",
    },
    null,
    1,
  ) + "\n";
const ledgerLine = (fuel: number, pr: string) =>
  `${fuel}\tdeadbeef\t${pr}\ttest mechanism\n`;
const LEDGER_HEAD = "# the test ledger\n";

const run = async (
  args: string[],
  cwd: string,
  env: Record<string, string> = {},
) => {
  const { code, stdout, stderr } = await new Deno.Command(args[0], {
    args: args.slice(1),
    cwd,
    env: {
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
      ...env,
    },
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout) + dec.decode(stderr) };
};

/**
 * A repository whose base commit holds a ledgered baseline at BASE_FUEL; the tree commit on top
 * writes `tree` (baseline fuel and ledger text). Returns the grade of a stage 4 reading `fuel`.
 */
const grade = async (
  tree: { baselineFuel: number; ledger: string; baseLedger?: string },
  fuel: number,
  env: Record<string, string> = {},
) => {
  const dir = await Deno.makeTempDir({ prefix: "vl-sct-accept-" });
  try {
    await Deno.mkdir(`${dir}/scripts`, { recursive: true });
    for (const f of ["self-compile-time.sh", "self-compile-gc.sh"]) {
      await Deno.copyFile(`${ROOT}/scripts/${f}`, `${dir}/scripts/${f}`);
    }
    await Deno.mkdir(`${dir}/compiler`);
    await Deno.writeTextFile(`${dir}/compiler/entry.vl`, "print(1)\n");
    const vl = `${dir}/fake-vl`;
    await Deno.writeTextFile(vl, "#!/bin/sh\nexit 0\n");
    await Deno.chmod(vl, 0o755);
    // A stand-in allocation census: one canned row, so the grade never builds or runs a seed.
    await Deno.writeTextFile(
      `${dir}/fake-census`,
      `#!/bin/sh\nprintf '{"total_count":100,"total_bytes":1000}\\n'\n`,
    );
    await Deno.chmod(`${dir}/fake-census`, 0o755);
    await Deno.writeTextFile(`${dir}/seed.wasm`, "seed");
    await Deno.writeTextFile(
      `${dir}/scripts/self-compile-baseline.json`,
      baseline(BASE_FUEL),
    );
    await Deno.writeTextFile(
      `${dir}/scripts/self-compile-ledger.txt`,
      tree.baseLedger ?? LEDGER_HEAD + ledgerLine(BASE_FUEL, "#1"),
    );
    for (
      const a of [["git", "init", "-q"], ["git", "add", "-A"], [
        "git",
        "commit",
        "-qm",
        "base",
      ]]
    ) {
      const r = await run(a, dir);
      if (r.code !== 0) throw new Error(`${a.join(" ")}: ${r.out}`);
    }
    const base = (await run(["git", "rev-parse", "HEAD"], dir)).out.trim();
    await Deno.writeTextFile(
      `${dir}/scripts/self-compile-baseline.json`,
      baseline(tree.baselineFuel),
    );
    await Deno.writeTextFile(
      `${dir}/scripts/self-compile-ledger.txt`,
      tree.ledger,
    );
    for (
      const a of [["git", "add", "-A"], [
        "git",
        "commit",
        "-qm",
        "tree",
        "--allow-empty",
      ]]
    ) {
      const r = await run(a, dir);
      if (r.code !== 0) throw new Error(`${a.join(" ")}: ${r.out}`);
    }
    await Deno.mkdir(`${dir}/pair`);
    await Deno.writeTextFile(
      `${dir}/pair/stage4.time`,
      `[fuel] guest: ${fuel}\ncompile gc collections: 20, 1 s\npeak live after a collection: 1300000 KiB\nuser 1.0\nsys 0.1\n`,
    );
    return await run(
      ["bash", "scripts/self-compile-time.sh", "--pair", "pair"],
      dir,
      {
        VL: vl,
        SEED: "seed.wasm",
        SELF_COMPILE_BASE: base,
        SELF_COMPILE_BASE_FUEL: String(BASE_FUEL),
        ALLOC_CENSUS: `${dir}/fake-census`,
        // Hermetic: a CI runner's own pull request (GITHUB_REF) must not reach the script.
        GITHUB_REF: "",
        SELF_COMPILE_PR: "",
        PATH: Deno.env.get("PATH") ?? "",
        HOME: dir,
        ...env,
      },
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const expect = (ok: boolean, what: string, out: string) => {
  if (!ok) throw new Error(`want ${what}\n  got:\n${out.trim()}`);
};

const accepted = {
  baselineFuel: RISEN,
  ledger: LEDGER_HEAD + ledgerLine(BASE_FUEL, "#1") + ledgerLine(RISEN, "#42"),
};

Deno.test("self-compile accept: control — an unaccepted rise past the tier reds", async () => {
  const r = await grade(
    {
      baselineFuel: BASE_FUEL,
      ledger: LEDGER_HEAD + ledgerLine(BASE_FUEL, "#1"),
    },
    RISEN,
  );
  expect(
    r.code === 1 && r.out.includes("SELF-COMPILE FUEL ROSE"),
    "exit 1, fuel rose",
    r.out,
  );
});

Deno.test("self-compile accept: a rise accepted by a new baseline and a ledger line naming it passes", async () => {
  const r = await grade(accepted, RISEN, { SELF_COMPILE_PR: "42" });
  expect(
    r.code === 0 &&
      r.out.includes("the baseline this tree accepts, ledgered by #42") &&
      r.out.includes("self-compile time ok"),
    "exit 0, graded on the accepted baseline",
    r.out,
  );
});

Deno.test("self-compile accept: the PR number is read from a pull request's GITHUB_REF", async () => {
  const r = await grade(accepted, RISEN, { GITHUB_REF: "refs/pull/42/merge" });
  expect(r.code === 0, "exit 0 for #42", r.out);
  const other = await grade(accepted, RISEN, {
    GITHUB_REF: "refs/pull/43/merge",
  });
  expect(
    other.code === 1 && other.out.includes("names #42, and this is #43"),
    "exit 1 for #43",
    other.out,
  );
});

Deno.test("self-compile accept: with no PR known, a new ledger line is enough", async () => {
  const r = await grade(accepted, RISEN);
  expect(r.code === 0, "exit 0", r.out);
});

Deno.test("self-compile accept: control — a baseline move with no ledger line reds", async () => {
  const r = await grade(
    { baselineFuel: RISEN, ledger: LEDGER_HEAD + ledgerLine(BASE_FUEL, "#1") },
    RISEN,
  );
  expect(
    r.code === 1 && r.out.includes("SELF-COMPILE LEDGER"),
    "exit 1, the ledger refuses it",
    r.out,
  );
});

Deno.test("self-compile accept: control — a ledger line naming another PR reds", async () => {
  const r = await grade(accepted, RISEN, { SELF_COMPILE_PR: "43" });
  expect(
    r.code === 1 && r.out.includes("SELF-COMPILE BASELINE") &&
      r.out.includes("names #42, and this is #43"),
    "exit 1 naming the PR mismatch",
    r.out,
  );
});

Deno.test("self-compile accept: control — a ledger line already on the base does not accept a move", async () => {
  // The base's ledger ends RISEN (#1), then BASE_FUEL (#2). The tree drops that last line and moves
  // the baseline back to RISEN: the ledger's last line names it, but the base already has it.
  const r = await grade(
    {
      baselineFuel: RISEN,
      ledger: LEDGER_HEAD + ledgerLine(RISEN, "#1"),
      baseLedger: LEDGER_HEAD + ledgerLine(RISEN, "#1") +
        ledgerLine(BASE_FUEL, "#2"),
    },
    RISEN,
  );
  expect(
    r.code === 1 && r.out.includes("already on the base"),
    "exit 1, the line is the base's",
    r.out,
  );
});

Deno.test("self-compile accept: an accepted rise still reds past the tier on the accepted baseline", async () => {
  const r = await grade(accepted, Math.round(RISEN * 1.02), {
    SELF_COMPILE_PR: "42",
  });
  expect(
    r.code === 1 && r.out.includes("SELF-COMPILE FUEL ROSE"),
    "exit 1",
    r.out,
  );
});
