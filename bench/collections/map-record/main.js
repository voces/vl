// Record-keyed map. Same skeleton as ../map-i32 with a two-field record key.
//
// Idiomatic JS: a `Map` keys objects by identity, so a value key is spelled as a string.
function main() {
  const n = 100_000;
  const r = 20;
  const total = 2 * n;
  const key = (x, y) => `${x},${y}`;

  const probe = [];
  for (let i = 0; i < n; i++) {
    probe.push({ x: i % 400, y: Math.trunc(i / 400) });
  }
  for (let i = 0; i < n; i++) {
    probe.push({ x: i % 400, y: Math.trunc(i / 400) + 1000 });
  }

  const m = new Map();
  for (let i = 0; i < n; i++) {
    m.set(key(i % 400, Math.trunc(i / 400)), i * 3 + 1);
  }

  let hits = 0;
  let misses = 0;
  for (let pass = 0; pass < r; pass++) {
    for (let i = 0; i < total; i++) {
      const p = probe[i];
      const v = m.get(key(p.x, p.y)) ?? -1;
      if (v === -1) {
        misses += 1;
      } else {
        hits += v;
      }
    }
  }

  let iter = 0;
  for (const v of m.values()) {
    iter += v;
  }

  console.log(m.size);
  console.log(hits);
  console.log(misses);
  console.log(iter);
}
main();
