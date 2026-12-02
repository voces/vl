// The tooling compiler's entry (compiler/entry_tooling.vl) re-exports every name of
// compiler/entry.vl, the host's ABI, from ./entry, except a name a tooling module overrides
// (`setFnrepShadow`, D18226). It adds only the tooling modules' own names. An export added to
// entry.vl and not here would build a tooling compiler the host cannot load, and only the
// surface-filtered gate rows build it. No assertion library, per CLAUDE.md.

// Each name the tooling entry takes from a tooling module instead of ./entry.
const OVERRIDES = new Map([
  ["setFnrepShadow", "./fnrep_shadow"],
  ["setInstShadow", "./inst_shadow"],
]);
// The modules whose own names the tooling entry adds to entry.vl's ABI.
const TOOLING = new Set(["./parse_image", "./inst_ty_census"]);

function exportsOf(path: string): Map<string, string> {
  const src = Deno.readTextFileSync(path);
  const out = new Map<string, string>();
  for (const m of src.matchAll(/export\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    for (const raw of m[1].split(",")) {
      const name = raw.replace(/\/\/.*$/gm, "").trim();
      if (name === "") continue;
      if (out.has(name)) {
        throw new Error(
          `${path}: ${name} exported twice, from ${out.get(name)} and ${m[2]}`,
        );
      }
      out.set(name, m[2]);
    }
  }
  return out;
}

Deno.test("entry_tooling.vl re-exports entry.vl's ABI, overriding only the tooling modules' names", () => {
  const entry = exportsOf("compiler/entry.vl");
  const tooling = exportsOf("compiler/entry_tooling.vl");
  if (entry.size < 100) {
    throw new Error(
      `entry.vl: want its export blocks read, got ${entry.size} names`,
    );
  }
  const missing = [...entry.keys()].filter((n) => !tooling.has(n));
  if (missing.length > 0) {
    throw new Error(
      `entry_tooling.vl: want every entry.vl name; missing ${missing.join(", ")}`,
    );
  }
  for (const [n, from] of tooling) {
    if (!entry.has(n)) {
      if (!TOOLING.has(from)) {
        throw new Error(
          `entry_tooling.vl: ${n} is not entry.vl's; want it from a tooling module (${
            [...TOOLING].join(", ")
          }), got ${from}`,
        );
      }
      continue;
    }
    const want = OVERRIDES.get(n) ?? "./entry";
    if (from !== want) {
      throw new Error(`entry_tooling.vl: ${n} want from ${want}, got ${from}`);
    }
  }
  for (const m of TOOLING) {
    if (![...tooling.values()].includes(m)) {
      throw new Error(`entry_tooling.vl: want names from ${m}, got none`);
    }
  }
});
