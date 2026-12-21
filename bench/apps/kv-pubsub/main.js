// An in-memory key-value store with publish/subscribe. See main.vl for the shape.
const K = 50_000;
const C = 256;
const P = 1_000;
const N = 3_000_000;

let seed = 7;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

function main() {
  const keys = [];
  for (let i = 0; i < K; i++) keys.push("user:" + i);
  const chans = [];
  for (let i = 0; i < C; i++) chans.push("chan:" + i);
  const pool = [];
  for (let i = 0; i < 64; i++) pool.push("value-" + i * 7919);

  const store = new Map();
  const subs = new Map();
  for (const c of chans) subs.set(c, []);
  const inbox = [];
  for (let p = 0; p < P; p++) {
    inbox.push([]);
    for (let j = 0; j < 4; j++) {
      const list = subs.get(chans[rand() % C]);
      if (!list.includes(p)) list.push(p);
    }
  }

  let hits = 0;
  let misses = 0;
  let bytes = 0;
  let delivered = 0;
  for (let op = 0; op < N; op++) {
    const r = rand() % 100;
    const k = rand() % K;
    const key = keys[k];
    if (r < 55) {
      const v = store.get(key);
      if (v === undefined) {
        misses++;
      } else {
        hits++;
        bytes += v.length;
      }
    } else if (r < 85) {
      const v = pool[rand() % 64];
      store.set(key, v);
      const msg = { key, value: v };
      for (const p of subs.get(chans[k % C])) inbox[p].push(msg);
    } else if (r < 90) {
      if (store.delete(key)) {
        const msg = { key, value: null };
        for (const p of subs.get(chans[k % C])) inbox[p].push(msg);
      }
    } else {
      const list = subs.get(chans[k % C]);
      if (r < 95) {
        const p = rand() % P;
        if (!list.includes(p)) list.push(p);
      } else if (list.length > 0) {
        const at = rand() % list.length;
        list[at] = list[list.length - 1];
        list.pop();
      }
    }
    if (op % 1000 === 999) {
      for (const box of inbox) {
        for (const m of box) {
          delivered++;
          if (m.value !== null) bytes += m.value.length;
        }
        box.length = 0;
      }
    }
  }

  let live = 0;
  for (const c of chans) live += subs.get(c).length;
  console.log(store.size);
  console.log(hits);
  console.log(misses);
  console.log(bytes);
  console.log(delivered);
  console.log(live);
}
main();
