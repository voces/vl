// The playground's run worker on `node:worker_threads`, for `verify.ts` and the node tests. The
// worker source is web Worker spelling (`self.onmessage`, `self.postMessage`); a shim over
// `parentPort` gives it that `self`, so node runs the same code the page does.
import { Worker } from "node:worker_threads";
import type { RunWorker } from "./src/sandbox.ts";

const SHIM = `const { parentPort } = require("node:worker_threads");
globalThis.self = {
  postMessage: (m) => parentPort.postMessage(m),
  set onmessage(f) { parentPort.on("message", (data) => f({ data })); },
};
`;

/** A `RunWorker` spawner that evaluates `body` (a script) behind the shim. */
export const nodeRunWorker = (body: string) => (): RunWorker => {
  const w = new Worker(SHIM + body, { eval: true });
  return {
    post: (request) => w.postMessage(request),
    listen: (onReply, onError) => {
      w.on("message", onReply);
      w.on("error", (e: Error) => onError(e.message));
    },
    terminate: () => void w.terminate(),
  };
};

/** The run worker from its TypeScript source (node strips the types). */
export const sourceRunWorker = nodeRunWorker(
  `import(${JSON.stringify(new URL("src/runWorker.ts", import.meta.url).href)});`,
);
