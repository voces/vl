// The shadow compiler's entry (compiler/entry_shadow.vl, D18226) re-exports every name of
// compiler/entry.vl, the host's ABI, and takes each shadow's setter (`OVERRIDES`) from its module.
// An export added to entry.vl and not here would build a shadow compiler the host cannot load, and
// only the FNREP-surface gate row builds it. No assertion library, per CLAUDE.md.

function exportsOf(path: string): Map<string, string> {
  const src = Deno.readTextFileSync(path);
  const out = new Map<string, string>();
  for (const m of src.matchAll(/export\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    for (const raw of m[1].split(",")) {
      const name = raw.replace(/\/\/.*$/gm, "").trim();
      if (name !== "") out.set(name, m[2]);
    }
  }
  return out;
}

// The names the shadow entry takes from a shadow module rather than from entry.vl.
const OVERRIDES = new Map([
  ["setFnrepShadow", "./fnrep_shadow"],
  ["setInstShadow", "./inst_shadow"],
]);

Deno.test("entry_shadow.vl re-exports entry.vl's ABI, with each shadow's setter from its module", () => {
  const entry = exportsOf("compiler/entry.vl");
  const shadow = exportsOf("compiler/entry_shadow.vl");
  if (entry.size < 100) {
    throw new Error(
      `entry.vl: want its export blocks read, got ${entry.size} names`,
    );
  }
  const missing = [...entry.keys()].filter((n) => !shadow.has(n));
  const extra = [...shadow.keys()].filter((n) => !entry.has(n));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `entry_shadow.vl: want entry.vl's names; missing ${
        missing.join(", ") || "none"
      }, extra ${extra.join(", ") || "none"}`,
    );
  }
  for (const [n, from] of shadow) {
    const want = OVERRIDES.get(n) ?? "./entry";
    if (from !== want) {
      throw new Error(`entry_shadow.vl: ${n} want from ${want}, got ${from}`);
    }
  }
});
