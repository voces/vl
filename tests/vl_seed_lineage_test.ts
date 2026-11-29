// SEED LINEAGE — scripts/seed-lineage.sh keeps one line per published seed and refuses a chain
// whose links do not hold. The controls: a tampered hash fails `--verify-last` before any
// rebuild, and a broken parent link fails `--check` unless a `# break:` line records it. Fake
// seed bytes stand in for seeds, so this needs no seed and no network. No assertion library.

import { ROOT } from "./support/tree.ts";

const SCRIPT = `${ROOT}/scripts/seed-lineage.sh`;
const COMMIT = "1".repeat(40);

const run = async (args: string[], cwd: string) => {
  const { code, stdout, stderr } = await new Deno.Command("bash", {
    args: [SCRIPT, ...args],
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

const expect = (ok: boolean, what: string, got: string) => {
  if (!ok) throw new Error(`want ${what}\n  got: ${got.trim()}`);
};

/** A scratch dir holding one fake seed per name, its bytes the name. */
const withSeeds = async (
  names: string[],
  body: (dir: string) => Promise<void>,
) => {
  const dir = await Deno.makeTempDir({ prefix: "vl-seed-lineage-" });
  try {
    for (const n of names) await Deno.writeTextFile(`${dir}/${n}`, n);
    await body(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const SEEDS = ["pub1", "fix1", "par0", "pub2", "fix2", "pub3", "fix3"];

/** Two lines whose link holds: pub2's parent is pub1. */
const twoLinks = async (dir: string) => {
  for (
    const args of [
      ["pub1", "fix1", "par0"],
      ["pub2", "fix2", "pub1"],
    ]
  ) {
    const r = await run(["--append", "l.txt", ...args, COMMIT], dir);
    expect(r.code === 0, "exit 0 on a linked append", r.err);
  }
};

Deno.test("seed-lineage: a chain whose every parent is the previous published seed checks", async () => {
  await withSeeds(SEEDS, async (dir) => {
    await twoLinks(dir);
    const r = await run(["--check", "l.txt"], dir);
    expect(
      r.code === 0 && r.out.includes("2 line(s), 0 recorded break(s)"),
      "exit 0 and 2 lines, 0 breaks",
      r.out + r.err,
    );
  });
});

Deno.test("seed-lineage: control — a tampered published hash fails --verify-last before any rebuild", async () => {
  await withSeeds(SEEDS, async (dir) => {
    await twoLinks(dir);
    const r = await run(
      ["--verify-last", "--file", "l.txt", "--seed", "pub1"],
      dir,
    );
    expect(
      r.code === 1 && r.err.includes("but the head line publishes"),
      "exit 1 naming the head's published hash",
      r.err,
    );
  });
});

Deno.test("seed-lineage: control — a broken parent link fails --check", async () => {
  await withSeeds(SEEDS, async (dir) => {
    await twoLinks(dir);
    const fix1 =
      (await run(["--append", "x.txt", "fix1", "fix1", "fix1", COMMIT], dir))
        .out
        .split(" ")[1];
    // The fixpoint of line 1 is not its published seed, so naming it as the parent breaks the link.
    const text = await Deno.readTextFile(`${dir}/l.txt`);
    await Deno.writeTextFile(
      `${dir}/l.txt`,
      `${text}${"3".repeat(64)} ${"4".repeat(64)} ${fix1} ${COMMIT}\n`,
    );
    const r = await run(["--check", "l.txt"], dir);
    expect(
      r.code === 1 && r.out.includes("line 3: broken link"),
      "exit 1 naming line 3's broken link",
      r.out + r.err,
    );
  });
});

Deno.test("seed-lineage: --append records a broken link as a break and exits 1, and the chain then checks", async () => {
  await withSeeds(SEEDS, async (dir) => {
    await twoLinks(dir);
    const a = await run(
      ["--append", "l.txt", "pub3", "fix3", "fix2", COMMIT],
      dir,
    );
    expect(
      a.code === 1 && a.err.includes("recorded a break"),
      "exit 1 recording a break",
      a.err,
    );
    const c = await run(["--check", "l.txt"], dir);
    expect(
      c.code === 0 && c.out.includes("3 line(s), 1 recorded break(s)"),
      "exit 0 with the break counted",
      c.out + c.err,
    );
    const v = await run(
      ["--verify-last", "--file", "l.txt", "--seed", "pub3"],
      dir,
    );
    expect(
      v.code === 0 && v.out.includes("starts its chain"),
      "the head after a break has no link to replay",
      v.out + v.err,
    );
  });
});

Deno.test("seed-lineage: --append --break records an unproven link even when the hashes link", async () => {
  await withSeeds(SEEDS, async (dir) => {
    await twoLinks(dir);
    const a = await run(
      [
        "--append",
        "l.txt",
        "pub3",
        "fix3",
        "pub2",
        COMMIT,
        "--break",
        "link not proven: x",
      ],
      dir,
    );
    const text = await Deno.readTextFile(`${dir}/l.txt`);
    expect(
      a.code === 1 && text.includes("# break: link not proven: x"),
      "exit 1 and the reason on a break line",
      a.err + text,
    );
  });
});

Deno.test("seed-lineage: a malformed line and a missing seed file are refused", async () => {
  await withSeeds(SEEDS, async (dir) => {
    await Deno.writeTextFile(
      `${dir}/bad.txt`,
      `${"a".repeat(64)} ${"b".repeat(64)} ${COMMIT}\n`,
    );
    const c = await run(["--check", "bad.txt"], dir);
    expect(
      c.code === 1 && c.out.includes("want 4 fields"),
      "exit 1 on 3 fields",
      c.out + c.err,
    );
    const a = await run(
      ["--append", "l.txt", "pub1", "nope", "par0", COMMIT],
      dir,
    );
    expect(
      a.code === 2 && a.err.includes("no such seed file: nope"),
      "exit 2 on a missing file",
      a.err,
    );
  });
});
