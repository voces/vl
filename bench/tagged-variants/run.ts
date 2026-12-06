// Times the four lowerings of `gen.ts` on V8 (node) and wasmtime (`vl run`), one row per cell.
//   node bench/tagged-variants/run.ts [--quick]     (from the checkout root, quiet box)
// V8: median ns/iteration of 5 calls of the export after a warm-up. wasmtime: the minimum of 3
// `vl run` walls of a module whose start runs N iterations, less the same module at N = 0, over N.
// Prints one JSON line per cell, then a markdown table; every cell's result must agree per K/dist.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const quick = process.argv.includes("--quick");
const tmp = mkdtempSync(`${tmpdir()}/vl-tv-`);
const here = fileURLToPath(new URL(".", import.meta.url));
const sh = (cmd: string, args: string[], stdin?: string) =>
  new Promise<string>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: [stdin ? "pipe" : "ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    p.stdout!.on("data", (b: Buffer) => out.push(b));
    p.stderr!.on("data", (b: Buffer) => err.push(b));
    p.on("error", reject);
    p.on("close", (code) => {
      if (code !== 0) reject(new Error(`${cmd} ${args.join(" ")}: ${Buffer.concat(err)}`));
      else resolve(Buffer.concat(out).toString());
    });
    if (stdin) p.stdin!.end(stdin);
  });
const wasm = async (k: number, v: string, d: string, extra: string[]) => {
  const wat = await sh("node", [
    here + "gen.ts",
    String(k),
    v,
    d,
    ...extra,
  ]);
  const f = `${tmp}/${k}-${v}-${d}-${extra.join("-")}.wasm`;
  await sh("./node_modules/.bin/wasm-as", ["-all", "-", "-o", f], wat);
  return f;
};
const v8 = async (f: string, op: string, n: number) =>
  JSON.parse(await sh("node", [here + "v8.mjs", f, op, String(n), "5"]));
const wallMs = async (f: string) => {
  let best = Infinity;
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now();
    await sh("./scripts/vl-host/target/release/vl", ["run", f]);
    best = Math.min(best, performance.now() - t0);
  }
  return best;
};
const N8 = quick ? 1_000_000 : 4_000_000;
const NW = quick ? 10_000_000 : 50_000_000;
const rows: Record<string, unknown>[] = [];
try {
  for (const k of [4, 8]) {
    for (const d of ["hot0", "hotL", "mixed"]) {
      for (const v of ["q", "s1", "s2", "s2t", "s3"]) {
        for (const op of ["run", "build"]) {
          const f = await wasm(k, v, d, []);
          const r8 = await v8(f, op, N8);
          const w0 = await wallMs(await wasm(k, v, d, [op, "0"]));
          const w1 = await wallMs(await wasm(k, v, d, [op, String(NW)]));
          const row = {
            k,
            dist: d,
            variant: v,
            op,
            v8ns: r8.nsPerIter,
            wtns: +((w1 - w0) * 1e6 / NW).toFixed(3),
            result: r8.result,
            bytes: statSync(f).size,
          };
          rows.push(row);
          console.log(JSON.stringify(row));
        }
      }
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(
  "\n| K | dist | op | q V8 | s1 V8 | s2 V8 | s2t V8 | s3 V8 | q wt | s1 wt | s2 wt | s2t wt | s3 wt |",
);
console.log(
  "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
);
const key = (r: Record<string, unknown>) => `${r.k}|${r.dist}|${r.op}`;
for (const g of [...new Set(rows.map(key))]) {
  const rs = rows.filter((r) => key(r) === g);
  const at = (v: string, f: string) =>
    String(rs.find((r) => r.variant === v)?.[f] ?? "");
  const [k, d, op] = g.split("|");
  const v8s = ["q", "s1", "s2", "s2t", "s3"].map((v) => at(v, "v8ns"));
  const wts = ["q", "s1", "s2", "s2t", "s3"].map((v) => at(v, "wtns"));
  console.log(
    `| ${k} | ${d} | ${op} | ${v8s.join(" | ")} | ${wts.join(" | ")} |`,
  );
}
