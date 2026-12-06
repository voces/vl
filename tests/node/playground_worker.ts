// THE PLAYGROUND RUNS A PROGRAM IN A WORKER, UNDER A WALL-TIME BUDGET (ROADMAP E3). Every Run's
// module runs in a fresh worker (`playground/src/sandbox.ts`, `runWorker.ts`); a run that
// outlives the budget is stopped by terminating it, keeping what it printed. Only one test reads
// the clock, and asserts only that the stop came; the rest fire the stop themselves. This suite drives
// the page's Run path (`runProgram`) with the run worker on a node worker thread, behind the
// same `self` shim `playground:verify` uses for the bundled script.
//
// Loads the real seed (`build/vl-compiler.wasm`); skips with a build note when it is missing,
// except under SELFHOST_NATIVE_ALIGN=1.
//
// Run: node --test tests/node/
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  createWasmChecker,
  type Exports,
  type WasmChecker,
} from "../../lsp/src/wasmChecker.ts";
import { sourceRunWorker } from "../../playground/nodeRunWorker.ts";
import { runProgram } from "../../playground/src/playground.ts";
import {
  type Execute,
  MAX_LINES,
  RUN_BUDGET_MS,
  type RunWorker,
  workerExecutor,
} from "../../playground/src/sandbox.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";

const module = SEED_SKIP
  ? undefined
  : new WebAssembly.Module(new Uint8Array(readFileSync(COMPILER)));
const seedChecker = (): WasmChecker => {
  if (!module) throw new Error(`no seed at ${COMPILER}`);
  const instance = new WebAssembly.Instance(module, {});
  return createWasmChecker(() => instance.exports as unknown as Exports);
};

// A short budget keeps the suite fast; the page's is RUN_BUDGET_MS, pinned below.
const BUDGET = 400;
const execute = workerExecutor(sourceRunWorker, BUDGET);
// A fresh seed instance renders a trap's report, as the page's `freshSeed` does.
const seed = () => (module ? new WebAssembly.Instance(module, {}).exports : undefined);
// The `at` lines of a trap's report.
const frames = (report: string | undefined): string[] =>
  (report ?? "").split("\n").filter((l) => l.startsWith("    at ")).map((l) => l.trim());

// The same executor with the budget's stop fired by the test, not the clock: `stopOnLine` fires it
// once the worker has delivered that many lines, and with none it never fires, so a run ends only
// by finishing or trapping. What a stop keeps, where the line cut falls and what a completed run
// prints then hold however loaded the machine is; only the test below reads the clock.
const driven = (stopOnLine?: number): Execute => {
  let stop = () => {};
  const spawn = (): RunWorker => {
    const worker = sourceRunWorker();
    let lines = 0;
    return {
      post: (request) => worker.post(request),
      terminate: () => worker.terminate(),
      listen: (onReply, onError) =>
        worker.listen((reply) => {
          onReply(reply);
          if (reply.kind === "line" && ++lines === stopOnLine) stop();
        }, onError),
    };
  };
  return workerExecutor(spawn, BUDGET, (_ms, fire) => {
    stop = fire;
    return () => {};
  });
};

const same = (got: unknown, want: unknown, what: string): void => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(
      `${what}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
    );
  }
};

test("playground worker: the page's budget is 5 s", () => {
  same(RUN_BUDGET_MS, 5000, "RUN_BUDGET_MS");
});

test("playground worker: `while true {}` is stopped at the budget", {
  skip: SEED_SKIP,
}, async () => {
  const r = await runProgram("while true {}\n", seedChecker(), { execute });
  same(r.stoppedAfterMs, BUDGET, "stoppedAfterMs");
  same(
    r.diagnostics.filter((d) => d.severity === "error").length,
    0,
    "error diagnostics",
  );
  // The stopped worker is gone; the next run starts a fresh one.
  const next = await runProgram("print(2)\n", seedChecker(), {
    execute: driven(),
  });
  same(
    [next.logs, next.stoppedAfterMs],
    [["2"], undefined],
    "the run after a stop",
  );
});

test("playground worker: a stopped run keeps what it printed", {
  skip: SEED_SKIP,
}, async () => {
  const r = await runProgram("print(1)\nwhile true {}\n", seedChecker(), {
    execute: driven(1),
  });
  same(
    [r.stoppedAfterMs, r.logs],
    [BUDGET, ["1"]],
    "stop, lines printed before the loop",
  );
});

test("playground worker: an `as!` failure writes its reason to the error output, then traps", {
  skip: SEED_SKIP,
}, async () => {
  const src =
    "function f(x: f64): i32 { return x as! i32 }\nprint(1)\nprint(f(2.5))\n";
  const r = await runProgram(src, seedChecker(), { execute: driven(), seed });
  same(r.logs, ["1"], "stdout lines");
  same(r.errs, ["as! i32 at 1:40: not exact"], "stderr lines");
  same(
    r.diagnostics.map((d) => d.message),
    ["Runtime error: unreachable"],
    "diagnostics",
  );
  same(frames(r.trapReport), [
    "at main.vl:1:27  in `f`",
    "at main.vl:3:1  in `__start__`",
  ], "frames");
  same(
    r.trapReport?.split("\n").slice(0, 2),
    ["Error: wasm trap: wasm `unreachable` instruction executed", "    (browser: unreachable)"],
    "the report's head",
  );
});

test("playground worker: a run that prints past MAX_LINES is cut there", {
  skip: SEED_SKIP,
}, async () => {
  const src = `let i = 0\nwhile i < ${
    MAX_LINES + 5
  } {\n  print(i)\n  i = i + 1\n}\n`;
  const r = await runProgram(src, seedChecker(), { execute: driven() });
  same([r.stoppedAfterMs, r.truncated, r.logs.length], [
    undefined,
    true,
    MAX_LINES,
  ], "end, cut, count");
  same(
    [r.logs[0], r.logs[MAX_LINES - 1]],
    ["0", String(MAX_LINES - 1)],
    "first and last kept line",
  );
});
