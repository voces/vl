// A curated cell's expected stdout lives beside it, `named/<cell>.out`, so two lanes adding cells
// never edit one file (scripts/lib/corpus.vl `cellExpect`). A `named/manifest.json` would be read
// beside them and bring the shared file back.

const NAMED = new URL("../scripts/silent-sweep/distilled/named/", import.meta.url);

Deno.test("named cells: no manifest.json; each cell has its .out and each .out its cell", () => {
  const names = new Set([...Deno.readDirSync(NAMED)].filter((e) => e.isFile).map((e) => e.name));
  if (names.has("manifest.json")) {
    throw new Error("named/manifest.json exists: each cell's expected stdout goes in named/<cell>.out");
  }
  const bad: string[] = [];
  for (const n of names) {
    if (n.endsWith(".vl") && !names.has(n.slice(0, -3) + ".out")) bad.push(`${n} has no .out`);
    if (n.endsWith(".out") && !names.has(n.slice(0, -4) + ".vl")) bad.push(`${n} has no .vl`);
  }
  if (bad.length) throw new Error(`want every named cell paired with its .out, got:\n  ${bad.slice(0, 8).join("\n  ")}`);
});
