// node ren3.ts SEED LIST OUT [shard/of]: renames names of each file with both checkers and compares the edits.
import { readFileSync, writeFileSync, existsSync } from "node:fs"; import { resolve } from "node:path"; import { pathToFileURL } from "node:url";
import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { renameAt } from "/home/user/vl/lsp/src/features.ts";
import { workspaceTexts } from "/home/user/vl/lsp/src/moduleGraph.ts";
const REPO = "/home/user/vl", CAP = Number(process.env.CAP ?? 6);
const [seed, list, out, shard = "0/1"] = process.argv.slice(2); const [me, of] = shard.split("/").map(Number);
const load = (core: string, s: string) => { if (core) process.env.VL_CORE = core; else delete process.env.VL_CORE; return loadWasmChecker(s, () => {})!; };
const two = [load("", `${REPO}/build/vl-compiler.wasm`), load("new", seed)];
const read = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `${REPO}/std/${k.slice(4)}.vl` : k, "utf8"); } catch { return undefined; } };
const counts: Record<string, number> = {}, rows: string[] = [];
for (const f of readFileSync(list, "utf8").split("\n").filter((f, i) => f && i % of === me)) {
  const path = resolve(REPO, f); if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8"), lines = text.split("\n");
  let b; try { b = await two[0].bindingsAt(text, path, read); } catch { continue; }
  const step = Math.max(1, Math.floor(b.length / CAP));
  for (let i = 0; i < b.length; i += step) {
    const pos = b[i].range.start, got: string[] = [];
    for (const checker of two) {
      try {
        const r: any = await renameAt(text, pos, "zq9", { checker, entryKey: path, reader: read, log: () => {} } as any, { uri: pathToFileURL(path).href, docs: () => workspaceTexts([], [path], read as any) } as any, () => false);
        got.push(r === null ? "null" : "error" in r ? "refused: " + r.error : Object.entries(r.changes).flatMap(([u, e]: any) => e.map((x: any) => `${u.split("/").at(-1)}@${x.range.start.line + 1}:${x.range.start.character + 1}=${x.newText}`)).sort().join(" "));
      } catch (e: any) { got.push("DEAD " + String(e.message)); }
    }
    const kind = got[0] === got[1] ? "same" : got.every((g) => g.startsWith("refused")) ? "refused in other words" : got[1].startsWith("refused") ? "now refused" : got[0].startsWith("refused") ? "now done" : "differs";
    counts[kind] = (counts[kind] ?? 0) + 1;
    if (kind !== "same") rows.push([kind, `${f}:${pos.line + 1}:${pos.character + 1}`, lines[pos.line].slice(pos.character).match(/^\w*/)![0], ...got.map((g) => g.slice(0, 300))].join("\t"));
  }
}
writeFileSync(out, rows.join("\n") + "\n"); console.log(JSON.stringify(counts)); process.exit(0);
