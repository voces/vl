// A raycasting first-person shooter played by bots. See main.vl for the shape.
const N = 32;
const BOTS = 8;
const FRAMES = 60_000;
const COLS = 96;
const TURN_COS = 0.9986295347545738;
const TURN_SIN = 0.05233595624294383;

let seed = 4242;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

// The distance along (rx, ry) from (px, py) to the first wall, in units of the ray's length.
function castRay(map, px, py, rx, ry) {
  let mx = Math.trunc(px);
  let my = Math.trunc(py);
  const ddx = rx === 0 ? 1e30 : Math.abs(1 / rx);
  const ddy = ry === 0 ? 1e30 : Math.abs(1 / ry);
  const sx = rx < 0 ? -1 : 1;
  const sy = ry < 0 ? -1 : 1;
  let sideX = rx < 0 ? (px - mx) * ddx : (mx + 1 - px) * ddx;
  let sideY = ry < 0 ? (py - my) * ddy : (my + 1 - py) * ddy;
  for (;;) {
    if (sideX < sideY) {
      sideX += ddx;
      mx += sx;
      if (map[my * N + mx]) return sideX - ddx;
    } else {
      sideY += ddy;
      my += sy;
      if (map[my * N + mx]) return sideY - ddy;
    }
  }
}

function spawn(map, b) {
  let at = rand() % (N * N);
  while (map[at]) at = rand() % (N * N);
  b.x = (at % N) + 0.5;
  b.y = Math.trunc(at / N) + 0.5;
  b.hp = 100;
}

function main() {
  const map = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const x = i % N;
    const y = Math.trunc(i / N);
    const border = x === 0 || y === 0 || x === N - 1 || y === N - 1;
    map[i] = border || rand() % 100 < 12 ? 1 : 0;
  }
  const bots = [];
  for (let i = 0; i < BOTS; i++) {
    const b = { x: 0, y: 0, dx: 1, dy: 0, hp: 0, team: i % 2, cooldown: 0 };
    spawn(map, b);
    bots.push(b);
  }

  const depth = new Float64Array(COLS);
  const kills = [0, 0];
  let shots = 0;
  let hits = 0;
  let depthSum = 0;

  for (let frame = 0; frame < FRAMES; frame++) {
    for (const b of bots) {
      const planeX = -b.dy * 0.66;
      const planeY = b.dx * 0.66;
      for (let c = 0; c < COLS; c++) {
        const cam = (2 * c) / COLS - 1;
        depth[c] = castRay(map, b.x, b.y, b.dx + planeX * cam, b.dy + planeY * cam);
      }
      for (const d of depth) depthSum += d;

      let target = null;
      let tdist = 1e30;
      for (const e of bots) {
        if (e.team === b.team) continue;
        const ex = e.x - b.x;
        const ey = e.y - b.y;
        const dist = Math.sqrt(ex * ex + ey * ey);
        if (dist < tdist && castRay(map, b.x, b.y, ex / dist, ey / dist) > dist) {
          tdist = dist;
          target = e;
        }
      }

      if (b.cooldown > 0) b.cooldown--;
      if (target !== null) {
        const tx = (target.x - b.x) / tdist;
        const ty = (target.y - b.y) / tdist;
        if (b.dx * tx + b.dy * ty < 0.999) {
          const s = b.dx * ty - b.dy * tx > 0 ? TURN_SIN : -TURN_SIN;
          [b.dx, b.dy] = [b.dx * TURN_COS - b.dy * s, b.dx * s + b.dy * TURN_COS];
        }
        if (b.dx * tx + b.dy * ty > 0.995 && b.cooldown === 0) {
          shots++;
          b.cooldown = 8;
          if (rand() % 100 < 60) {
            hits++;
            target.hp -= 25;
            if (target.hp <= 0) {
              kills[b.team]++;
              spawn(map, target);
            }
          }
        }
      }

      const speed = target !== null && tdist < 4 ? 0 : 0.05;
      const nx = b.x + b.dx * speed;
      const ny = b.y + b.dy * speed;
      let blocked = false;
      if (!map[Math.trunc(b.y) * N + Math.trunc(nx)]) b.x = nx;
      else blocked = true;
      if (!map[Math.trunc(ny) * N + Math.trunc(b.x)]) b.y = ny;
      else blocked = true;
      if (blocked) [b.dx, b.dy] = [-b.dy, b.dx];
    }
  }

  let check = 0;
  for (const b of bots) {
    check = (check * 31 + Math.trunc(b.x * 256) * 65536 + Math.trunc(b.y * 256)) % 1_000_000_007;
  }
  console.log(kills[0]);
  console.log(kills[1]);
  console.log(shots);
  console.log(hits);
  console.log(Math.trunc(depthSum * 16));
  console.log(check);
}
main();
