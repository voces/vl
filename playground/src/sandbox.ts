// Running an emitted module off the page's thread, under a wall-time budget. Each Run hands its
// bytes to a fresh worker (`runWorker.ts`), which instantiates them over the VL host-import ABI
// and posts each printed line back as it prints; a run that outlives the budget is stopped by
// terminating its worker, so no program can hang the page. DOM-free: the page, `verify.ts` and
// the node tests each supply the worker (`RunWorker`), and this module is the protocol.

import { instantiateWithSink, type LineSink } from "./runtime.ts";

/** The wall-time budget of one Run, from handing the bytes to the worker to its last reply. */
export const RUN_BUDGET_MS = 5000;

/** The most printed lines one Run keeps; a run that prints more is marked `truncated`. */
export const MAX_LINES = 10_000;

/** What the page posts to a run worker: the module to run. */
export type RunRequest = { wasm: Uint8Array };

/** What a run worker posts back: each line, `truncated` once, then exactly one end. */
export type RunReply =
  | { kind: "line"; line: string }
  | { kind: "truncated" }
  | { kind: "done" }
  | { kind: "trap"; message: string; stack?: string; codeOffsetDelta?: number };

/**
 * How a Run ended. `logs` holds what it printed before it ended, however it ended; `trap` the
 * trap's message and V8 stack; `stoppedAfterMs` the budget a stopped run overran.
 */
export type RunOutcome = {
  logs: string[];
  truncated: boolean;
  trap?: { message: string; stack?: string; codeOffsetDelta?: number };
  stoppedAfterMs?: number;
};

/** Runs one module; `workerExecutor` is the implementation the page uses. */
export type Execute = (wasm: Uint8Array) => Promise<RunOutcome>;

/** The part of a worker an executor drives: the page wraps a Web Worker, node a worker thread. */
export type RunWorker = {
  post(request: RunRequest): void;
  listen(
    onReply: (reply: RunReply) => void,
    onError: (message: string) => void,
  ): void;
  terminate(): void;
};

/** The run worker's body: run `request.wasm`, posting its lines as it prints, then its end. */
export const serveRun = async (
  request: RunRequest,
  post: (reply: RunReply) => void,
): Promise<void> => {
  // A running module never yields to the worker's event loop, so each line leaves from inside
  // the sink as it prints: a run the budget stops has already shown everything it printed.
  // MAX_LINES bounds the messages one run can post.
  let kept = 0;
  const sink: LineSink = {
    push: (line: string) => {
      if (kept === MAX_LINES) return;
      kept++;
      post({ kind: "line", line });
      if (kept === MAX_LINES) post({ kind: "truncated" });
    },
  };
  try {
    await instantiateWithSink(request.wasm, sink);
    post({ kind: "done" });
  } catch (err) {
    post({
      kind: "trap",
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
      codeOffsetDelta: (err as { codeOffsetDelta?: number } | null)?.codeOffsetDelta ?? 0,
    });
  }
};

/** Arms a run's budget: calls `stop` once `ms` have passed, and returns what cancels it. */
export type ArmStop = (ms: number, stop: () => void) => () => void;

const armByClock: ArmStop = (ms, stop) => {
  const timer = setTimeout(stop, ms);
  return () => clearTimeout(timer);
};

/**
 * An `Execute` that runs each module in a fresh worker from `spawn`, terminated when the run
 * ends or once `budgetMs` has passed (by `arm`, the clock unless a test drives it). A worker that
 * fails to start or run rejects.
 */
export const workerExecutor = (
  spawn: () => RunWorker,
  budgetMs: number = RUN_BUDGET_MS,
  arm: ArmStop = armByClock,
): Execute =>
(wasm) =>
  new Promise((resolve, reject) => {
    const worker = spawn();
    const logs: string[] = [];
    let truncated = false;
    let settled = false;
    let cancel = () => {};
    const end = (settle: () => void) => {
      if (settled) return;
      settled = true;
      cancel();
      worker.terminate();
      settle();
    };
    cancel = arm(budgetMs, () =>
      end(() => resolve({ logs, truncated, stoppedAfterMs: budgetMs })));
    worker.listen((reply) => {
      if (reply.kind === "line") {
        logs.push(reply.line);
      } else if (reply.kind === "truncated") {
        truncated = true;
      } else if (reply.kind === "done") {
        end(() =>
          resolve({ logs, truncated })
        );
      } else {
        end(() =>
          resolve({
            logs,
            truncated,
            trap: { message: reply.message, stack: reply.stack, codeOffsetDelta: reply.codeOffsetDelta },
          })
        );
      }
    }, (message) =>
      end(() =>
        reject(new Error(`the run worker failed: ${message}`))
      ));
    worker.post({ wasm });
  });
