// A real-time strategy match between two scripted AIs. See main.vl for the shape.
const GAMES: i32 = 200;
const MAP: i32 = 128;
const MAX_TICKS: i32 = 5_000;
const PATCHES: usize = 40;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Worker,
    Soldier,
}

struct Unit {
    kind: Kind,
    owner: usize,
    x: i32,
    y: i32,
    hp: i32,
    carry: i32,
    cooldown: i32,
}

impl Unit {
    fn step(&mut self, tx: i32, ty: i32) {
        if self.x != tx {
            self.x += (tx - self.x).signum();
        } else if self.y != ty {
            self.y += (ty - self.y).signum();
        }
    }

    fn dist(&self, x: i32, y: i32) -> i32 {
        (self.x - x).abs() + (self.y - y).abs()
    }
}

struct Patch {
    x: i32,
    y: i32,
    amount: i32,
}

struct Player {
    base: (i32, i32),
    base_hp: i32,
    minerals: i32,
    cooldown: i32,
}

impl Player {
    fn train(&self, units: &mut Vec<Unit>, owner: usize, kind: Kind) {
        let hp = if kind == Kind::Worker { 40 } else { 80 };
        units.push(Unit { kind, owner, x: self.base.0, y: self.base.1, hp, carry: 0, cooldown: 0 });
    }
}

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

fn main() {
    let mut rng = Rng(777);
    let mut wins = [0; 2];
    let (mut draws, mut ticks, mut trained) = (0, 0, 0);
    let mut mined: i64 = 0;
    let mut check: i64 = 0;

    for _ in 0..GAMES {
        let mut players = [
            Player { base: (12, 12), base_hp: 3000, minerals: 200, cooldown: 0 },
            Player { base: (MAP - 13, MAP - 13), base_hp: 3000, minerals: 200, cooldown: 0 },
        ];
        let mut patches: Vec<Patch> = (0..PATCHES)
            .map(|_| {
                let x = rng.next() % MAP;
                Patch { x, y: rng.next() % MAP, amount: 400 }
            })
            .collect();
        let mut units: Vec<Unit> = Vec::new();
        for (owner, p) in players.iter().enumerate() {
            for _ in 0..4 {
                p.train(&mut units, owner, Kind::Worker);
            }
        }

        let mut tick = 0;
        while tick < MAX_TICKS && players.iter().all(|p| p.base_hp > 0) {
            for (owner, p) in players.iter_mut().enumerate() {
                if p.cooldown > 0 {
                    p.cooldown -= 1;
                    continue;
                }
                let workers = units.iter().filter(|u| u.owner == owner && u.kind == Kind::Worker).count();
                if workers < 12 && p.minerals >= 50 {
                    p.minerals -= 50;
                    p.train(&mut units, owner, Kind::Worker);
                    p.cooldown = 15;
                    trained += 1;
                } else if workers >= 12 && p.minerals >= 100 {
                    p.minerals -= 100;
                    p.train(&mut units, owner, Kind::Soldier);
                    p.cooldown = 20;
                    trained += 1;
                }
            }

            let mut army = [0; 2];
            for u in units.iter().filter(|u| u.kind == Kind::Soldier) {
                army[u.owner] += 1;
            }

            for i in 0..units.len() {
                if units[i].hp <= 0 {
                    continue;
                }
                let owner = units[i].owner;
                if units[i].kind == Kind::Worker {
                    let home = &mut players[owner];
                    let u = &mut units[i];
                    if u.carry > 0 {
                        if u.dist(home.base.0, home.base.1) <= 1 {
                            home.minerals += u.carry;
                            mined += u.carry as i64;
                            u.carry = 0;
                        } else {
                            u.step(home.base.0, home.base.1);
                        }
                        continue;
                    }
                    let nearest = patches
                        .iter_mut()
                        .filter(|m| m.amount > 0)
                        .fold(None, |best: Option<(i32, &mut Patch)>, m| {
                            let d = u.dist(m.x, m.y);
                            match best {
                                Some((bd, _)) if bd <= d => best,
                                _ => Some((d, m)),
                            }
                        });
                    if let Some((d, m)) = nearest {
                        if d == 0 {
                            let take = m.amount.min(10);
                            m.amount -= take;
                            u.carry = take;
                        } else {
                            u.step(m.x, m.y);
                        }
                    }
                    continue;
                }

                if units[i].cooldown > 0 {
                    units[i].cooldown -= 1;
                }
                let (ux, uy) = (units[i].x, units[i].y);
                let mut foe: Option<usize> = None;
                let mut foe_d = 1 << 30;
                for (j, v) in units.iter().enumerate() {
                    if v.owner == owner || v.hp <= 0 {
                        continue;
                    }
                    let d = v.dist(ux, uy);
                    if d < foe_d {
                        foe_d = d;
                        foe = Some(j);
                    }
                }
                let marching = army[owner] >= 10;
                match foe {
                    Some(j) if foe_d <= 12 || marching => {
                        if foe_d <= 1 {
                            if units[i].cooldown == 0 {
                                units[j].hp -= 6;
                                units[i].cooldown = 3;
                            }
                        } else {
                            let (fx, fy) = (units[j].x, units[j].y);
                            units[i].step(fx, fy);
                        }
                    }
                    _ if marching || foe.is_none() => {
                        let enemy = &mut players[1 - owner];
                        let u = &mut units[i];
                        if u.dist(enemy.base.0, enemy.base.1) <= 1 {
                            if u.cooldown == 0 {
                                enemy.base_hp -= 6;
                                u.cooldown = 3;
                            }
                        } else if marching {
                            u.step(enemy.base.0, enemy.base.1);
                        }
                    }
                    _ => {
                        let rally = if owner == 0 { 24 } else { MAP - 25 };
                        units[i].step(rally, rally);
                    }
                }
            }
            units.retain(|u| u.hp > 0);
            tick += 1;
        }

        ticks += tick;
        if players[0].base_hp <= 0 {
            wins[1] += 1;
        } else if players[1].base_hp <= 0 {
            wins[0] += 1;
        } else {
            draws += 1;
        }
        for u in &units {
            check = (check * 31 + (u.x * MAP + u.y) as i64 + u.hp as i64 * 16384) % 1_000_000_007;
        }
    }
    println!("{}\n{}\n{}\n{}\n{}\n{}\n{}", wins[0], wins[1], draws, ticks, trained, mined, check);
}
