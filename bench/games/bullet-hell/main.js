// A bullet-hell boss fight played by a dodging bot. See main.vl for the shape.
const FRAMES = 30_000;
const W = 640.0;
const H = 480.0;
const COS = 0.9951847266721969;
const SIN = 0.0980171403295606;

function main() {
  const dirs = [{ x: 1.0, y: 0.0 }];
  for (let i = 1; i < 64; i++) {
    const p = dirs[i - 1];
    dirs.push({ x: p.x * COS - p.y * SIN, y: p.x * SIN + p.y * COS });
  }

  let bullets = [];
  let bossX = W * 0.5;
  let bossV = 1.5;
  const bossY = 60.0;
  let px = W * 0.5;
  let py = H - 40.0;
  let hits = 0;
  let fired = 0;
  let peak = 0;
  let damage = 0;
  const fire = (dx, dy, speed) => {
    bullets.push({ x: bossX, y: bossY, vx: dx * speed, vy: dy * speed });
    fired++;
  };

  for (let frame = 0; frame < FRAMES; frame++) {
    bossX += bossV;
    if (bossX < 80.0 || bossX > W - 80.0) bossV = -bossV;

    if (frame % 4 === 0) {
      for (let k = 0; k < 32; k++) {
        const d = dirs[(2 * k + Math.trunc(frame / 4)) % 64];
        fire(d.x, d.y, 2.0);
      }
    }
    for (const arm of [0, 32]) {
      const d = dirs[(frame * 3 + arm) % 64];
      fire(d.x, d.y, 3.0);
    }
    if (frame % 20 === 0) {
      const ax = px - bossX;
      const ay = py - bossY;
      const len = Math.sqrt(ax * ax + ay * ay);
      const ux = ax / len;
      const uy = ay / len;
      for (let k = -2; k <= 2; k++) {
        const r = dirs[(k + 64) % 64];
        fire(ux * r.x - uy * r.y, ux * r.y + uy * r.x, 4.0);
      }
    }

    for (const b of bullets) {
      b.x += b.vx;
      b.y += b.vy;
    }
    bullets = bullets.filter((b) => b.x >= 0.0 && b.x <= W && b.y >= 0.0 && b.y <= H);
    peak = Math.max(peak, bullets.length);

    let bestX = px;
    let bestY = py;
    let best = Infinity;
    for (let my = -1; my <= 1; my++) {
      for (let mx = -1; mx <= 1; mx++) {
        const cx = px + mx * 3.0;
        const cy = py + my * 3.0;
        if (cx < 8.0 || cx > W - 8.0 || cy < H * 0.5 || cy > H - 8.0) continue;
        const home = cy - (H - 40.0);
        const chase = cx - bossX;
        let danger = 0.0001 * home * home + 0.00002 * chase * chase;
        for (const b of bullets) {
          const dx = b.x + 4.0 * b.vx - cx;
          const dy = b.y + 4.0 * b.vy - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 < 2304.0) danger += 1.0 / (d2 + 16.0);
        }
        if (danger < best) {
          best = danger;
          bestX = cx;
          bestY = cy;
        }
      }
    }
    px = bestX;
    py = bestY;

    const before = bullets.length;
    bullets = bullets.filter((b) => (b.x - px) ** 2 + (b.y - py) ** 2 >= 16.0);
    hits += before - bullets.length;
    const off = px - bossX;
    if (frame % 4 === 0 && off * off < 1600.0) damage++;
  }

  let check = 0;
  for (const b of bullets) {
    check = (check * 31 + Math.trunc(b.x * 16.0) * 8192 + Math.trunc(b.y * 16.0)) % 1_000_000_007;
  }
  console.log(hits);
  console.log(fired);
  console.log(peak);
  console.log(damage);
  console.log(check);
}
main();
