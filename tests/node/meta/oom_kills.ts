// gate.sh's OOM watch (scripts/lib/oom-kills.sh): `oom_kills` sums the host's and the cgroup's
// OOM-kill counts, and gate.sh fails a run during which the count rose. No assertion library, per
// CLAUDE.md.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { commandAsync } from "../support/tree.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;
const dec = new TextDecoder();

test("oom watch: oom_kills sums vmstat and the cgroup's count, and is empty with neither", async () => {
  const dir = await mkdtempSync(join(tmpdir(), "oom_kills_"));
  try {
    await writeFileSync(`${dir}/vmstat`, "pgfault 9\noom_kill 3\n");
    await writeFileSync(`${dir}/events`, "low 0\noom 2\noom_kill 2\n");
    const read = async (vmstat: string, events: string) => {
      const r = await commandAsync("bash", {
        args: ["-c", `. ${ROOT}scripts/lib/oom-kills.sh; oom_kills`],
        env: { OOM_VMSTAT: vmstat, OOM_CGROUP_EVENTS: events },
      });
      return dec.decode(r.stdout).trim();
    };
    const got = [
      await read(`${dir}/vmstat`, `${dir}/events`),
      await read(`${dir}/vmstat`, `${dir}/none`),
      await read(`${dir}/none`, `${dir}/none`),
    ];
    if (got.join("|") !== "5|3|") throw new Error(`want 5|3|, got ${got.join("|")}`);
    const gate = await readFileSync(`${ROOT}scripts/gate.sh`, "utf8");
    if (!gate.includes("OOM0=$(oom_kills)") || !gate.includes('[ "$OOM1" -gt "$OOM0" ]')) {
      throw new Error("want gate.sh to read oom_kills at the start and fail on a rise at the end");
    }
  } finally {
    await rmSync(dir, { recursive: true, force: true });
  }
});
