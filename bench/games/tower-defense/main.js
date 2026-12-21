// A tower-defense match between two scripted AIs. See main.vl for the shape.
const GAMES = 40;
const W = 24;
const H = 16;
const WAVES = 26;
const LIVES = 20;
const SUB = 100;
const MAX_TICKS = 4_000;
const MAX_TOWERS = 32;

const RUNNER = { hp: 30, speed: 18, bounty: 1, cost: 3 };
const GRUNT = { hp: 70, speed: 10, bounty: 2, cost: 5 };
const TANK = { hp: 260, speed: 6, bounty: 5, cost: 14 };

const ARROW = {
  cost: 25,
  range: 300,
  damage: 6,
  reload: 4,
  speed: 60,
  splash: 0,
  slow: 0,
  score: (e) => e.pos,
};
const CANNON = {
  cost: 45,
  range: 250,
  damage: 14,
  reload: 12,
  speed: 35,
  splash: 90,
  slow: 0,
  score: (e) => e.hp,
};
const FROST = {
  cost: 35,
  range: 200,
  damage: 2,
  reload: 8,
  speed: 50,
  splash: 0,
  slow: 20,
  score: (e, d) => -d,
};

let seed = 31337;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

const center = (c) => c * SUB + SUB / 2;
const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;
const approach = (from, to, step) => Math.max(from - step, Math.min(from + step, to));

function carvePath() {
  const path = [];
  let y = 2 + (rand() % (H - 4));
  for (let x = 0; x < W; x++) {
    path.push({ x, y });
    if (x > 0 && x < W - 1 && rand() % 3 === 0) {
      const ty = 1 + (rand() % (H - 2));
      while (y !== ty) {
        y += Math.sign(ty - y);
        path.push({ x, y });
      }
    }
  }
  return path;
}

class Enemy {
  constructor(kind, wave) {
    this.kind = kind;
    this.hp = Math.floor((kind.hp * (100 + wave * 12 + Math.floor((wave * wave) / 3))) / 100);
    this.pos = 0;
    this.slow = 0;
  }
}

class Game {
  constructor() {
    this.path = carvePath();
    this.blocked = new Array(W * H).fill(false);
    for (const c of this.path) this.blocked[c.y * W + c.x] = true;
    this.towers = [];
    this.gold = 100;
    this.lives = LIVES;
    this.runnersLed = false;
  }

  // The path cell an enemy stands on.
  cellOf(e) {
    return this.path[Math.floor(e.pos / SUB)];
  }

  census(kind) {
    return this.towers.filter((t) => t.kind === kind).length;
  }

  pickTower() {
    if (this.runnersLed && this.towers.length >= 2 && this.census(FROST) * 4 < this.towers.length)
      return FROST;
    if (!this.runnersLed && this.census(CANNON) * 2 < this.census(ARROW)) return CANNON;
    return ARROW;
  }

  coverage(x, y, range) {
    return this.path.filter(
      (c) => dist2(center(x), center(y), center(c.x), center(c.y)) <= range * range,
    ).length;
  }

  build() {
    for (;;) {
      const kind = this.pickTower();
      if (this.gold < kind.cost || this.towers.length === MAX_TOWERS) return;
      let best = -1;
      let bestCover = 0;
      for (let i = 0; i < W * H; i++) {
        if (this.blocked[i]) continue;
        const cover = this.coverage(i % W, Math.floor(i / W), kind.range);
        if (cover > bestCover) {
          bestCover = cover;
          best = i;
        }
      }
      if (best < 0) return;
      this.blocked[best] = true;
      this.towers.push({ kind, x: best % W, y: Math.floor(best / W), cooldown: 0 });
      this.gold -= kind.cost;
    }
  }

  recruit(wave) {
    const heavy = this.census(CANNON) * 2 > this.census(ARROW);
    const queue = [];
    for (let budget = 30 + wave * 10; budget >= RUNNER.cost; ) {
      const r = rand() % 10;
      let kind = heavy
        ? r < 2
          ? RUNNER
          : r < 5
            ? GRUNT
            : TANK
        : r < 6
          ? RUNNER
          : r < 9
            ? GRUNT
            : TANK;
      if (kind.cost > budget) kind = RUNNER;
      budget -= kind.cost;
      queue.push(kind);
    }
    this.runnersLed = queue.filter((k) => k === RUNNER).length * 2 > queue.length;
    return queue;
  }

  // Plays one wave; returns the kills, leaks and shots fired.
  play(wave, queue) {
    const tally = { kills: 0, leaks: 0, fired: 0 };
    let enemies = [];
    let shots = [];
    let next = 0;
    for (
      let tick = 0;
      (next < queue.length || enemies.length > 0) && tick < MAX_TICKS && this.lives > 0;
      tick++
    ) {
      if (tick % 5 === 0 && next < queue.length) enemies.push(new Enemy(queue[next++], wave));
      for (const e of enemies) {
        let speed = e.kind.speed;
        if (e.slow > 0) {
          speed >>= 1;
          e.slow--;
        }
        e.pos += speed;
        if (Math.floor(e.pos / SUB) >= this.path.length) {
          e.hp = 0;
          this.lives--;
          tally.leaks++;
        }
      }
      enemies = enemies.filter((e) => e.hp > 0);

      for (const t of this.towers) {
        if (t.cooldown > 0) {
          t.cooldown--;
          continue;
        }
        const tx = center(t.x);
        const ty = center(t.y);
        let target = null;
        let score = 0;
        for (const e of enemies) {
          const c = this.cellOf(e);
          const d = dist2(tx, ty, center(c.x), center(c.y));
          if (d > t.kind.range ** 2) continue;
          const s = t.kind.score(e, d);
          if (target === null || s > score) {
            target = e;
            score = s;
          }
        }
        if (target !== null) {
          shots.push({ kind: t.kind, x: tx, y: ty, target });
          t.cooldown = t.kind.reload;
          tally.fired++;
        }
      }

      shots = shots.filter((s) => {
        if (s.target.hp <= 0) return false;
        const goal = this.cellOf(s.target);
        const gx = center(goal.x);
        const gy = center(goal.y);
        s.x = approach(s.x, gx, s.kind.speed);
        s.y = approach(s.y, gy, s.kind.speed);
        if (s.x !== gx || s.y !== gy) return true;
        for (const e of enemies) {
          const c = this.cellOf(e);
          const hit =
            s.kind.splash > 0
              ? dist2(gx, gy, center(c.x), center(c.y)) <= s.kind.splash ** 2
              : e === s.target;
          if (!hit || e.hp <= 0) continue;
          e.hp -= s.kind.damage;
          if (s.kind.slow > 0) e.slow = s.kind.slow;
          if (e.hp <= 0) {
            tally.kills++;
            this.gold += e.kind.bounty;
          }
        }
        return false;
      });
      enemies = enemies.filter((e) => e.hp > 0);
    }
    return tally;
  }
}

function main() {
  let defenderWins = 0;
  let attackerWins = 0;
  let waves = 0;
  let kills = 0;
  let leaks = 0;
  let fired = 0;
  let check = 0;
  for (let g = 0; g < GAMES; g++) {
    const game = new Game();
    for (let wave = 0; wave < WAVES; wave++) {
      game.build();
      const tally = game.play(wave, game.recruit(wave));
      kills += tally.kills;
      leaks += tally.leaks;
      fired += tally.fired;
      waves++;
      if (game.lives <= 0) break;
      game.gold += 10 + wave;
    }
    if (game.lives > 0) defenderWins++;
    else attackerWins++;
    check = (check * 31 + game.gold * 1000 + game.lives) % 1_000_000_007;
    for (const t of game.towers) check = (check * 31 + t.y * W + t.x) % 1_000_000_007;
  }
  console.log([defenderWins, attackerWins, waves, kills, leaks, fired, check].join("\n"));
}
main();
