// A falling-sand cellular automaton. See main.vl for the shape.
const W = 400;
const H = 300;
const T = 4_000;

const EMPTY = 0;
const WALL = 1;
const SAND = 2;
const WATER = 3;

let seed = 2024;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

function main() {
  const grid = new Uint8Array(W * H);
  const moved = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < W * H; i++) {
    const x = i % W;
    const y = (i / W) | 0;
    grid[i] = x === 0 || x === W - 1 || y === 0 || y === H - 1 ? WALL : EMPTY;
  }
  for (let l = 0; l < 40; l++) {
    const y = 40 + (rand() % (H - 80));
    const x0 = 1 + (rand() % (W - 60));
    const x1 = x0 + 20 + (rand() % 30);
    for (let x = x0; x < x1; x++) grid[y * W + x] = WALL;
  }

  for (let tick = 0; tick < T; tick++) {
    for (let x = 60; x < 80; x++) {
      if (grid[W + x] === EMPTY && rand() % 4 === 0) grid[W + x] = SAND;
    }
    for (let x = 320; x < 340; x++) {
      if (grid[W + x] === EMPTY && rand() % 4 === 0) grid[W + x] = WATER;
    }
    for (let d = 1; d < 4; d++) {
      const at = (H - 2) * W + d * 100;
      grid[at] = EMPTY;
      grid[at + 1] = EMPTY;
    }

    const ltr = tick % 2 === 0;
    for (let y = H - 2; y >= 1; y--) {
      for (let k = 1; k < W - 1; k++) {
        const x = ltr ? k : W - 1 - k;
        const i = y * W + x;
        const c = grid[i];
        if (c < SAND || moved[i] === tick) continue;
        const below = i + W;
        let to = -1;
        if (grid[below] === EMPTY || (c === SAND && grid[below] === WATER)) {
          to = below;
        } else {
          const s = rand() % 2 === 0 ? -1 : 1;
          if (grid[below + s] === EMPTY) {
            to = below + s;
          } else if (grid[below - s] === EMPTY) {
            to = below - s;
          } else if (c === WATER) {
            if (grid[i + s] === EMPTY) {
              to = i + s;
            } else if (grid[i - s] === EMPTY) {
              to = i - s;
            }
          }
        }
        if (to >= 0) {
          grid[i] = grid[to];
          grid[to] = c;
          moved[to] = tick;
        }
      }
    }
  }

  let sand = 0;
  let water = 0;
  let check = 0;
  for (let i = 0; i < W * H; i++) {
    const c = grid[i];
    if (c === SAND) sand++;
    if (c === WATER) water++;
    check = (check * 4 + c) % 1_000_000_007;
  }
  console.log(sand);
  console.log(water);
  console.log(check);
}
main();
