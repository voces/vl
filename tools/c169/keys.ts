// keys.ts SEED LIST [shard/of]: after an edit, what the whole file is said to hold must be what a check of the edited text says.
import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts"; import { readFileSync } from "node:fs"; import { resolve } from "node:path";
const [seed, list, shard = "0/1", show = "0"] = process.argv.slice(2); const [me, of] = shard.split("/").map(Number);
process.env.VL_CORE = "new"; const one = loadWasmChecker(seed, () => {})!, two = loadWasmChecker(seed, () => {})!;
const rd = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `/home/user/vl/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : k + ".vl", "utf8"); } catch { return undefined; } };
const counts: Record<string, number> = {}; const until = Date.now() + Number(process.env.MS ?? 50000);
for (const f of readFileSync(list, "utf8").split("\n").filter((f, i) => f && i % of === me)) {
  if (Date.now() > until) break;
  const path = resolve("/home/user/vl", f), text = readFileSync(path, "utf8"), L = text.split("\n");
  const all = async (c: any, s: string) => ({ bind: (await c.bindingsAt(s, path, rd)).map((x: any) => `${x.range.start.line}:${x.range.start.character}${x.isDecl ? "d" : ""}->${x.decl ? `${x.decl.key.split("/").at(-1)}@${x.decl.line}:${x.decl.character}` : "-"}`),
    color: (await c.tokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.bindKind}`), field: (await c.memberTokensAt(s, path, rd)).map((x: any) => `${x.line}:${x.char} ${x.isMethod}${x.isGetter}`), hint: (await c.inlayHintsAt(s, path, rd)).map((x: any) => `${x.line}:${x.col}:${x.kind} ${x.type}`) });
  try {
    if ((await one.check(text, path, rd)).some((d: any) => (d.severity ?? 0) === 0)) continue;
    await all(one, text);
    const ins = L.map((l, i) => i).filter((i) => /^  (const|let|return|print|if|\w+ =) ?.*[\w)}{]$/.test(L[i]));
    for (const [k, i] of [ins[0], ins[ins.length >> 1], ins.at(-1)].entries()) {
      if (i === undefined) continue;
      const M = [...L]; M.splice(i, 0, ["  print(1)", "  const zq = 1\n  print(zq + 2)", "  // a line"][k]); const s = M.join("\n");
      const a: any = await all(one, s); two.bumpReaderGeneration?.(); const errs = (await two.check(s, path, rd)).some((d: any) => (d.severity ?? 0) === 0); const b: any = await all(two, s);
      for (const q of Object.keys(a)) { const A = new Set(a[q]), B = new Set(b[q]); const gone = [...B].filter((x) => !A.has(x)), more = [...A].filter((x) => !B.has(x)); const kind = q + (gone.length + more.length ? errs ? " differs, text has errors" : " differs" : " same"); counts[kind] = (counts[kind] ?? 0) + 1; if (kind === q + " differs" && Number(show)) console.log(kind, `${f}:${i + 1}`, "gone", gone.slice(0, 4), "more", more.slice(0, 4)); }
    }
  } catch (e: any) { counts["DEAD " + String(e.message).slice(0, 50)] = (counts["DEAD " + String(e.message).slice(0, 50)] ?? 0) + 1; }
}
console.log(JSON.stringify(counts)); process.exit(0);
