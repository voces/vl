// json-render — see main.vl
const REPS = 200;

function docs() {
  const whole = [], frac = [], strs = [], objs = [];
  let v = 1;
  for (let i = 0; i < 2000; i++) {
    v = (v * 31 + 17) % 999983;
    whole.push(v - 500000);
    frac.push(v * 0.25 + 0.1);
    const w = v % 4;
    strs.push(w === 0 ? "item" : w === 1 ? "tab\there" : w === 2 ? "quote\"d é" : "plain text");
    if (i < 500) objs.push({ a: v % 2 === 0, b: null, c: v % 3 === 0, d: null });
  }
  return [whole, frac, strs, objs];
}

function main() {
  const ds = docs();
  const enc = new TextEncoder();
  let total = 0, acc = 0;
  for (let r = 0; r < REPS; r++) {
    for (const d of ds) {
      const b = enc.encode(JSON.stringify(d));
      total += b.length;
      acc += b[r % b.length];
    }
  }
  console.log(total);
  console.log(acc);
}

main();
