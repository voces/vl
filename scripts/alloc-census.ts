// Allocation census (D17919): for each `.vl` program, builds it, instruments the module with
// `scripts/alloc-census.vl`, runs both on V8, checks the outputs agree, and prints the
// instrumented run's allocations by kind (count and field bytes; object headers excluded).
//   deno run -A scripts/alloc-census.ts [--json] <program.vl>...      (from the checkout root)
import { runWasm } from "../tests/support/runWasm.ts";

const KINDS = [
  "union_box",
  "value_box",
  "string",
  "string_bytes",
  "list",
  "list_backing",
  "map",
  "closure",
  "record",
  "other",
];
const json = Deno.args.includes("--json");
const files = Deno.args.filter((a) => a !== "--json");
const vl = "./scripts/vl-host/target/release/vl";
const sh = async (args: string[]) => {
  const o = await new Deno.Command(vl, {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!o.success) {
    throw new Error(
      `vl ${args.join(" ")}: ${new TextDecoder().decode(o.stderr)}`,
    );
  }
};
const tmp = await Deno.makeTempDir({ prefix: "vl-alloc-" });
try {
  for (const f of files) {
    const plain = `${tmp}/p.wasm`;
    const inst = `${tmp}/i.wasm`;
    await sh(["build", f, "-o", plain]);
    await sh(["run", "scripts/alloc-census.vl", "--", plain, inst]);
    const a = await runWasm(await Deno.readFile(plain));
    const b = await runWasm(await Deno.readFile(inst));
    const same = a.logs.join("\n") === b.logs.join("\n");
    const ex = b.exports as Record<string, WebAssembly.Global>;
    const row: Record<string, unknown> = { program: f, sameOutput: same };
    let tc = 0n;
    let tb = 0n;
    for (const k of KINDS) {
      const c = ex[`__ac_c_${k}`].value as bigint;
      const by = ex[`__ac_b_${k}`].value as bigint;
      row[`${k}_count`] = Number(c);
      row[`${k}_bytes`] = Number(by);
      tc += c;
      tb += by;
    }
    row.total_count = Number(tc);
    row.total_bytes = Number(tb);
    if (json) {
      console.log(JSON.stringify(row));
    } else {
      const parts = KINDS.map((k) =>
        `${k} ${row[`${k}_count`]}/${row[`${k}_bytes`]}B`
      );
      console.log(
        `${f}: ${same ? "same output" : "OUTPUT DIFFERS"} · ${
          parts.join(" · ")
        }`,
      );
    }
  }
} finally {
  await Deno.remove(tmp, { recursive: true });
}
