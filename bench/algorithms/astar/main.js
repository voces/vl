// A* shortest paths on a 4-connected grid with random walls. See main.vl for the shape.
const W = 512;
const H = 512;
const Q = 600;

let seed = 42;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

function heapPush(h, k) {
  h.push(k);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p] <= k) break;
    h[i] = h[p];
    i = p;
  }
  h[i] = k;
}

function heapPop(h) {
  const top = h[0];
  const last = h.pop();
  const n = h.length;
  if (n > 0) {
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && h[c + 1] < h[c]) c++;
      if (last <= h[c]) break;
      h[i] = h[c];
      i = c;
    }
    h[i] = last;
  }
  return top;
}

function main() {
  const n = W * H;
  const wall = new Uint8Array(n);
  for (let i = 0; i < n; i++) wall[i] = rand() % 100 < 25 ? 1 : 0;
  const g = new Int32Array(n);
  const seen = new Int32Array(n).fill(-1);
  const done = new Int32Array(n).fill(-1);
  const heap = [];
  const dx = [1, -1, 0, 0];
  const dy = [0, 0, 1, -1];

  let total = 0;
  let unreachable = 0;
  let expanded = 0;
  for (let q = 0; q < Q; q++) {
    let s = rand() % n;
    while (wall[s]) s = rand() % n;
    let t = rand() % n;
    while (wall[t]) t = rand() % n;
    const tx = t % W;
    const ty = (t / W) | 0;

    heap.length = 0;
    g[s] = 0;
    seen[s] = q;
    heapPush(heap, (Math.abs((s % W) - tx) + Math.abs(((s / W) | 0) - ty)) * 4194304 + s);
    let found = -1;
    while (heap.length > 0) {
      const c = heapPop(heap) % 4194304;
      if (done[c] === q) continue;
      done[c] = q;
      expanded++;
      if (c === t) {
        found = g[c];
        break;
      }
      const cx = c % W;
      const cy = (c / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = cx + dx[d];
        const ny = cy + dy[d];
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const m = ny * W + nx;
        if (wall[m] || done[m] === q) continue;
        const ng = g[c] + 1;
        if (seen[m] !== q || ng < g[m]) {
          seen[m] = q;
          g[m] = ng;
          heapPush(heap, (ng + Math.abs(nx - tx) + Math.abs(ny - ty)) * 4194304 + m);
        }
      }
    }
    if (found < 0) unreachable++;
    else total += found;
  }
  console.log(total);
  console.log(unreachable);
  console.log(expanded);
}
main();
