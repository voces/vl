// A cancel goes down to the request: the end or the cancel of a function with an `await` closes each `fetch` that it, or a
// function it waits for, kept to itself, and no other (docs/spec/expressions.md, E18.5). TypeScript, not VL: the server has
// to say when a request is closed.
//
// @test-timing native

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { load } from "../../runtime/loader.js";
import { assertEq, build, SKIP } from "./support/vl.ts";

const source = (base: string) => `
import { IoError, fetch } from "std:http"
import { after } from "std:timer"

function status(path: string) {
  const r = await fetch("${base}" + path)
  return if r is IoError { -1 } else { r.status }
}
function cancelled() {
  const a = status("/slow/first")
  const b = status("/slow/second")
  print(await status("/fast/a"))
  print(await a + await b)
}
function early() {
  const own = status("/slow/own")
  own.onEnd(() => { print("own ends") })
  status("/slow/detached").detach()
  return await status("/fast/b")
}
function main() {
  const t = cancelled()
  t.onEnd(() => { print("cancelled ends") })
  print(await early())
  after(50, () => { t.cancel() })
}
main().detach()
`;

test("a cancel closes the requests of a function that waits", { skip: SKIP }, async () => {
  const closed: string[] = [];
  const answered: string[] = [];
  let all = () => {};
  const done = new Promise<void>((resolve) => all = resolve);
  const server = createServer((req, res) => {
    const path = req.url ?? "";
    res.on("close", () => {
      (res.writableFinished ? answered : closed).push(path);
      if (closed.length + answered.length == 6) all();
    });
    setTimeout(() => res.end("x"), path.startsWith("/fast") ? 10 : 1500);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const lines: string[] = [];
    await load(build(source(`http://127.0.0.1:${port}`)), { print: (s: string) => lines.push(s) });
    await done;
    assertEq(closed.sort(), ["/slow/first", "/slow/own", "/slow/second"], "closed");
    assertEq(answered.sort(), ["/fast/a", "/fast/b", "/slow/detached"], "answered");
    assertEq(lines.slice().sort(), ["200", "200", "cancelled ends", "own ends"], "printed");
  } finally {
    server.close();
  }
});
