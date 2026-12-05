// The arm-set shadow's census (union-unboxing design, U1): builds each program on a fresh
// instance of the seed with the shadow armed, and lists every delivery whose `recArmOf` arm
// differs from the arm the heap-prefix walk boxes it under today.
// Kind: census
//
//   deno run -A scripts/arm-set-census.ts [--compiler build/vl-compiler.wasm] <file.vl | dir>...
//
// A program the seed refuses, or one that imports a module, counts as not built. Exit 0.

type Exports = Record<string, (...args: number[]) => number>;

const args = [...Deno.args];
let seed = "build/vl-compiler.wasm";
const ci = args.indexOf("--compiler");
if (ci >= 0) {
  seed = args[ci + 1];
  args.splice(ci, 2);
}
const mod = new WebAssembly.Module(Deno.readFileSync(seed));

const files: string[] = [];
const walk = (p: string) => {
  const st = Deno.statSync(p);
  if (st.isFile) {
    if (p.endsWith(".vl")) files.push(p);
    return;
  }
  for (const e of Deno.readDirSync(p)) walk(`${p}/${e.name}`);
};
for (const a of args) walk(a);
files.sort();

const text = (n: number, at: (j: number) => number) => {
  const b = new Uint8Array(n);
  for (let j = 0; j < n; j++) b[j] = at(j);
  return new TextDecoder().decode(b);
};

let built = 0, skipped = 0, deliveries = 0, conflicts = 0;
const byCause = [0, 0, 0, 0];
const conflictFiles: string[] = [];
const rows: string[] = [];
for (const f of files) {
  const src = Deno.readTextFileSync(f);
  if (/^\s*import\b/m.test(src)) {
    skipped++;
    continue;
  }
  let exp: Exports;
  try {
    exp = new WebAssembly.Instance(mod, {}).exports as unknown as Exports;
    exp.armSetShadowSet(1);
    exp.modReset();
    exp.srcReset();
    for (const ch of src) exp.srcPush(ch.codePointAt(0)!);
    exp.compileSrc();
  } catch {
    skipped++;
    continue;
  }
  built++;
  deliveries += exp.armSetDeliveryCount();
  const cn = exp.armLeadConflictCount(0);
  for (let c = 1; c <= 3; c++) byCause[c] += exp.armLeadConflictCount(c);
  if (cn > 0) {
    conflicts += cn;
    conflictFiles.push(`${f}: ${cn}`);
  }
  for (let i = 0; i < exp.armSetDiffCount(); i++) {
    rows.push(
      `${f}: ${text(exp.armSetDiffLen(i), (j) => exp.armSetDiffAt(i, j))}`,
    );
  }
}
for (const r of rows) console.log(r);
for (const c of conflictFiles) console.log(`conflict shapes ${c}`);
console.log(
  `arm-set census: ${built} built, ${skipped} not built, ${deliveries} record deliveries, ${rows.length} differ from the heap-prefix arm, ${conflicts} conflict-set shapes in ${conflictFiles.length} programs (two arms ${byCause[1]}, lifted ${byCause[2]}, itself an arm ${byCause[3]})`,
);
