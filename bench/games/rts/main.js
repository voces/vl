// A real-time strategy match between two scripted AIs. See main.vl for the shape.
const GAMES = 200;
const MAP = 128;
const MAX_TICKS = 5_000;
const PATCHES = 40;

let seed = 777;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

const dist = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

class Unit {
  constructor(kind, owner, x, y) {
    this.kind = kind;
    this.owner = owner;
    this.x = x;
    this.y = y;
    this.hp = kind === "worker" ? 40 : 80;
    this.carry = 0;
    this.cooldown = 0;
  }

  step(tx, ty) {
    if (this.x !== tx) this.x += Math.sign(tx - this.x);
    else if (this.y !== ty) this.y += Math.sign(ty - this.y);
  }
}

function main() {
  const wins = [0, 0];
  let draws = 0;
  let ticks = 0;
  let trained = 0;
  let mined = 0;
  let check = 0;

  for (let game = 0; game < GAMES; game++) {
    const players = [
      { baseX: 12, baseY: 12, baseHp: 3000, minerals: 200, cooldown: 0 },
      { baseX: MAP - 13, baseY: MAP - 13, baseHp: 3000, minerals: 200, cooldown: 0 },
    ];
    const patches = [];
    for (let i = 0; i < PATCHES; i++) {
      const x = rand() % MAP;
      patches.push({ x, y: rand() % MAP, amount: 400 });
    }
    let units = [];
    const train = (owner, kind) => {
      const p = players[owner];
      units.push(new Unit(kind, owner, p.baseX, p.baseY));
    };
    for (let owner = 0; owner < 2; owner++) {
      for (let k = 0; k < 4; k++) train(owner, "worker");
    }

    let tick = 0;
    while (tick < MAX_TICKS && players[0].baseHp > 0 && players[1].baseHp > 0) {
      players.forEach((p, owner) => {
        if (p.cooldown > 0) {
          p.cooldown--;
          return;
        }
        const workers = units.filter((u) => u.owner === owner && u.kind === "worker").length;
        if (workers < 12 && p.minerals >= 50) {
          p.minerals -= 50;
          train(owner, "worker");
          p.cooldown = 15;
          trained++;
        } else if (workers >= 12 && p.minerals >= 100) {
          p.minerals -= 100;
          train(owner, "soldier");
          p.cooldown = 20;
          trained++;
        }
      });

      const army = [0, 0];
      for (const u of units) if (u.kind === "soldier") army[u.owner]++;

      for (const u of units) {
        if (u.hp <= 0) continue;
        const home = players[u.owner];
        if (u.kind === "worker") {
          if (u.carry > 0) {
            if (dist(u.x, u.y, home.baseX, home.baseY) <= 1) {
              home.minerals += u.carry;
              mined += u.carry;
              u.carry = 0;
            } else {
              u.step(home.baseX, home.baseY);
            }
            continue;
          }
          let best = null;
          let bestD = Infinity;
          for (const m of patches) {
            if (m.amount === 0) continue;
            const d = dist(u.x, u.y, m.x, m.y);
            if (d < bestD) {
              bestD = d;
              best = m;
            }
          }
          if (best !== null) {
            if (bestD === 0) {
              const take = Math.min(best.amount, 10);
              best.amount -= take;
              u.carry = take;
            } else {
              u.step(best.x, best.y);
            }
          }
          continue;
        }

        if (u.cooldown > 0) u.cooldown--;
        let foe = null;
        let foeD = Infinity;
        for (const v of units) {
          if (v.owner === u.owner || v.hp <= 0) continue;
          const d = dist(u.x, u.y, v.x, v.y);
          if (d < foeD) {
            foeD = d;
            foe = v;
          }
        }
        const enemy = players[1 - u.owner];
        const marching = army[u.owner] >= 10;
        if (foe !== null && (foeD <= 12 || marching)) {
          if (foeD <= 1) {
            if (u.cooldown === 0) {
              foe.hp -= 6;
              u.cooldown = 3;
            }
          } else {
            u.step(foe.x, foe.y);
          }
        } else if (marching || foe === null) {
          if (dist(u.x, u.y, enemy.baseX, enemy.baseY) <= 1) {
            if (u.cooldown === 0) {
              enemy.baseHp -= 6;
              u.cooldown = 3;
            }
          } else if (marching) {
            u.step(enemy.baseX, enemy.baseY);
          }
        } else {
          const rally = u.owner === 0 ? 24 : MAP - 25;
          u.step(rally, rally);
        }
      }
      units = units.filter((u) => u.hp > 0);
      tick++;
    }

    ticks += tick;
    if (players[0].baseHp <= 0) wins[1]++;
    else if (players[1].baseHp <= 0) wins[0]++;
    else draws++;
    for (const u of units) check = (check * 31 + u.x * MAP + u.y + u.hp * 16384) % 1_000_000_007;
  }
  console.log(wins[0]);
  console.log(wins[1]);
  console.log(draws);
  console.log(ticks);
  console.log(trained);
  console.log(mined);
  console.log(check);
}
main();
