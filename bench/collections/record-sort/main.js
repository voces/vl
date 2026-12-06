// record-sort — see main.vl. Idiomatic JS: an array of object literals and
// Array.prototype.sort with a comparator (stable, TimSort in V8).
function main() {
  const N = 10_000;
  const ROUNDS = 400;
  let total = 0;
  let firstIds = 0;
  for (let r = 0; r < ROUNDS; r++) {
    const a = [];
    for (let i = 0; i < N; i++) a.push({ id: i, name: "x", v: i });
    a.sort((x, y) => (y.id & 1023) - (x.id & 1023));
    let s = 0;
    let w = 1;
    for (const rec of a) {
      if (rec.name === "x") s += rec.v * w;
      w += 1;
    }
    total += s;
    firstIds += a[0].id + a[N - 1].id;
  }
  console.log(firstIds);
  console.log(total);
}
main();
