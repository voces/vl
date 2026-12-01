// str-build — see main.vl
const REPS = 200;
function main() {
  const words = [];
  let v = 7;
  for (let i = 0; i < 1000; i++) {
    v = (v * 31 + 17) % 999983;
    words.push(v % 3 === 0 ? "alpha" : v % 3 === 1 ? "beta-é" : "gamma");
  }
  const enc = new TextEncoder();
  let total = 0, acc = 0;
  for (let r = 0; r < REPS; r++) {
    const line = words.join(", ");
    const up = line.replace(/[a-z]/g, (c) => c.toUpperCase());
    const swapped = line.replaceAll("beta", "delta");
    const rep = "ab".repeat(500);
    const pad = "x".padStart(400, "-=");
    const ub = enc.encode(up), sb = enc.encode(swapped);
    total += enc.encode(line).length + ub.length + sb.length + rep.length + pad.length;
    acc += ub[r % ub.length] + sb[r % sb.length];
  }
  console.log(total);
  console.log(acc);
}
main();
