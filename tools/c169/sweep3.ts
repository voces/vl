// node sweep3.ts SEED LIST OUT [shard/of]: what both checkers say of every name in a file (bindings, colors, fields,
// references, inlay hints), and writes the differences.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadWasmChecker } from "/home/user/vl/lsp/src/wasmCheckerNode.ts";
const REPO = process.env.REPO ?? "/home/user/vl";
const [seed, list, out, shard = "0/1"] = process.argv.slice(2); const [me, of] = shard.split("/").map(Number);
const load = (core: string, s: string) => { if (core) process.env.VL_CORE = core; else delete process.env.VL_CORE; return loadWasmChecker(s, () => {})!; };
const two = [load("", `${REPO}/build/vl-compiler.wasm`), load("new", seed)];
const read = (k: string) => { try { return readFileSync(k.startsWith("std:") ? `${REPO}/std/${k.slice(4)}.vl` : k.endsWith(".vl") ? k : `${k}.vl`, "utf8"); } catch { return undefined; } };
const counts: Record<string, number> = {}, rows: string[] = [], ms: number[][] = [[], []];
const p = (r: any) => `${r.start.line + 1}:${r.start.character + 1}`;
for (const f of readFileSync(list, "utf8").split("\n").filter((f, i) => f && i % of === me)) {
  const path = resolve(REPO, f), text = readFileSync(path, "utf8"), lines = text.split("\n");
  const word = (at: string) => { const [l, c] = at.split(":").map(Number); return lines[l - 1]?.slice(c - 1).match(/^\w+/)?.[0] ?? "?"; };
  const got = [] as any[];
  for (const [k, c] of two.entries()) {
    const t = performance.now();
    try {
      const b = await c.bindingsAt(text, path, read), t1 = await c.tokensAt(text, path, read), m = await c.memberTokensAt!(text, path, read);
      const s = await c.shorthandsAt(text, path, read), h = await c.inlayHintsAt(text, path, read);
      const spot = (d: any) => d ? `${d.key === path ? "" : d.key.replace(REPO, "")}@${d.line + 1}:${d.character + 1}` : "-";
      const tok = (x: any) => `${x.line + 1}:${x.char + 1}`;
      const o = new Map<string, string>();
      const at = b.map((x: any) => p(x.range)); const step = Math.max(1, Math.floor(at.length / 12));
      for (let i = 0; i < at.length; i += step) { const [l, ch] = at[i].split(":").map(Number); o.set(at[i], (await c.occurrencesAt(text, path, read, l - 1, ch - 1)).map((x: any) => p(x.range) + (x.isDecl ? "d" : "")).sort().join(" ")); }
      got.push({ binding: new Map(b.map((x: any) => [p(x.range), spot(x.decl)])), color: new Map(t1.map((x: any) => [tok(x), `${x.bindKind}${x.isDecl ? "d" : ""}`])),
        member: new Map(m.map((x: any) => [tok(x), x.isGetter ? "getter" : x.isMethod ? "method" : "field"])), shorthand: new Map(s.map((x: any) => [p(x), "1"])),
        hint: new Map(h.filter((x: any) => { if (x.kind === 2) counts["argument hint"] = (counts["argument hint"] ?? 0) + 1; return x.kind < 2; }).map((x: any) => [`${x.line}:${x.col}:${x.kind}`, x.type])), refs: o });
    } catch (e: any) { got.push({ dead: String(e.stack).slice(0, 300) }); }
    ms[k].push(performance.now() - t);
  }
  const note = (kind: string, at: string, a: any, b: any) => { counts[kind] = (counts[kind] ?? 0) + 1; if (!kind.endsWith(" same")) rows.push([kind, `${f}:${at}`, word(at), a, b].join("\t")); };
  if (got[0].dead || got[1].dead) { note("DEAD", "1:1", got[0].dead, got[1].dead); continue; }
  for (const q of Object.keys(got[0])) for (const at of new Set<string>([...got[0][q].keys(), ...got[1][q].keys()])) {
    const a = got[0][q].get(at), b = got[1][q].get(at);
    if (q === "refs" && (a === undefined || b === undefined)) continue;
    if (q === "hint" && b === undefined && (() => { const [l, c, k] = at.split(":").map(Number); const rest = lines[l - 1]?.slice(c) ?? ""; return k ? /^(<[^(]*>)?\([^{]*\)\s*:/.test(rest) : /^\s*:/.test(rest); })()) { counts["hint of a written type"] = (counts["hint of a written type"] ?? 0) + 1; continue; }
    const l = Number(at.split(":")[0]); if (l > lines.length) { counts["past the end"] = (counts["past the end"] ?? 0) + 1; continue; }
    note(`${q} ` + (a === b ? "same" : b === undefined ? "missing" : a === undefined ? "added" : "differs"), at, a, b);
  }
}
writeFileSync(out, rows.join("\n") + "\n");
for (const k of [0, 1]) ms[k].sort((a, b) => a - b);
console.log(JSON.stringify(counts)); console.log("ms", ms.map((x) => [x[x.length >> 1], x.at(-1)]).join(" | ")); process.exit(0);
