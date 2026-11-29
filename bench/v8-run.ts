// The `V8←VL` runner: runs a module `vl build` wrote under V8 (deno) instead of wasmtime, through
// the shared host imports (`compiler/vlHostImports.ts`), and prints what it printed. Beside the
// `vl run` column it separates the compiler from the engine: the same module, another engine.
//
//   deno run --quiet --allow-read bench/v8-run.ts <module.wasm>

import { vlHostImports } from "../compiler/vlHostImports.ts";

const path = Deno.args[0];
if (!path) {
  console.error("usage: deno run --allow-read bench/v8-run.ts <module.wasm>");
  Deno.exit(2);
}
const module = await WebAssembly.compile(await Deno.readFile(path));
const declared = WebAssembly.Module.imports(module)
  .filter((i) => i.module === "imports")
  .map((i) => i.name);
const logs: string[] = [];
const { extern, imports } = vlHostImports(logs, declared);
await WebAssembly.instantiate(module, { extern, imports });
if (logs.length > 0) console.log(logs.join("\n"));
