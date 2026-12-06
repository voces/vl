// Writes one WasmGC module for one lowering of a K-member record union, as WAT on stdout.
//   node bench/tagged-variants/gen.ts <K> <variant> <dist> [<op> <n>]
// variant: q   today's box {i32 tag, anyref} around a per-member payload, tag if-chain + ref.cast
//          s1  members are final subtypes of one empty base, a br_on_cast chain (no tag, no box)
//          s2  members subtype a base holding an i32 tag, tag if-chain + ref.cast (no box)
//          s2t s2 with a br_table on the tag
//          s3  every member is ONE struct, the literal discriminant in field 0: a field compare,
//              no cast (today's layout twins, which share a heap type, without the box)
// dist:    hot0 every slot member 0 · hotL every slot member K-1 · mixed a hashed member per slot
// Exports run(n) (dispatch over a 1024-slot ring) and build(n) (construction into the ring);
// with <op> <n>, a start function prints op(n), which is how `vl run` (wasmtime) times it.
const [k0, v, dist, op, n] = process.argv.slice(2);
const K = Number(k0);
// The ring length; `size.mjs` raises it to retain a million values at once.
const RING = Number(process.env.TV_RING ?? "1024");
const MASK = RING - 1;
const out: string[] = [];
const w = (s: string) => out.push(s);
const ref = v === "q" ? "(ref null $box)" : "(ref null $base)";
const pick = dist === "hot0"
  ? "(i32.const 0)"
  : dist === "hotL"
  ? `(i32.const ${K - 1})`
  : `(i32.rem_u (i32.shr_u (i32.mul (local.get $i) (i32.const 2654435761)) (i32.const 7)) (i32.const ${K}))`;
const mk = (m: number, val: string) =>
  v === "q"
    ? `(struct.new $box (i32.const ${m}) (struct.new $m${m} (i32.const ${m}) ${val}))`
    : v === "s1"
    ? `(struct.new $m${m} ${val})`
    : v === "s3"
    ? `(struct.new $base (i32.const ${m}) ${val})`
    : `(struct.new $m${m} (i32.const ${m}) ${val})`;
w("(module");
w(' (import "imports" "__print_i32__" (func $print (param i32)))');
w(" (rec");
if (v === "q") {
  w("  (type $box (struct (field i32) (field anyref)))");
  for (let m = 0; m < K; m++) {
    w(`  (type $m${m} (struct (field (mut i32)) (field (mut i32))))`);
  }
} else if (v === "s3") {
  w("  (type $base (struct (field i32) (field (mut i32))))");
} else if (v === "s1") {
  w("  (type $base (sub (struct)))");
  for (let m = 0; m < K; m++) {
    w(`  (type $m${m} (sub final $base (struct (field (mut i32)))))`);
  }
} else {
  w("  (type $base (sub (struct (field i32))))");
  for (let m = 0; m < K; m++) {
    w(`  (type $m${m} (sub final $base (struct (field i32) (field (mut i32)))))`);
  }
}
w(" )");
w(` (type $arr (array (mut ${ref})))`);
w(" (global $ring (mut (ref null $arr)) (ref.null $arr))");
w(` (func $mk (param $m i32) (param $v i32) (result ${ref})`);
for (let m = 0; m < K; m++) {
  w(`  (if (i32.eq (local.get $m) (i32.const ${m})) (then (return ${
    mk(m, "(local.get $v)")
  })))`);
}
w("  (unreachable))");
w(" (func $fill (local $i i32)");
w(`  (global.set $ring (array.new $arr (ref.null none) (i32.const ${RING})))`);
w(`  (block $done (loop $l (br_if $done (i32.ge_u (local.get $i) (i32.const ${RING})))`);
w(`   (array.set $arr (global.get $ring) (local.get $i) (call $mk ${pick} (local.get $i)))`);
w("   (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $l))))");
w(` (func $f (param $u ${ref}) (result i32)`);
const last = K - 1;
const cast = (m: number, x: string) => `(ref.cast (ref $m${m}) ${x})`;
if (v === "q") {
  for (let m = 0; m < last; m++) {
    const get = `(struct.get $m${m} 1 ${
      cast(m, "(struct.get $box 1 (local.get $u))")
    })`;
    w(`  (if (i32.eq (struct.get $box 0 (local.get $u)) (i32.const ${m})) (then (return (i32.add ${get} (i32.const ${m})))))`);
  }
  w(`  (i32.add (struct.get $m${last} 1 ${
    cast(last, "(struct.get $box 1 (local.get $u))")
  }) (i32.const ${last})))`);
} else if (v === "s1") {
  for (let m = 0; m < last; m++) {
    const test = `(br_on_cast_fail $n${m} ${ref} (ref $m${m}) (local.get $u))`;
    w(`  (block $n${m} (result ${ref}) (return (i32.add (struct.get $m${m} 0 ${test}) (i32.const ${m}))))`);
    w("  (drop)");
  }
  w(`  (i32.add (struct.get $m${last} 0 ${
    cast(last, "(local.get $u)")
  }) (i32.const ${last})))`);
} else if (v === "s3") {
  for (let m = 0; m < last; m++) {
    const get = "(struct.get $base 1 (local.get $u))";
    w(`  (if (i32.eq (struct.get $base 0 (local.get $u)) (i32.const ${m})) (then (return (i32.add ${get} (i32.const ${m})))))`);
  }
  w(`  (i32.add (struct.get $base 1 (local.get $u)) (i32.const ${last})))`);
} else if (v === "s2") {
  for (let m = 0; m < last; m++) {
    const get = `(struct.get $m${m} 1 ${cast(m, "(local.get $u)")})`;
    w(`  (if (i32.eq (struct.get $base 0 (local.get $u)) (i32.const ${m})) (then (return (i32.add ${get} (i32.const ${m})))))`);
  }
  w(`  (i32.add (struct.get $m${last} 1 ${
    cast(last, "(local.get $u)")
  }) (i32.const ${last})))`);
} else {
  let blocks = "";
  for (let m = last; m >= 0; m--) blocks += `(block $b${m} `;
  const labels = [...Array(K).keys()].map((m) => `$b${m}`).join(" ");
  w(`  ${blocks}(br_table ${labels} $b${last} (struct.get $base 0 (local.get $u)))`);
  for (let m = 0; m < K; m++) {
    w(`  ) (return (i32.add (struct.get $m${m} 1 ${
      cast(m, "(local.get $u)")
    }) (i32.const ${m})))`);
  }
  w("  )");
}
const ring =
  `(array.get $arr (global.get $ring) (i32.and (local.get $i) (i32.const ${MASK})))`;
const step = "(local.set $i (i32.add (local.get $i) (i32.const 1))) (br $l)))";
w(' (func $run (export "run") (param $n i32) (result i32) (local $i i32) (local $s i32)');
w("  (call $fill)");
w("  (block $done (loop $l (br_if $done (i32.ge_u (local.get $i) (local.get $n)))");
w(`   (local.set $s (i32.add (local.get $s) (call $f ${ring})))`);
w(`   ${step}`);
w("  (local.get $s))");
w(' (func $build (export "build") (param $n i32) (result i32) (local $i i32)');
w("  (call $fill)");
w("  (block $done (loop $l (br_if $done (i32.ge_u (local.get $i) (local.get $n)))");
const slot = `(i32.and (local.get $i) (i32.const ${MASK}))`;
w(`   (array.set $arr (global.get $ring) ${slot} (call $mk ${pick} (local.get $i)))`);
w(`   ${step}`);
w("  (i32.const 0))");
if (op !== undefined) {
  w(` (start $main) (func $main (call $print (call $${op} (i32.const ${n}))))`);
}
w(")");
console.log(out.join("\n"));
