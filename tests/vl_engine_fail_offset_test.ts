// The offset an engine validation message names is parsed once, by the guest's
// `engineFailOffset` (compiler/engine_msg.vl). `vl check --codegen` calls it in the CLI
// pump; `vl build`/`vl run` call it through the seed's `hostEngineFailOffset`
// (compiler/host_arg.vl), so the host carries no parser of its own. It is graded on one
// case table, tests/fixtures/engine-fail-offset.txt: engine_msg.vl is a leaf, so it is
// copied beside a generated program that prints the answer for every case.
//
// @test-timing native

import { ROOT, VL, exists, nativeEnv } from "./support/tree.ts";

const TABLE = "tests/fixtures/engine-fail-offset.txt";
const LEAF = `${ROOT}/compiler/engine_msg.vl`;

type Case = { want: number; msg: string };

const cases = (): Case[] => {
  const out: Case[] = [];
  for (const line of Deno.readTextFileSync(`${ROOT}/${TABLE}`).split("\n")) {
    if (line.startsWith("#") || line.length === 0) continue;
    const bar = line.indexOf("|");
    if (bar < 0) throw new Error(`${TABLE}: not \`<want>|<message>\`: ${line}`);
    const want = Number(line.slice(0, bar));
    const msg = line.slice(bar + 1);
    if (!Number.isInteger(want)) throw new Error(`${TABLE}: want: ${line}`);
    if (/["\\|]/.test(msg)) {
      throw new Error(`${TABLE}: a message holds no \`"\`, \`\\\` or \`|\`: ${line}`);
    }
    out.push({ want, msg });
  }
  if (out.length === 0) throw new Error(`${TABLE}: no cases`);
  return out;
};

Deno.test("engine fail offset: the table is well formed and engine_msg.vl is a leaf", () => {
  cases();
  const src = Deno.readTextFileSync(LEAF);
  if (/^import\b/m.test(src)) {
    throw new Error("compiler/engine_msg.vl must import nothing: this test runs it alone");
  }
});

Deno.test("engine fail offset: the host asks the seed rather than parsing", () => {
  const rs = Deno.readTextFileSync(`${ROOT}/scripts/vl-host/src/main.rs`);
  if (!rs.includes(`"hostEngineFailOffset"`)) {
    throw new Error("main.rs: want a call of the seed's `hostEngineFailOffset`");
  }
  if (/fn engine_fail_offset\b/.test(rs)) {
    throw new Error("main.rs: want no Rust `engine_fail_offset`; the seed's parser is the one");
  }
});

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const NATIVE = GATED && exists(VL);

Deno.test({
  name: "engine fail offset: the guest's engineFailOffset answers every case",
  ignore: !NATIVE,
  fn: async () => {
    const table = cases();
    const dir = await Deno.makeTempDir({ prefix: "vl_engine_fail_offset_" });
    try {
      await Deno.copyFile(LEAF, `${dir}/engine_msg.vl`);
      const body = table.map((c) => `print(engineFailOffset("${c.msg}"))`).join("\n");
      await Deno.writeTextFile(
        `${dir}/main.vl`,
        `import { engineFailOffset } from "./engine_msg"\n${body}\n`,
      );
      const { code, stdout, stderr } = await new Deno.Command(VL, {
        args: ["run", `${dir}/main.vl`],
        stdout: "piped",
        stderr: "piped",
        env: nativeEnv({ NO_COLOR: "1" }),
      }).output();
      const out = new TextDecoder().decode(stdout);
      if (code !== 0) {
        throw new Error(`vl run exited ${code}: ${out}${new TextDecoder().decode(stderr)}`);
      }
      const got = out.trimEnd().split("\n");
      const bad = table.flatMap((c, i) =>
        String(c.want) === got[i] ? [] : [`  ${JSON.stringify(c.msg)}: want ${c.want}, got ${got[i]}`]
      );
      if (got.length !== table.length || bad.length > 0) {
        throw new Error(`engineFailOffset disagrees with ${TABLE}:\n${bad.join("\n")}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
