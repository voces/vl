// Workers for the shared-memory suites, on `node:worker_threads`. A suite's worker source is
// written against the web Worker surface (`self.onmessage = (e) => … e.data …`,
// `self.postMessage`); `spawn` runs it behind a two-line shim over `parentPort`, so the source
// reads as a browser's would. A `WebAssembly.Module` and a shared `WebAssembly.Memory` cross
// `postMessage` as they do between web Workers.
import { Worker } from "node:worker_threads";

const SHIM = `const { parentPort } = require("node:worker_threads");
const self = {
  postMessage: (m) => parentPort.postMessage(m),
  set onmessage(f) { parentPort.on("message", (data) => f({ data })); },
};
`;

/** A Worker running `src` (web Worker spelling) behind the shim. */
export const spawn = (src: string): Worker => new Worker(SHIM + src, { eval: true });

/** Post `m` to `w` and answer its next reply; a worker error rejects. */
export const call = <T = Record<string, unknown>>(w: Worker, m: Record<string, unknown>): Promise<T> =>
  new Promise((res, rej) => {
    const onMessage = (data: T) => {
      w.off("error", onError);
      res(data);
    };
    const onError = (e: Error) => {
      w.off("message", onMessage);
      rej(e);
    };
    w.once("message", onMessage);
    w.once("error", onError);
    w.postMessage(m);
  });

/** `n` Workers running `src`, terminated after `body` settles. */
export const withWorkers = async <T>(
  n: number,
  src: string,
  body: (ws: Worker[]) => Promise<T>,
): Promise<T> => {
  const ws = Array.from({ length: n }, () => spawn(src));
  try {
    return await body(ws);
  } finally {
    await Promise.all(ws.map((w) => w.terminate()));
  }
};
