// A tiny in-memory table with three indexes, queried by a random workload. See main.vl.
use std::collections::HashMap;
use std::rc::Rc;

const N: i32 = 200_000;
const Q: i32 = 400_000;
const CITIES: i32 = 500;

struct Row {
    id: i32,
    name: String,
    city: Rc<str>,
    level: i32,
    score: i64,
    alive: bool,
}

struct Group {
    count: i32,
    sum: i64,
}

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

fn main() {
    let mut rng = Rng(1234);
    let cities: Vec<Rc<str>> = (0..CITIES).map(|i| Rc::from(format!("city-{}", i))).collect();

    let mut rows: Vec<Row> = Vec::new();
    let mut by_id: HashMap<i32, usize> = HashMap::new();
    let mut by_city: HashMap<Rc<str>, Vec<usize>> = HashMap::new();
    for i in 0..N {
        let city = cities[(rng.next() % CITIES) as usize].clone();
        let level = rng.next() % 1000;
        let score = (rng.next() % 100_000) as i64;
        let row = Row { id: i * 7 + 3, name: format!("player{}", i), city: city.clone(), level, score, alive: true };
        by_id.insert(row.id, i as usize);
        by_city.entry(city).or_default().push(i as usize);
        rows.push(row);
    }
    let mut by_level: Vec<usize> = (0..N as usize).collect();
    by_level.sort_by_key(|&i| (rows[i].level, rows[i].id));

    let mut found = 0;
    let mut missing = 0;
    let mut checksum: i64 = 0;
    for _ in 0..Q {
        let r = rng.next() % 100;
        if r < 40 {
            match by_id.get(&(rng.next() % (N * 7))) {
                None => missing += 1,
                Some(&at) => {
                    found += 1;
                    checksum += rows[at].score + rows[at].name.len() as i64;
                }
            }
        } else if r < 60 {
            if let Some(&at) = by_id.get(&(rng.next() % (N * 7))) {
                rows[at].score += (rng.next() % 201 - 100) as i64;
            }
        } else if r < 75 {
            let min_level = rng.next() % 1000;
            let mut count = 0;
            let mut sum: i64 = 0;
            for &i in &by_city[&cities[(rng.next() % CITIES) as usize]] {
                let row = &rows[i];
                if row.alive && row.level >= min_level {
                    count += 1;
                    sum += row.score;
                }
            }
            checksum += count as i64 + sum;
        } else if r < 90 {
            let lo = rng.next() % 999;
            let mut count = 0;
            let mut top: i64 = -1;
            let mut j = by_level.partition_point(|&i| rows[i].level < lo);
            while j < N as usize && rows[by_level[j]].level <= lo + 1 {
                let row = &rows[by_level[j]];
                if row.alive {
                    count += 1;
                    top = top.max(row.score);
                }
                j += 1;
            }
            checksum += count as i64 + top;
        } else if let Some(&at) = by_id.get(&(rng.next() % (N * 7))) {
            rows[at].alive = !rows[at].alive;
        }
    }

    let mut groups: HashMap<Rc<str>, Group> = HashMap::new();
    for row in rows.iter().filter(|r| r.alive) {
        let g = groups.entry(row.city.clone()).or_insert(Group { count: 0, sum: 0 });
        g.count += 1;
        g.sum += row.score;
    }
    let mut live = 0;
    let mut total: i64 = 0;
    let mut weighted: i64 = 0;
    for c in &cities {
        if let Some(g) = groups.get(c) {
            live += g.count;
            total += g.sum;
            weighted = (weighted * 31 + g.sum) % 1_000_000_007;
        }
    }
    println!("{}", found);
    println!("{}", missing);
    println!("{}", checksum);
    println!("{}", groups.len());
    println!("{}", live);
    println!("{}", total);
    println!("{}", weighted);
}
