// A tiny in-memory table with three indexes, queried by a random workload. See main.vl.
const N = 200_000;
const Q = 400_000;
const CITIES = 500;

let seed = 1234;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

function lowerBound(order, rows, level) {
  let lo = 0;
  let hi = order.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[order[mid]].level < level) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function main() {
  const cities = [];
  for (let i = 0; i < CITIES; i++) cities.push("city-" + i);

  const rows = [];
  const byId = new Map();
  const byCity = new Map();
  for (let i = 0; i < N; i++) {
    const city = cities[rand() % CITIES];
    const row = {
      id: i * 7 + 3,
      name: "player" + i,
      city,
      level: rand() % 1000,
      score: rand() % 100_000,
      alive: true,
    };
    rows.push(row);
    byId.set(row.id, i);
    const list = byCity.get(city);
    if (list === undefined) byCity.set(city, [i]);
    else list.push(i);
  }
  const byLevel = [];
  for (let i = 0; i < N; i++) byLevel.push(i);
  byLevel.sort((a, b) => rows[a].level - rows[b].level || rows[a].id - rows[b].id);

  let found = 0;
  let missing = 0;
  let checksum = 0;
  for (let q = 0; q < Q; q++) {
    const r = rand() % 100;
    if (r < 40) {
      const at = byId.get(rand() % (N * 7));
      if (at === undefined) {
        missing++;
      } else {
        found++;
        checksum += rows[at].score + rows[at].name.length;
      }
    } else if (r < 60) {
      const at = byId.get(rand() % (N * 7));
      if (at !== undefined) rows[at].score += (rand() % 201) - 100;
    } else if (r < 75) {
      const minLevel = rand() % 1000;
      let count = 0;
      let sum = 0;
      for (const i of byCity.get(cities[rand() % CITIES])) {
        const row = rows[i];
        if (row.alive && row.level >= minLevel) {
          count++;
          sum += row.score;
        }
      }
      checksum += count + sum;
    } else if (r < 90) {
      const lo = rand() % 999;
      let count = 0;
      let top = -1;
      let j = lowerBound(byLevel, rows, lo);
      while (j < N && rows[byLevel[j]].level <= lo + 1) {
        const row = rows[byLevel[j]];
        if (row.alive) {
          count++;
          if (row.score > top) top = row.score;
        }
        j++;
      }
      checksum += count + top;
    } else {
      const at = byId.get(rand() % (N * 7));
      if (at !== undefined) rows[at].alive = !rows[at].alive;
    }
  }

  const groups = new Map();
  for (const row of rows) {
    if (!row.alive) continue;
    const g = groups.get(row.city);
    if (g === undefined) {
      groups.set(row.city, { count: 1, sum: row.score });
    } else {
      g.count++;
      g.sum += row.score;
    }
  }
  let live = 0;
  let total = 0;
  let weighted = 0;
  for (let i = 0; i < CITIES; i++) {
    const g = groups.get(cities[i]);
    if (g !== undefined) {
      live += g.count;
      total += g.sum;
      weighted = (weighted * 31 + g.sum) % 1_000_000_007;
    }
  }
  console.log(found);
  console.log(missing);
  console.log(checksum);
  console.log(groups.size);
  console.log(live);
  console.log(total);
  console.log(weighted);
}
main();
