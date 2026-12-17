// `std:io` UNDER A HAND-INSTANTIATED MODULE — `ioImports` is the one helper that gives a host
// which builds `WebAssembly.Instance` itself the `__io_write__` row `loadVl` wires on its own:
// the bytes a program writes to stdout and stderr reach the host's `write`, and `finish` sends
// what the module still holds when its start function returns.
//
// Run: node --test tests/node/
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deferStart, ioImports, printImports } from "../../runtime/loader.js";
import { assertEq, buildFile, SKIP, withDir } from "./support/vl.ts";

const SRC = `import { stdout, stderr } from "std:io"
stdout.writeLine("one")
stderr.writeLine("two")
stdout.writeLine("three")
`;

test("io imports: stdout and stderr bytes reach the host, in order, once finish runs", { skip: SKIP }, () =>
  withDir("vl-node-io-", (dir) => {
    writeFileSync(join(dir, "p.vl"), SRC);
    const wasm = buildFile(join(dir, "p.vl"), join(dir, "p.wasm"));
    const got: string[] = [];
    const io = ioImports((fd, b) => void got.push(`${fd}:${new TextDecoder().decode(b)}`));
    // The program switches streams, which sends bytes before it ends: start it after `bind`.
    const { bytes, startExport } = deferStart(new Uint8Array(readFileSync(wasm)));
    const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes as BufferSource), {
      imports: { ...printImports(() => {}), ...io.imports },
    });
    io.bind(inst);
    (inst.exports[startExport as string] as () => void)();
    io.finish(inst);
    assertEq(got.join("|"), "1:one\n|2:two\n|1:three\n", "writes");
  }));
