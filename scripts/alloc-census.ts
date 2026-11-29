// Allocation census (D17919): for each `.vl` program, builds it, instruments the module with
// `scripts/alloc-census.vl`, runs both on V8, checks the outputs agree, and prints the
// instrumented run's allocations by kind (count and field bytes; object headers excluded).
// `--self` instead instruments a seed and compiles `entry` with it, checking the emitted bytes agree.
//   deno run -A scripts/alloc-census.ts [--json] <program.vl>...      (from the checkout root)
//   deno run -A scripts/alloc-census.ts [--json] --self <seed.wasm> <entry.vl> [--by-fn]
// `--by-fn` also prints, per function the seed's names section names, its list headers and
// backings and their difference, the functions with the most headers first.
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
const byFn = Deno.args.includes("--by-fn");
const selfAt = Deno.args.indexOf("--self");
const files = selfAt >= 0
  ? []
  : Deno.args.filter((a) => a !== "--json" && a !== "--by-fn");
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

type Exp = Record<string, (...a: number[]) => number>;
// Compiles `entry` with one seed instance, staging every module it imports, as the corpus oracle
// does; the emitted module's bytes.
const compileWith = (exp: Exp, entry: string): Uint8Array => {
  const push = (f: (c: number) => number, t: string) => {
    for (const ch of t) f(ch.codePointAt(0)!);
  };
  const read = (key: string) => {
    const std = key.startsWith("std:") ? `std/${key.slice(4)}.vl` : key;
    try {
      return Deno.readTextFileSync(std);
    } catch {
      return undefined;
    }
  };
  exp.modReset();
  const commit = (key: string, src: string | undefined) => {
    push(exp.modKeyPush, key);
    if (src !== undefined) push(exp.modSrcPush, src);
    exp.modCommit(src !== undefined ? 1 : 0);
  };
  const src = Deno.readTextFileSync(entry);
  commit(entry, src);
  for (;;) {
    const n = exp.modPendingCount();
    if (n === 0) break;
    const keys: string[] = [];
    for (let i = 0; i < n; i++) {
      let k = "";
      const len = exp.modPendingLen(i);
      for (let j = 0; j < len; j++) {
        k += String.fromCodePoint(exp.modPendingAt(i, j));
      }
      keys.push(k);
    }
    for (const k of keys) commit(k, read(k));
  }
  exp.srcReset();
  push(exp.srcPush, src);
  const rc = exp.compileSrc();
  if (rc !== 0) throw new Error(`compileSrc rc ${rc}`);
  const len = exp.rbyteLen();
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = exp.rbyteAt(i);
  return out;
};
const report = (name: string, same: boolean, ex: Record<string, unknown>) => {
  const row: Record<string, unknown> = { program: name, sameOutput: same };
  let tc = 0n;
  let tb = 0n;
  for (const k of KINDS) {
    const c = (ex[`__ac_c_${k}`] as WebAssembly.Global).value as bigint;
    const by = (ex[`__ac_b_${k}`] as WebAssembly.Global).value as bigint;
    row[`${k}_count`] = Number(c);
    row[`${k}_bytes`] = Number(by);
    tc += c;
    tb += by;
  }
  row.total_count = Number(tc);
  row.total_bytes = Number(tb);
  console.log(JSON.stringify(row));
};
// The function names of a module's `name` custom section, by function index.
const fnNames = (b: Uint8Array): Map<number, string> => {
  const names = new Map<number, string>();
  let p = 8;
  const u32 = () => {
    let r = 0;
    let shift = 0;
    for (;;) {
      const x = b[p++];
      r |= (x & 0x7f) << shift;
      if ((x & 0x80) === 0) return r >>> 0;
      shift += 7;
    }
  };
  const str = () => {
    const n = u32();
    const t = new TextDecoder().decode(b.subarray(p, p + n));
    p += n;
    return t;
  };
  while (p < b.length) {
    const id = b[p++];
    const size = u32();
    const end = p + size;
    if (id === 0 && str() === "name") {
      while (p < end) {
        const sub = b[p++];
        const len = u32();
        const subEnd = p + len;
        if (sub === 1) {
          const n = u32();
          for (let i = 0; i < n; i++) {
            const idx = u32();
            names.set(idx, str());
          }
        }
        p = subEnd;
      }
    }
    p = end;
  }
  return names;
};
const reportByFn = (
  seed: Uint8Array,
  ex: Record<string, WebAssembly.Global>,
) => {
  const names = fnNames(seed);
  const rows: { f: number; h: number; k: number }[] = [];
  for (const key of Object.keys(ex)) {
    if (!key.startsWith("__ac_fh_")) continue;
    const f = Number(key.slice(8));
    const h = Number(ex[key].value as bigint);
    const k = Number(ex[`__ac_fk_${f}`].value as bigint);
    if (h > 0 || k > 0) rows.push({ f, h, k });
  }
  rows.sort((a, b) => b.h - a.h);
  const th = rows.reduce((a, r) => a + r.h, 0);
  const tk = rows.reduce((a, r) => a + r.k, 0);
  console.log(`by function: headers ${th}, backings ${tk}, surplus ${th - tk}`);
  for (const r of (Deno.env.get("AC_ALL") ? rows : rows.slice(0, 60))) {
    const nm = names.get(r.f) ?? `#${r.f}`;
    console.log(`${r.h}\t${r.k}\t${r.h - r.k}\t${nm}`);
  }
};
try {
  if (selfAt >= 0) {
    const seed = Deno.args[selfAt + 1];
    const entry = Deno.args[selfAt + 2];
    const inst = `${tmp}/seed.wasm`;
    await sh([
      "run",
      "scripts/alloc-census.vl",
      "--",
      seed,
      inst,
      ...(byFn ? ["--by-fn"] : []),
    ]);
    const plain = new WebAssembly.Instance(
      new WebAssembly.Module(await Deno.readFile(seed)),
      {},
    );
    const ins = new WebAssembly.Instance(
      new WebAssembly.Module(await Deno.readFile(inst)),
      {},
    );
    const a = compileWith(plain.exports as unknown as Exp, entry);
    const b = compileWith(ins.exports as unknown as Exp, entry);
    const same = a.length === b.length && a.every((x, i) => x === b[i]);
    report(
      `self:${entry}`,
      same,
      ins.exports as unknown as Record<string, unknown>,
    );
    if (byFn) {
      reportByFn(
        await Deno.readFile(seed),
        ins.exports as unknown as Record<string, WebAssembly.Global>,
      );
    }
  }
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
