// scripts/kill-matrix/report.ts over a hand-made run: a failure registered through a
// tests/support/ helper is credited to the test file its stack names, and a directory that is
// not a mutant (a claim, the tool dir) is not listed as one.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./support/tree.ts";

const REPORT = `${ROOT}/scripts/kill-matrix/report.ts`;

function junit(cases: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n${cases}\n</testsuites>\n`;
}

function tc(name: string, cls: string, failure = ""): string {
  const body = failure ? `<failure message="x">${failure}</failure>` : "";
  return `<testcase name="${name}" classname="./${cls}" time="0.5">${body}</testcase>`;
}

test("kill-matrix report: a helper-registered failure belongs to its test file", () => {
  const dir = mkdtempSync(join(tmpdir(), "vl-kill-matrix-report-"));
  try {
    const write = (p: string, s: string) => {
      mkdirSync(`${dir}/${p.slice(0, p.lastIndexOf("/"))}`, { recursive: true });
      writeFileSync(`${dir}/${p}`, s);
    };
    const passing = [
      tc("helped", "tests/support/concurrentTests.ts"),
      tc("oracle case", "tests/support/casesWasmOracle.ts"),
      tc("plain", "tests/plain_test.ts"),
    ].join("\n");
    write("pristine/logs/j1.xml", junit(passing));
    write("pristine/status", "gate-rc=0\n");
    write("m1/status", "gate-rc=1\n");
    write(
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
    write(".claim-m1/owner", "1\n");
    write("bin/wasm-tools", "");

    const json = `${dir}/out.json`;
    const out = spawnSync(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", REPORT, dir, "--json", json],
      { encoding: "utf8" },
    );
    if (out.status !== 0) {
      throw new Error(`report failed: ${out.stderr}`);
    }

    const got = JSON.parse(readFileSync(json, "utf8")).caught.m1.join(" ");
    const want = "file:tests/owner_escape_test.ts file:tests/support/casesWasmOracle.ts";
    if (got !== want) {
      throw new Error(`caught by\n  want: ${want}\n  got:  ${got}`);
    }

    const head = out.stdout.split("\n")[0];
    if (!head.endsWith(": 1 graded, 0 not graded")) {
      throw new Error(
        `summary\n  want: ...: 1 graded, 0 not graded\n  got:  ${head}`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
