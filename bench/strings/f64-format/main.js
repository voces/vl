// f64-format — see main.vl
const N = 2000000;

function main() {
  let totalLen = 0;
  let acc = 0;
  let v = 1;
  for (let i = 0; i < N; i++) {
    v = (v * 31 + 17) % 999983;
    let x = v;
    if (i % 2 === 1) x = x * 0.25 + 0.1;
    if (i % 5 === 0) x = 0 - x;
    const s = String(x);
    totalLen = totalLen + s.length;
    for (let j = 0; j < s.length; j++) {
      acc = acc + s.charCodeAt(j);
    }
  }
  console.log(totalLen);
  console.log(acc);
}

main();
