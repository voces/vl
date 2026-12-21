// A headless two-team arena game. See main.vl for the shape.
const A = 2_000;
const T = 500;
const SIZE = 1024.0;
const CELL = 32.0;
const CELLS = 32;

let seed = 99;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

function randCoord() {
  return (rand() % 1_000_000) * (SIZE / 1_000_000.0);
}

function cellOf(v) {
  const c = Math.trunc(v / CELL);
  return c >= CELLS ? CELLS - 1 : c;
}

function main() {
  const agents = [];
  for (let i = 0; i < A; i++) {
    agents.push({ x: randCoord(), y: randCoord(), vx: 0.0, vy: 0.0, hp: 10, team: i % 2 });
  }
  const head = new Int32Array(CELLS * CELLS);
  const next = new Int32Array(A);
  const kills = [0, 0];

  for (let tick = 0; tick < T; tick++) {
    head.fill(-1);
    for (let i = 0; i < A; i++) {
      const a = agents[i];
      const c = cellOf(a.y) * CELLS + cellOf(a.x);
      next[i] = head[c];
      head[c] = i;
    }

    for (const a of agents) {
      const cx = cellOf(a.x);
      const cy = cellOf(a.y);
      let best = -1;
      let bestD = 32.0 * 32.0;
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        if (gy < 0 || gy >= CELLS) continue;
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          if (gx < 0 || gx >= CELLS) continue;
          for (let j = head[gy * CELLS + gx]; j >= 0; j = next[j]) {
            const b = agents[j];
            if (b.team !== a.team) {
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const d = dx * dx + dy * dy;
              if (d < bestD) {
                bestD = d;
                best = j;
              }
            }
          }
        }
      }

      let tx = a.team === 0 ? SIZE - 64.0 : 64.0;
      let ty = SIZE * 0.5;
      if (best >= 0) {
        const b = agents[best];
        tx = b.x;
        ty = b.y;
        if (bestD < 64.0) {
          b.hp -= 1;
          if (b.hp === 0) {
            kills[a.team] += 1;
            b.x = randCoord();
            b.y = randCoord();
            b.vx = 0.0;
            b.vy = 0.0;
            b.hp = 10;
          }
        }
      }
      const dx = tx - a.x;
      const dy = ty - a.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 0.0) {
        a.vx += (dx / d) * 0.25;
        a.vy += (dy / d) * 0.25;
      }
      const sp = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
      if (sp > 2.0) {
        a.vx = (a.vx / sp) * 2.0;
        a.vy = (a.vy / sp) * 2.0;
      }
      a.x += a.vx;
      a.y += a.vy;
      if (a.x < 0.0) {
        a.x = -a.x;
        a.vx = -a.vx;
      } else if (a.x >= SIZE) {
        a.x = 2.0 * SIZE - a.x - 0.001;
        a.vx = -a.vx;
      }
      if (a.y < 0.0) {
        a.y = -a.y;
        a.vy = -a.vy;
      } else if (a.y >= SIZE) {
        a.y = 2.0 * SIZE - a.y - 0.001;
        a.vy = -a.vy;
      }
    }
  }

  let check = 0;
  let hp = 0;
  for (const a of agents) {
    check = (check * 31 + Math.trunc(a.x * 16.0) * 1024 + Math.trunc(a.y * 16.0)) % 1_000_000_007;
    hp += a.hp;
  }
  console.log(kills[0]);
  console.log(kills[1]);
  console.log(check);
  console.log(hp);
}
main();
