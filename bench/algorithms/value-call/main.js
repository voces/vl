// value-call — see main.vl. Phase 4 calls one value with an integer and with a float.

function inc(x) { return (x + 1) & 15; }
function dbl(x) { return (x * 2) & 15; }

function twice(x) { return x + x; }
function thrice(x) { return x + x + x; }

function viaParam(f, n) {
  let acc = 0;
  for (let i = 0; i < n; i++) acc = (acc + f(i)) & 1048575;
  return acc;
}

function viaField(h, n) {
  let acc = 0;
  for (let i = 0; i < n; i++) acc = (acc + h.f(i)) & 1048575;
  return acc;
}

function pick(k) { return (k & 1) === 0 ? twice : thrice; }

function main() {
  const n = 50_000_000;
  const half = n / 2;

  console.log((viaParam(inc, half) + viaParam(dbl, half)) & 1048575);

  const ops = [inc, dbl];
  console.log((viaParam(ops[0], half) + viaParam(ops[1], half)) & 1048575);

  const hs = [{ f: inc }, { f: dbl }];
  console.log((viaField(hs[0], half) + viaField(hs[1], half)) & 1048575);

  const fs = [inc, dbl];
  let a3 = 0;
  for (let i3 = 0; i3 < n; i3++) a3 = (a3 + fs[i3 & 1](i3)) & 1048575;
  console.log(a3);

  let a4 = 0;
  let f4 = 0;
  for (let r = 0; r < 4; r++) {
    const g = pick(r);
    for (let i = 0; i < n / 4; i++) {
      a4 = (a4 + g(i & 15)) & 1048575;
      f4 = f4 + g(0.5);
    }
  }
  console.log(a4);
  console.log(f4);
}

main();
