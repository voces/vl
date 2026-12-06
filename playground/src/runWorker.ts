// The run worker's entry, in web Worker spelling. `build.ts` bundles it on its own and the page
// starts it once per Run (`sandbox.ts`); node starts it behind a `self` shim
// (`playground/nodeRunWorker.ts`).
import { type RunRequest, serveRun } from "./sandbox.ts";

self.onmessage = (e: MessageEvent<RunRequest>) => {
  void serveRun(e.data, (reply) => self.postMessage(reply));
};
