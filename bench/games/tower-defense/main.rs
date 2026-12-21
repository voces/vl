// A tower-defense match between two scripted AIs. See main.vl for the shape.
//
// A wave's enemies live in one Vec for the whole wave and shots name their target by index;
// the dead stay in place with no hp and every pass skips them.
const GAMES: u32 = 40;
const W: i32 = 24;
const H: i32 = 16;
const WAVES: i32 = 26;
const LIVES: i32 = 20;
const SUB: i32 = 100;
const MAX_TICKS: i32 = 4_000;
const MAX_TOWERS: usize = 32;
const MOD: i64 = 1_000_000_007;

#[derive(Clone, Copy, PartialEq)]
enum Foe {
    Runner,
    Grunt,
    Tank,
}

impl Foe {
    /// (hp, speed, bounty, cost)
    fn stats(self) -> (i32, i32, i32, i32) {
        match self {
            Foe::Runner => (30, 18, 1, 3),
            Foe::Grunt => (70, 10, 2, 5),
            Foe::Tank => (260, 6, 5, 14),
        }
    }
    fn cost(self) -> i32 {
        self.stats().3
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Tower {
    Arrow,
    Cannon,
    Frost,
}

struct TowerStats {
    cost: i32,
    range: i32,
    damage: i32,
    reload: i32,
    speed: i32,
    splash: i32,
    slow: i32,
}

impl Tower {
    fn stats(self) -> TowerStats {
        match self {
            Tower::Arrow => TowerStats {
                cost: 25,
                range: 300,
                damage: 6,
                reload: 4,
                speed: 60,
                splash: 0,
                slow: 0,
            },
            Tower::Cannon => TowerStats {
                cost: 45,
                range: 250,
                damage: 14,
                reload: 12,
                speed: 35,
                splash: 90,
                slow: 0,
            },
            Tower::Frost => TowerStats {
                cost: 35,
                range: 200,
                damage: 2,
                reload: 8,
                speed: 50,
                splash: 0,
                slow: 20,
            },
        }
    }

    /// How much this tower wants an enemy at squared distance `d`: furthest along, most hp, closest.
    fn score(self, e: &Enemy, d: i32) -> i32 {
        match self {
            Tower::Arrow => e.pos,
            Tower::Cannon => e.hp,
            Tower::Frost => -d,
        }
    }
}

struct Placed {
    kind: Tower,
    x: i32,
    y: i32,
    cooldown: i32,
}

struct Enemy {
    foe: Foe,
    hp: i32,
    pos: i32,
    slow: i32,
}

struct Shot {
    kind: Tower,
    x: i32,
    y: i32,
    target: usize,
}

#[derive(Default)]
struct Tally {
    kills: u32,
    leaks: u32,
    fired: u32,
}

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

fn center(c: i32) -> i32 {
    c * SUB + SUB / 2
}

fn dist2(a: (i32, i32), b: (i32, i32)) -> i32 {
    (a.0 - b.0).pow(2) + (a.1 - b.1).pow(2)
}

fn approach(from: i32, to: i32, step: i32) -> i32 {
    to.clamp(from - step, from + step)
}

struct Game {
    path: Vec<(i32, i32)>,
    blocked: Vec<bool>,
    towers: Vec<Placed>,
    gold: i32,
    lives: i32,
    runners_led: bool,
}

impl Game {
    fn new(rng: &mut Rng) -> Self {
        let mut path = Vec::new();
        let mut y = 2 + rng.next() % (H - 4);
        for x in 0..W {
            path.push((x, y));
            if x > 0 && x < W - 1 && rng.next() % 3 == 0 {
                let ty = 1 + rng.next() % (H - 2);
                while y != ty {
                    y += (ty - y).signum();
                    path.push((x, y));
                }
            }
        }
        let mut blocked = vec![false; (W * H) as usize];
        for &(x, y) in &path {
            blocked[(y * W + x) as usize] = true;
        }
        Game {
            path,
            blocked,
            towers: Vec::new(),
            gold: 100,
            lives: LIVES,
            runners_led: false,
        }
    }

    /// Where an enemy stands, in hundredths of a cell.
    fn at(&self, e: &Enemy) -> (i32, i32) {
        let (x, y) = self.path[(e.pos / SUB) as usize];
        (center(x), center(y))
    }

    fn census(&self, kind: Tower) -> usize {
        self.towers.iter().filter(|t| t.kind == kind).count()
    }

    fn pick_tower(&self) -> Tower {
        if self.runners_led
            && self.towers.len() >= 2
            && self.census(Tower::Frost) * 4 < self.towers.len()
        {
            Tower::Frost
        } else if !self.runners_led && self.census(Tower::Cannon) * 2 < self.census(Tower::Arrow) {
            Tower::Cannon
        } else {
            Tower::Arrow
        }
    }

    fn coverage(&self, x: i32, y: i32, range: i32) -> usize {
        let spot = (center(x), center(y));
        self.path
            .iter()
            .filter(|&&(px, py)| dist2(spot, (center(px), center(py))) <= range * range)
            .count()
    }

    fn build(&mut self) {
        loop {
            let kind = self.pick_tower();
            let stats = kind.stats();
            if self.gold < stats.cost || self.towers.len() == MAX_TOWERS {
                return;
            }
            let mut best = None;
            let mut best_cover = 0;
            for i in 0..W * H {
                if self.blocked[i as usize] {
                    continue;
                }
                let cover = self.coverage(i % W, i / W, stats.range);
                if cover > best_cover {
                    best_cover = cover;
                    best = Some(i);
                }
            }
            let Some(i) = best else { return };
            self.blocked[i as usize] = true;
            self.towers.push(Placed {
                kind,
                x: i % W,
                y: i / W,
                cooldown: 0,
            });
            self.gold -= stats.cost;
        }
    }

    fn recruit(&mut self, rng: &mut Rng, wave: i32) -> Vec<Foe> {
        let heavy = self.census(Tower::Cannon) * 2 > self.census(Tower::Arrow);
        let mut queue = Vec::new();
        let mut budget = 30 + wave * 10;
        while budget >= Foe::Runner.cost() {
            let mut foe = match (heavy, rng.next() % 10) {
                (true, 0..2) | (false, 0..6) => Foe::Runner,
                (true, 2..5) | (false, 6..9) => Foe::Grunt,
                _ => Foe::Tank,
            };
            if foe.cost() > budget {
                foe = Foe::Runner;
            }
            budget -= foe.cost();
            queue.push(foe);
        }
        self.runners_led = queue.iter().filter(|&&f| f == Foe::Runner).count() * 2 > queue.len();
        queue
    }

    fn play(&mut self, wave: i32, queue: &[Foe]) -> Tally {
        let mut tally = Tally::default();
        let mut enemies: Vec<Enemy> = Vec::with_capacity(queue.len());
        let mut shots: Vec<Shot> = Vec::new();
        let mut tick = 0;
        while (enemies.len() < queue.len() || enemies.iter().any(|e| e.hp > 0))
            && tick < MAX_TICKS
            && self.lives > 0
        {
            if tick % 5 == 0 && enemies.len() < queue.len() {
                let foe = queue[enemies.len()];
                let hp = foe.stats().0 * (100 + wave * 12 + wave * wave / 3) / 100;
                enemies.push(Enemy {
                    foe,
                    hp,
                    pos: 0,
                    slow: 0,
                });
            }
            for e in enemies.iter_mut().filter(|e| e.hp > 0) {
                let mut speed = e.foe.stats().1;
                if e.slow > 0 {
                    speed /= 2;
                    e.slow -= 1;
                }
                e.pos += speed;
                if (e.pos / SUB) as usize >= self.path.len() {
                    e.hp = 0;
                    self.lives -= 1;
                    tally.leaks += 1;
                }
            }

            for ti in 0..self.towers.len() {
                let t = &self.towers[ti];
                if t.cooldown > 0 {
                    self.towers[ti].cooldown -= 1;
                    continue;
                }
                let spot = (center(t.x), center(t.y));
                let stats = t.kind.stats();
                let mut target: Option<(usize, i32)> = None;
                for (i, e) in enemies.iter().enumerate().filter(|(_, e)| e.hp > 0) {
                    let d = dist2(spot, self.at(e));
                    if d > stats.range * stats.range {
                        continue;
                    }
                    let s = t.kind.score(e, d);
                    if target.is_none_or(|(_, best)| s > best) {
                        target = Some((i, s));
                    }
                }
                if let Some((i, _)) = target {
                    shots.push(Shot {
                        kind: t.kind,
                        x: spot.0,
                        y: spot.1,
                        target: i,
                    });
                    self.towers[ti].cooldown = stats.reload;
                    tally.fired += 1;
                }
            }

            shots.retain_mut(|s| {
                if enemies[s.target].hp <= 0 {
                    return false;
                }
                let goal = self.at(&enemies[s.target]);
                let stats = s.kind.stats();
                s.x = approach(s.x, goal.0, stats.speed);
                s.y = approach(s.y, goal.1, stats.speed);
                if (s.x, s.y) != goal {
                    return true;
                }
                for i in 0..enemies.len() {
                    if enemies[i].hp <= 0 {
                        continue;
                    }
                    let hit = if stats.splash > 0 {
                        dist2(goal, self.at(&enemies[i])) <= stats.splash * stats.splash
                    } else {
                        i == s.target
                    };
                    if !hit {
                        continue;
                    }
                    let e = &mut enemies[i];
                    e.hp -= stats.damage;
                    if stats.slow > 0 {
                        e.slow = stats.slow;
                    }
                    if e.hp <= 0 {
                        tally.kills += 1;
                        self.gold += e.foe.stats().2;
                    }
                }
                false
            });
            tick += 1;
        }
        tally
    }
}

fn main() {
    let mut rng = Rng(31337);
    let (mut defender_wins, mut attacker_wins, mut waves) = (0, 0, 0);
    let mut total = Tally::default();
    let mut check = 0i64;
    for _ in 0..GAMES {
        let mut game = Game::new(&mut rng);
        for wave in 0..WAVES {
            game.build();
            let queue = game.recruit(&mut rng, wave);
            let tally = game.play(wave, &queue);
            total.kills += tally.kills;
            total.leaks += tally.leaks;
            total.fired += tally.fired;
            waves += 1;
            if game.lives <= 0 {
                break;
            }
            game.gold += 10 + wave;
        }
        if game.lives > 0 {
            defender_wins += 1;
        } else {
            attacker_wins += 1;
        }
        check = (check * 31 + game.gold as i64 * 1000 + game.lives as i64) % MOD;
        for t in &game.towers {
            check = (check * 31 + (t.y * W + t.x) as i64) % MOD;
        }
    }
    println!(
        "{defender_wins}\n{attacker_wins}\n{waves}\n{}\n{}\n{}\n{check}",
        total.kills, total.leaks, total.fired
    );
}
