// The checker's per-compile state ratchet (tests/support/checkerState.ts): a `compiler/check_*.vl`
// global the reset surface does not reach survives into the next program on a shared instance
// (D18108's class). Every such global is in `scripts/checker-state-baseline.txt`, or opted out in
// `scripts/checker-state-optout.txt` with an allowed reason. The list may only shrink: a new one
// fails; one that left passes and is named, and the PR that reset it runs
// `deno run -A tests/support/checkerState.ts --write-baseline`.
import {
  BASELINE,
  KEYED_BASELINE,
  keyedOptOuts,
  keyedUnreset,
  optOuts,
  unreset,
} from "./support/checkerState.ts";

Deno.test("checker state: no global outside the reset surface beyond the baseline", () => {
  const opt = optOuts();
  const now = unreset().filter((r) => !opt.has(r));
  const base = new Set(
    Deno.readTextFileSync(BASELINE).split("\n").filter((l) => l.trim() !== ""),
  );
  const added = now.filter((r) => !base.has(r));
  if (added.length > 0) {
    throw new Error(
      `want: every checker global reset per compile (initChecker's surface) or opted out; got ` +
        `${added.length} new:\n  ${added.join("\n  ")}`,
    );
  }
  const gone = [...base].filter((r) => !now.includes(r));
  if (gone.length > 0) {
    throw new Error(
      `the baseline names ${gone.length} global(s) now reset or gone — lower it with ` +
        `\`deno run -A tests/support/checkerState.ts --write-baseline\`:\n  ${
          gone.join("\n  ")
        }`,
    );
  }
});

// D18242's class: a table keyed by node or type index that only a check off the reset surface
// clears (there, an arena-length test) answers for another program's nodes on a shared instance.
Deno.test("compiler state: no node- or type-keyed table outside the reset surface beyond the baseline", () => {
  const opt = keyedOptOuts();
  const now = keyedUnreset().filter((r) => !opt.has(r));
  const base = new Set(
    Deno.readTextFileSync(KEYED_BASELINE).split("\n").filter((l) =>
      l.trim() !== ""
    ),
  );
  const added = now.filter((r) => !base.has(r));
  if (added.length > 0) {
    throw new Error(
      `want: every node- or type-keyed compiler table cleared by the reset surface (a check such ` +
        `as an arena-length test is no reset); got ${added.length} new:\n  ${
          added.join("\n  ")
        }`,
    );
  }
  const gone = [...base].filter((r) => !now.includes(r));
  if (gone.length > 0) {
    throw new Error(
      `the keyed baseline names ${gone.length} table(s) now reset or gone — lower it with ` +
        `\`deno run -A tests/support/checkerState.ts --write-baseline\`:\n  ${
          gone.join("\n  ")
        }`,
    );
  }
});
