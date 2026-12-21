// A roguelike run played by a scripted hero against scripted monsters. See main.vl for the shape.
const GAMES = 30;
const LEVELS = 6;
const MAP_W = 64;
const MAP_H = 40;
const ROOMS = 12;
const RADIUS = 7;
const MAX_TURNS = 3_000;
const MOD = 1_000_000_007;
const STEPS = [1, -1, MAP_W, -MAP_W];

let seed = 8086;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

const adjacent = (a, b) =>
  Math.abs((a % MAP_W) - (b % MAP_W)) + Math.abs(Math.floor(a / MAP_W) - Math.floor(b / MAP_W)) ===
  1;
const strike = (atk) => atk + (rand() % 3) - 1;
const middle = (r) => (r.y + (r.h >> 1)) * MAP_W + r.x + (r.w >> 1);

class Level {
  constructor(depth) {
    const size = MAP_W * MAP_H;
    this.floor = new Array(size).fill(false);
    this.seen = new Array(size).fill(false);
    this.visible = new Array(size).fill(false);
    this.occupied = new Array(size).fill(false);
    this.monsters = [];

    const rooms = [];
    for (let attempt = 0; attempt < 60 && rooms.length < ROOMS; attempt++) {
      const w = 4 + (rand() % 8);
      const h = 3 + (rand() % 6);
      const r = { x: 1 + (rand() % (MAP_W - w - 2)), y: 1 + (rand() % (MAP_H - h - 2)), w, h };
      if (
        rooms.some(
          (o) => r.x <= o.x + o.w && r.x + r.w >= o.x && r.y <= o.y + o.h && r.y + r.h >= o.y,
        )
      )
        continue;
      this.carve(r.x, r.y, r.x + r.w - 1, r.y + r.h - 1);
      if (rooms.length > 0) {
        const p = rooms.at(-1);
        const [ax, ay] = [p.x + (p.w >> 1), p.y + (p.h >> 1)];
        const [bx, by] = [r.x + (r.w >> 1), r.y + (r.h >> 1)];
        if (rand() % 2 === 0) {
          this.carve(ax, ay, bx, ay);
          this.carve(bx, ay, bx, by);
        } else {
          this.carve(ax, ay, ax, by);
          this.carve(ax, by, bx, by);
        }
      }
      rooms.push(r);
    }
    this.entry = middle(rooms[0]);
    this.stairs = middle(rooms.at(-1));

    for (const r of rooms.slice(1)) {
      for (let k = rand() % 3; k > 0; k--) {
        const pos = (r.y + (rand() % r.h)) * MAP_W + r.x + (rand() % r.w);
        const roll = rand() % 10;
        if (this.occupied[pos]) continue;
        this.occupied[pos] = true;
        const [hp, atk] = roll < 5 ? [6, 2] : roll < 8 ? [12, 4] : [20, 6];
        this.monsters.push({ pos, hp: hp + depth * 2, atk, awake: false });
      }
    }
  }

  carve(x0, y0, x1, y1) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.floor[y * MAP_W + x] = true;
    }
  }

  // Whether no wall stands strictly between two cells on the Bresenham line joining them.
  lineOfSight(x0, y0, x1, y1) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
      if (x === x1 && y === y1) return true;
      if (!this.floor[y * MAP_W + x]) return false;
    }
  }

  // Marks the cells visible from `from`; returns how many were seen for the first time.
  look(from) {
    this.visible.fill(false);
    const hx = from % MAP_W;
    const hy = Math.floor(from / MAP_W);
    let fresh = 0;
    for (let y = Math.max(0, hy - RADIUS); y <= Math.min(MAP_H - 1, hy + RADIUS); y++) {
      for (let x = Math.max(0, hx - RADIUS); x <= Math.min(MAP_W - 1, hx + RADIUS); x++) {
        if ((x - hx) ** 2 + (y - hy) ** 2 > RADIUS * RADIUS) continue;
        const c = y * MAP_W + x;
        if (c !== from && !this.lineOfSight(hx, hy, x, y)) continue;
        this.visible[c] = true;
        if (!this.seen[c]) {
          this.seen[c] = true;
          fresh++;
        }
      }
    }
    return fresh;
  }
}

class Search {
  constructor(size) {
    this.mark = new Int32Array(size);
    this.first = new Int32Array(size);
    this.dist = new Int32Array(size);
    this.queue = new Int32Array(size);
    this.stamp = 0;
  }

  // Breadth-first search from `from` through the cells `open` admits. Fills `dist` and returns
  // the first step toward the nearest cell `goal` accepts, -1 when none is reachable.
  run(from, open, goal = null) {
    const stamp = ++this.stamp;
    const { mark, first, dist, queue } = this;
    let tail = 0;
    queue[tail++] = from;
    mark[from] = stamp;
    dist[from] = 0;
    first[from] = -1;
    for (let head = 0; head < tail; head++) {
      const c = queue[head];
      for (const d of STEPS) {
        const n = c + d;
        if (mark[n] === stamp) continue;
        const isGoal = goal !== null && goal(n);
        if (!isGoal && !open(n)) continue;
        mark[n] = stamp;
        dist[n] = dist[c] + 1;
        first[n] = c === from ? n : first[c];
        if (isGoal) return first[n];
        queue[tail++] = n;
      }
    }
    return -1;
  }
}

function main() {
  let won = 0;
  let deaths = 0;
  let cleared = 0;
  let turns = 0;
  let kills = 0;
  let explored = 0;
  let check = 0;
  const search = new Search(MAP_W * MAP_H);

  for (let game = 0; game < GAMES; game++) {
    const hero = { pos: 0, hp: 40, maxHp: 40, atk: 5, kills: 0 };
    for (let depth = 0; depth < LEVELS; depth++) {
      const level = new Level(depth);
      const start = level.monsters.length;
      hero.pos = level.entry;
      let turn = 0;
      while (turn < MAX_TURNS && hero.hp > 0) {
        turn++;
        explored += level.look(hero.pos);
        for (const m of level.monsters) if (level.visible[m.pos]) m.awake = true;

        const foe = level.monsters.find((m) => adjacent(m.pos, hero.pos));
        if (foe) {
          foe.hp -= strike(hero.atk);
          if (foe.hp <= 0) {
            level.occupied[foe.pos] = false;
            if (++hero.kills % 4 === 0) {
              hero.atk++;
              hero.maxHp += 3;
            }
            level.monsters = level.monsters.filter((m) => m.hp > 0);
          }
        } else {
          const known = (c) => level.seen[c] && level.floor[c] && !level.occupied[c];
          const frontier = (c) => known(c) && STEPS.some((d) => !level.seen[c + d]);
          let step = search.run(hero.pos, known, (c) => level.occupied[c] && level.visible[c]);
          if (step < 0) step = search.run(hero.pos, known, frontier);
          if (step < 0) {
            if (hero.pos === level.stairs) break;
            step = search.run(hero.pos, known, (c) => c === level.stairs);
          }
          if (step < 0) break;
          hero.pos = step;
        }
        if (turn % 6 === 0 && hero.hp < hero.maxHp) hero.hp++;

        if (level.monsters.length > 0) search.run(hero.pos, (c) => level.floor[c]);
        for (const m of level.monsters) {
          if (!m.awake) continue;
          if (adjacent(m.pos, hero.pos)) {
            hero.hp -= strike(m.atk);
            if (hero.hp <= 0) break;
            continue;
          }
          const n = STEPS.map((d) => m.pos + d).find(
            (n) =>
              level.floor[n] &&
              !level.occupied[n] &&
              n !== hero.pos &&
              search.dist[n] < search.dist[m.pos],
          );
          if (n !== undefined) {
            level.occupied[m.pos] = false;
            level.occupied[n] = true;
            m.pos = n;
          }
        }
      }
      turns += turn;
      kills += start - level.monsters.length;
      check = (check * 31 + turn * 7 + hero.kills * 1000 + hero.pos) % MOD;
      if (hero.hp <= 0) break;
      cleared++;
      hero.hp += (hero.maxHp - hero.hp) >> 1;
    }
    if (hero.hp <= 0) deaths++;
    else won++;
  }
  console.log([won, deaths, cleared, turns, kills, explored, check].join("\n"));
}
main();
