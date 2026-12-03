// The FNREP hold ratchet's comparison (`scripts/fnrep-shadow.vl --holds-compare`, the one `--check`
// applies against scripts/fnrep-shadow/holds-baseline.txt): a reason above its baseline fails, a
// reason the baseline lacks fails, and a fall passes, named. The control is the committed baseline
// against the hold control's own count (`controls/held-keyed.vl`, one `held-keyed` class): it
// passes there, and reds against the baseline with its `held-keyed` line dropped. No assertion
// library, per CLAUDE.md.

import { exists, ROOT, seedPresent } from "./support/tree.ts";

// It runs through the vl binary and the seed, so it skips without them, as the seed-backed suites do.
const ENABLED = exists(`${ROOT}/scripts/vl-host/target/release/vl`) &&
  seedPresent(`${ROOT}/build/vl-compiler.wasm`);
const BASELINE = `${ROOT}/scripts/fnrep-shadow/holds-baseline.txt`;

// `--holds-compare` over a baseline and a counts text: its exit code and printed verdicts.
const compare = async (baseline: string, counts: string) => {
  const dir = Deno.makeTempDirSync({ prefix: "fnrep-holds-" });
  try {
    const b = `${dir}/baseline.txt`;
    const c = `${dir}/counts.txt`;
    Deno.writeTextFileSync(b, baseline);
    Deno.writeTextFileSync(c, counts);
    const r = await new Deno.Command(
      `${ROOT}/scripts/vl-host/target/release/vl`,
      {
        args: ["run", "scripts/fnrep-shadow.vl", "--", "--holds-compare", b, c],
        cwd: ROOT,
        stdout: "piped",
        stderr: "piped",
      },
    ).output();
    const out = new TextDecoder().decode(r.stdout) +
      new TextDecoder().decode(r.stderr);
    return { code: r.code, out };
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
};

const want = (
  ok: boolean,
  what: string,
  got: { code: number; out: string },
) => {
  if (!ok) throw new Error(`want: ${what}; got: exit ${got.code}\n${got.out}`);
};

Deno.test({
  name: "fnrep holds: equal counts pass, a fall passes named",
  ignore: !ENABLED,
}, async () => {
  const same = await compare(
    "held-keyed 3\nheld-shape 1\n",
    "held-keyed 3\nheld-shape 1\n",
  );
  want(
    same.code === 0 && same.out.trim() === "",
    "exit 0, nothing printed",
    same,
  );
  const fell = await compare("held-keyed 3\n", "held-keyed 2\n");
  want(
    fell.code === 0 && fell.out.includes("fell held-keyed 3 -> 2"),
    "exit 0 naming the fall",
    fell,
  );
});

Deno.test({
  name: "fnrep holds: a rise, or a reason the baseline lacks, fails",
  ignore: !ENABLED,
}, async () => {
  const rose = await compare("held-keyed 3\n", "held-keyed 4\n");
  want(
    rose.code === 1 && rose.out.includes("rise held-keyed 3 -> 4"),
    "exit 1 naming the rise",
    rose,
  );
  const added = await compare("held-keyed 3\n", "held-keyed 3\nheld-shape 1\n");
  want(
    added.code === 1 && added.out.includes("rise held-shape 0 -> 1"),
    "exit 1 naming the new reason",
    added,
  );
});

Deno.test({
  name: "fnrep holds: the committed baseline holds the control's class",
  ignore: !ENABLED,
}, async () => {
  const text = Deno.readTextFileSync(BASELINE);
  const ok = await compare(text, "held-keyed 1\n");
  want(
    ok.code === 0,
    "the control's one held-keyed class within the committed baseline",
    ok,
  );
  const dropped = text.split("\n").filter((l) => !l.startsWith("held-keyed "))
    .join("\n");
  const red = await compare(dropped, "held-keyed 1\n");
  want(
    red.code === 1,
    "a red once the baseline's held-keyed line is dropped",
    red,
  );
});
