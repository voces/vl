// scripts/kill-matrix/report.ts over a hand-made run: a failure registered through a
// tests/support/ helper is credited to the test file its stack names, and a directory that is
// not a mutant (a claim, the tool dir) is not listed as one.

const REPORT =
  new URL("../scripts/kill-matrix/report.ts", import.meta.url).pathname;

function junit(cases: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n${cases}\n</testsuites>\n`;
}

function tc(name: string, cls: string, failure = ""): string {
  const body = failure ? `<failure message="x">${failure}</failure>` : "";
  return `<testcase name="${name}" classname="./${cls}" time="0.5">${body}</testcase>`;
}

Deno.test("kill-matrix report: a helper-registered failure belongs to its test file", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const write = async (p: string, s: string) => {
      await Deno.mkdir(`${dir}/${p.slice(0, p.lastIndexOf("/"))}`, {
        recursive: true,
      });
      await Deno.writeTextFile(`${dir}/${p}`, s);
    };
    const passing = [
      tc("helped", "tests/support/concurrentTests.ts"),
      tc("oracle case", "tests/support/casesWasmOracle.ts"),
      tc("plain", "tests/plain_test.ts"),
    ].join("\n");
    await write("pristine/logs/j1.xml", junit(passing));
    await write("pristine/status", "gate-rc=0\n");
    await write("m1/status", "gate-rc=1\n");
    await write(
      "m1/logs/j1.xml",
      junit([
        tc(
          "helped",
          "tests/support/concurrentTests.ts",
          "at Array.fn (file:///w/tests/owner_escape_test.ts:130:19)",
        ),
        tc(
          "oracle case",
          "tests/support/casesWasmOracle.ts",
          "at assertCase (file:///w/tests/support/casesWasmOracle.ts:527:15)",
        ),
        tc("plain", "tests/plain_test.ts"),
      ].join("\n")),
    );
    await write(".claim-m1/owner", "1\n");
    await write("bin/wasm-tools", "");

    const json = `${dir}/out.json`;
    const out = await new Deno.Command(Deno.execPath(), {
      args: ["run", "-A", REPORT, dir, "--json", json],
      stdout: "piped",
      stderr: "piped",
    }).output();
    const text = new TextDecoder().decode(out.stdout);
    if (!out.success) {
      throw new Error(`report failed: ${new TextDecoder().decode(out.stderr)}`);
    }

    const got = JSON.parse(await Deno.readTextFile(json)).caught.m1.join(" ");
    const want =
      "file:tests/owner_escape_test.ts file:tests/support/casesWasmOracle.ts";
    if (got !== want) {
      throw new Error(`caught by\n  want: ${want}\n  got:  ${got}`);
    }

    const head = text.split("\n")[0];
    if (!head.endsWith(": 1 graded, 0 not graded")) {
      throw new Error(
        `summary\n  want: ...: 1 graded, 0 not graded\n  got:  ${head}`,
      );
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
