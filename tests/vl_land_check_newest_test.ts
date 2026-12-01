// `scripts/land-check-newest.jq`, the filter land-check.sh holds a PR on: each check is judged
// by its newest run on the head alone, across every check suite. A cancelled duplicate cannot
// block, an older success cannot hide a newer red, and an unfinished newest run is not ready.
const filter =
  new URL("../scripts/land-check-newest.jq", import.meta.url).pathname;

type Run = {
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string;
  completed_at: string | null;
};

const run = (
  name: string,
  status: string,
  conclusion: string | null,
  started: string,
  completed: string | null,
): Run => ({
  name,
  status,
  conclusion,
  started_at: started,
  completed_at: completed,
});

// The names land-check would hold the PR on, for these check runs.
async function notGreen(runs: Run[]): Promise<string[]> {
  const p = new Deno.Command("jq", {
    args: ["-rs", "-f", filter],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const w = p.stdin.getWriter();
  await w.write(
    new TextEncoder().encode(runs.map((r) => JSON.stringify(r)).join("\n")),
  );
  await w.close();
  const out = await p.output();
  if (!out.success) {
    throw new Error(`jq failed: ${new TextDecoder().decode(out.stderr)}`);
  }
  return new TextDecoder().decode(out.stdout).split("\n").filter((l) => l);
}

function expect(got: string[], want: string[], what: string) {
  if (got.join(",") !== want.join(",")) {
    throw new Error(`${what}\n  want: [${want}]\n  got:  [${got}]`);
  }
}

Deno.test("land-check newest: an older cancelled copy under a newer success passes", async () => {
  const got = await notGreen([
    run(
      "sweep-gate",
      "completed",
      "failure",
      "2026-12-01T00:57:04Z",
      "2026-12-01T00:57:06Z",
    ),
    run(
      "diff",
      "completed",
      "cancelled",
      "2026-12-01T00:56:39Z",
      "2026-12-01T00:57:00Z",
    ),
    run(
      "diff",
      "completed",
      "success",
      "2026-12-01T01:05:49Z",
      "2026-12-01T01:10:00Z",
    ),
    run(
      "sweep-gate",
      "completed",
      "success",
      "2026-12-01T01:13:34Z",
      "2026-12-01T01:13:40Z",
    ),
    run(
      "lint",
      "completed",
      "skipped",
      "2026-12-01T00:56:00Z",
      "2026-12-01T00:56:01Z",
    ),
  ]);
  expect(got, [], "superseded cancelled and failed copies");
});

Deno.test("land-check newest: an older success under a newer failure fails", async () => {
  const got = await notGreen([
    run(
      "diff",
      "completed",
      "success",
      "2026-12-01T00:56:39Z",
      "2026-12-01T01:00:00Z",
    ),
    run(
      "diff",
      "completed",
      "failure",
      "2026-12-01T01:05:49Z",
      "2026-12-01T01:10:00Z",
    ),
    run(
      "census",
      "completed",
      "success",
      "2026-12-01T01:05:45Z",
      "2026-12-01T01:09:00Z",
    ),
  ]);
  expect(got, ["diff"], "a newer red behind an older green");
});

Deno.test("land-check newest: an unfinished newest run is not ready", async () => {
  const got = await notGreen([
    run(
      "seed",
      "completed",
      "success",
      "2026-12-01T00:57:12Z",
      "2026-12-01T00:58:00Z",
    ),
    run("seed", "in_progress", null, "2026-12-01T01:16:00Z", null),
    run(
      "plan",
      "completed",
      "cancelled",
      "2026-12-01T00:56:38Z",
      "2026-12-01T00:57:00Z",
    ),
    run("plan", "queued", null, "2026-12-01T01:16:05Z", null),
  ]);
  expect(got, ["plan", "seed"], "newest runs still queued or running");
});

Deno.test("land-check newest: a matrix job cancelled before it expanded is superseded by newer legs", async () => {
  const passes = await notGreen([
    run(
      "record",
      "completed",
      "cancelled",
      "2026-12-01T00:56:39Z",
      "2026-12-01T00:57:00Z",
    ),
    run(
      "record (base, 1)",
      "completed",
      "success",
      "2026-12-01T01:02:42Z",
      "2026-12-01T01:08:00Z",
    ),
    run(
      "record (head, 1)",
      "completed",
      "success",
      "2026-12-01T01:00:57Z",
      "2026-12-01T01:06:00Z",
    ),
  ]);
  expect(passes, [], "a bare cancelled matrix job under newer legs");
  const legRed = await notGreen([
    run(
      "record",
      "completed",
      "cancelled",
      "2026-12-01T00:56:39Z",
      "2026-12-01T00:57:00Z",
    ),
    run(
      "record (base, 1)",
      "completed",
      "failure",
      "2026-12-01T01:02:42Z",
      "2026-12-01T01:08:00Z",
    ),
  ]);
  expect(legRed, ["record (base, 1)"], "a red leg is still red");
  const olderLegs = await notGreen([
    run(
      "record (base, 1)",
      "completed",
      "success",
      "2026-12-01T00:50:00Z",
      "2026-12-01T00:55:00Z",
    ),
    run(
      "record",
      "completed",
      "cancelled",
      "2026-12-01T00:56:39Z",
      "2026-12-01T00:57:00Z",
    ),
  ]);
  expect(olderLegs, ["record"], "a cancelled job whose legs are all older");
});
