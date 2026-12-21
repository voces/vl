// A roguelike run played by a scripted hero against scripted monsters. See main.vl for the shape.
use std::collections::VecDeque;

const GAMES: u32 = 30;
const LEVELS: i32 = 6;
const MAP_W: i32 = 64;
const MAP_H: i32 = 40;
const SIZE: usize = (MAP_W * MAP_H) as usize;
const ROOMS: usize = 12;
const RADIUS: i32 = 7;
const MAX_TURNS: u32 = 3_000;
const MOD: i64 = 1_000_000_007;
const STEPS: [i32; 4] = [1, -1, MAP_W, -MAP_W];

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
    fn strike(&mut self, atk: i32) -> i32 {
        atk + self.next() % 3 - 1
    }
}

struct Room {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl Room {
    fn middle(&self) -> (i32, i32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }
    fn touches(&self, o: &Room) -> bool {
        self.x <= o.x + o.w
            && self.x + self.w >= o.x
            && self.y <= o.y + o.h
            && self.y + self.h >= o.y
    }
}

struct Monster {
    pos: usize,
    hp: i32,
    atk: i32,
    awake: bool,
}

struct Hero {
    pos: usize,
    hp: i32,
    max_hp: i32,
    atk: i32,
    kills: i32,
}

fn cell(x: i32, y: i32) -> usize {
    (y * MAP_W + x) as usize
}

fn step(c: usize, d: i32) -> usize {
    (c as i32 + d) as usize
}

fn adjacent(a: usize, b: usize) -> bool {
    let (a, b) = (a as i32, b as i32);
    (a % MAP_W - b % MAP_W).abs() + (a / MAP_W - b / MAP_W).abs() == 1
}

struct Level {
    floor: Vec<bool>,
    seen: Vec<bool>,
    visible: Vec<bool>,
    occupied: Vec<bool>,
    monsters: Vec<Monster>,
    entry: usize,
    stairs: usize,
}

impl Level {
    fn generate(rng: &mut Rng, depth: i32) -> Self {
        let mut level = Level {
            floor: vec![false; SIZE],
            seen: vec![false; SIZE],
            visible: vec![false; SIZE],
            occupied: vec![false; SIZE],
            monsters: Vec::new(),
            entry: 0,
            stairs: 0,
        };
        let mut rooms: Vec<Room> = Vec::new();
        for _ in 0..60 {
            if rooms.len() == ROOMS {
                break;
            }
            let w = 4 + rng.next() % 8;
            let h = 3 + rng.next() % 6;
            let x = 1 + rng.next() % (MAP_W - w - 2);
            let y = 1 + rng.next() % (MAP_H - h - 2);
            let r = Room { x, y, w, h };
            if rooms.iter().any(|o| r.touches(o)) {
                continue;
            }
            level.carve((r.x, r.y), (r.x + r.w - 1, r.y + r.h - 1));
            if let Some(p) = rooms.last() {
                let (a, b) = (p.middle(), r.middle());
                let bend = if rng.next() % 2 == 0 {
                    (b.0, a.1)
                } else {
                    (a.0, b.1)
                };
                level.carve(a, bend);
                level.carve(bend, b);
            }
            rooms.push(r);
        }
        let (ex, ey) = rooms[0].middle();
        level.entry = cell(ex, ey);
        let (sx, sy) = rooms[rooms.len() - 1].middle();
        level.stairs = cell(sx, sy);

        for r in &rooms[1..] {
            for _ in 0..rng.next() % 3 {
                let y = r.y + rng.next() % r.h;
                let pos = cell(r.x + rng.next() % r.w, y);
                let (hp, atk) = match rng.next() % 10 {
                    0..5 => (6, 2),
                    5..8 => (12, 4),
                    _ => (20, 6),
                };
                if level.occupied[pos] {
                    continue;
                }
                level.occupied[pos] = true;
                level.monsters.push(Monster {
                    pos,
                    hp: hp + depth * 2,
                    atk,
                    awake: false,
                });
            }
        }
        level
    }

    fn carve(&mut self, a: (i32, i32), b: (i32, i32)) {
        for y in a.1.min(b.1)..=a.1.max(b.1) {
            for x in a.0.min(b.0)..=a.0.max(b.0) {
                self.floor[cell(x, y)] = true;
            }
        }
    }

    /// Whether no wall stands strictly between two cells on the Bresenham line joining them.
    fn line_of_sight(&self, (x0, y0): (i32, i32), (x1, y1): (i32, i32)) -> bool {
        let dx = (x1 - x0).abs();
        let dy = -(y1 - y0).abs();
        let (sx, sy) = ((x1 - x0).signum(), (y1 - y0).signum());
        let mut err = dx + dy;
        let (mut x, mut y) = (x0, y0);
        loop {
            let e2 = 2 * err;
            if e2 >= dy {
                err += dy;
                x += sx;
            }
            if e2 <= dx {
                err += dx;
                y += sy;
            }
            if (x, y) == (x1, y1) {
                return true;
            }
            if !self.floor[cell(x, y)] {
                return false;
            }
        }
    }

    /// Marks the cells visible from `from`; returns how many were seen for the first time.
    fn look(&mut self, from: usize) -> u32 {
        self.visible.fill(false);
        let hero = (from as i32 % MAP_W, from as i32 / MAP_W);
        let mut fresh = 0;
        for y in (hero.1 - RADIUS).max(0)..=(hero.1 + RADIUS).min(MAP_H - 1) {
            for x in (hero.0 - RADIUS).max(0)..=(hero.0 + RADIUS).min(MAP_W - 1) {
                if (x - hero.0).pow(2) + (y - hero.1).pow(2) > RADIUS * RADIUS {
                    continue;
                }
                let c = cell(x, y);
                if c != from && !self.line_of_sight(hero, (x, y)) {
                    continue;
                }
                self.visible[c] = true;
                if !self.seen[c] {
                    self.seen[c] = true;
                    fresh += 1;
                }
            }
        }
        fresh
    }

    fn known(&self, c: usize) -> bool {
        self.seen[c] && self.floor[c] && !self.occupied[c]
    }
}

struct Search {
    mark: Vec<u32>,
    first: Vec<usize>,
    dist: Vec<i32>,
    queue: VecDeque<usize>,
    stamp: u32,
}

impl Search {
    /// Breadth-first search from `from` through the cells `open` admits. Fills `dist` and
    /// returns the first step toward the nearest cell `goal` accepts.
    fn run(
        &mut self,
        from: usize,
        open: impl Fn(usize) -> bool,
        goal: impl Fn(usize) -> bool,
    ) -> Option<usize> {
        self.stamp += 1;
        self.queue.clear();
        self.queue.push_back(from);
        self.mark[from] = self.stamp;
        self.dist[from] = 0;
        while let Some(c) = self.queue.pop_front() {
            for d in STEPS {
                let n = step(c, d);
                if self.mark[n] == self.stamp {
                    continue;
                }
                let is_goal = goal(n);
                if !is_goal && !open(n) {
                    continue;
                }
                self.mark[n] = self.stamp;
                self.dist[n] = self.dist[c] + 1;
                self.first[n] = if c == from { n } else { self.first[c] };
                if is_goal {
                    return Some(self.first[n]);
                }
                self.queue.push_back(n);
            }
        }
        None
    }
}

fn main() {
    let mut rng = Rng(8086);
    let (mut won, mut deaths, mut cleared, mut turns, mut kills, mut explored) = (0, 0, 0, 0, 0, 0);
    let mut check = 0i64;
    let mut search = Search {
        mark: vec![0; SIZE],
        first: vec![0; SIZE],
        dist: vec![0; SIZE],
        queue: VecDeque::new(),
        stamp: 0,
    };

    for _ in 0..GAMES {
        let mut hero = Hero {
            pos: 0,
            hp: 40,
            max_hp: 40,
            atk: 5,
            kills: 0,
        };
        for depth in 0..LEVELS {
            let mut level = Level::generate(&mut rng, depth);
            let start = level.monsters.len();
            hero.pos = level.entry;
            let mut turn = 0;
            while turn < MAX_TURNS && hero.hp > 0 {
                turn += 1;
                explored += level.look(hero.pos);
                let visible = &level.visible;
                for m in level.monsters.iter_mut().filter(|m| visible[m.pos]) {
                    m.awake = true;
                }

                if let Some(i) = level
                    .monsters
                    .iter()
                    .position(|m| adjacent(m.pos, hero.pos))
                {
                    let foe = &mut level.monsters[i];
                    foe.hp -= rng.strike(hero.atk);
                    if foe.hp <= 0 {
                        level.occupied[foe.pos] = false;
                        level.monsters.remove(i);
                        hero.kills += 1;
                        if hero.kills % 4 == 0 {
                            hero.atk += 1;
                            hero.max_hp += 3;
                        }
                    }
                } else {
                    let lv = &level;
                    let known = |c| lv.known(c);
                    let next = search
                        .run(hero.pos, known, |c| lv.occupied[c] && lv.visible[c])
                        .or_else(|| {
                            search.run(hero.pos, known, |c| {
                                known(c) && STEPS.iter().any(|&d| !lv.seen[step(c, d)])
                            })
                        })
                        .or_else(|| {
                            if hero.pos == lv.stairs {
                                None
                            } else {
                                search.run(hero.pos, known, |c| c == lv.stairs)
                            }
                        });
                    match next {
                        Some(c) => hero.pos = c,
                        None => break,
                    }
                }
                if turn % 6 == 0 && hero.hp < hero.max_hp {
                    hero.hp += 1;
                }

                if !level.monsters.is_empty() {
                    let floor = &level.floor;
                    search.run(hero.pos, |c| floor[c], |_| false);
                }
                let Level {
                    monsters,
                    floor,
                    occupied,
                    ..
                } = &mut level;
                for m in monsters.iter_mut().filter(|m| m.awake) {
                    if adjacent(m.pos, hero.pos) {
                        hero.hp -= rng.strike(m.atk);
                        if hero.hp <= 0 {
                            break;
                        }
                        continue;
                    }
                    let here = m.pos;
                    let to = STEPS.iter().map(|&d| step(here, d)).find(|&n| {
                        floor[n]
                            && !occupied[n]
                            && n != hero.pos
                            && search.dist[n] < search.dist[here]
                    });
                    if let Some(n) = to {
                        occupied[here] = false;
                        occupied[n] = true;
                        m.pos = n;
                    }
                }
            }
            turns += turn;
            kills += start - level.monsters.len();
            check =
                (check * 31 + (turn as i32 * 7 + hero.kills * 1000 + hero.pos as i32) as i64) % MOD;
            if hero.hp <= 0 {
                break;
            }
            cleared += 1;
            hero.hp += (hero.max_hp - hero.hp) / 2;
        }
        if hero.hp <= 0 {
            deaths += 1;
        } else {
            won += 1;
        }
    }
    println!("{won}\n{deaths}\n{cleared}\n{turns}\n{kills}\n{explored}\n{check}");
}
