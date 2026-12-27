// node assign.ts SEED : one checker is asked about a text, then the text with an assignment added or taken away, then
// other files of the same shape; each answer against a new checker's.
import { loadWasmChecker } from "/tmp/w/p9/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs";
const [seed] = process.argv.slice(2); process.env.VL_CORE = "new";
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/tmp/w/p9/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
const P: Record<string, [string, string]> = {
  lambda: ["function f(c: boolean): i32 {\n  let g = (n: i32) => n + 1\n  @\n  return g(1)\n}\nprint(f(true))\n", "g = (n: i32) => n * 2"],
  captured: ["function f(x: i32 | null): i32 {\n  let y = x\n  if y == null { return 0 }\n  const h = () => y + 1\n  @\n  return h()\n}\nprint(f(1))\n", "y = null"],
  module: ["let top: i32 | null = 1\nif top != null {\n  const h = () => top + 1\n  print(h())\n}\n@\n", "top = null"],
  turn: ["const fs: (() => i32)[] = []\nfor i in 0 until 3 {\n  let k = i\n  fs.push(() => k)\n  @\n}\nfor f in fs { print(f()) }\n", "k = k + 1"],
  late: ["function f(xs: i32[]): i32 {\n  let n = xs.length\n  const g = () => n\n  @\n  return g() + n\n}\nprint(f([1]))\n", "n = 0"],
  inner: ["function f(x: i32 | null): i32 {\n  let y = x\n  if y == null { return 0 }\n  const set = () => {\n    @\n  }\n  set()\n  return y + 1\n}\nprint(f(1))\n", "y = null"],
  generic: ["function id<T>(x: T): T {\n  let g = (v: T) => v\n  @\n  return g(x)\n}\nprint(id(1))\n", "g = (v: T) => x"],
};
const all = async (c: any, s: string, path: string) => JSON.stringify({ d: (await c.check(s, path, rd)).map((d: any) => `${d.severity ?? 0} ${d.range?.start?.line}:${d.range?.start?.character} ${d.message}`), h: (await c.inlayHintsAt(s, path, rd)).map((x: any) => `${x.line}:${x.col} ${x.type}`) });
const one = loadWasmChecker(seed, () => {})!; let asked = 0, differ = 0;
const ask = async (label: string, s: string, path: string) => { const fresh = loadWasmChecker(seed, () => {})!; const a = await all(one, s, path), b = await all(fresh, s, path); asked++; if (a !== b) { differ++; console.log("DIFFERS", label, "\n  kept: ", a.slice(0, 300), "\n  fresh:", b.slice(0, 300)); } else if (process.argv[3]) console.log("same", label, a.slice(0, 160)); };
for (const [name, [t, line]] of Object.entries(P)) {
  const A = t.replace("@", "// nothing"), B = t.replace("@", line);
  for (const [k, s] of [["A", A], ["B", B], ["A again", A], ["B again", B]] as const) await ask(`${name} ${k}`, s, `/tmp/w/p07f/${name}.vl`);
  // the same shapes under other paths, B first
  await ask(`${name} other path B`, B, `/tmp/w/p07f/${name}2.vl`); await ask(`${name} other path A`, A, `/tmp/w/p07f/${name}2.vl`);
  await ask(`${name} third path A`, A, `/tmp/w/p07f/${name}3.vl`); await ask(`${name} third path B`, B, `/tmp/w/p07f/${name}3.vl`);
}
console.log(`${asked} asked, ${differ} differ`);
