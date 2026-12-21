// A headless two-team arena game. See main.vl for the shape.
const A: usize = 2_000;
const T: i32 = 500;
const SIZE: f64 = 1024.0;
const CELL: f64 = 32.0;
const CELLS: i32 = 32;

#[derive(Clone, Copy)]
struct Agent {
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    hp: i32,
    team: usize,
}

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
    fn coord(&mut self) -> f64 {
        (self.next() % 1_000_000) as f64 * (SIZE / 1_000_000.0)
    }
}

fn cell_of(v: f64) -> i32 {
    ((v / CELL) as i32).min(CELLS - 1)
}

fn main() {
    let mut rng = Rng(99);
    let mut agents: Vec<Agent> = Vec::with_capacity(A);
    for i in 0..A {
        let (x, y) = (rng.coord(), rng.coord());
        agents.push(Agent { x, y, vx: 0.0, vy: 0.0, hp: 10, team: i % 2 });
    }
    let mut head = vec![-1i32; (CELLS * CELLS) as usize];
    let mut next = vec![-1i32; A];
    let mut kills = [0i32; 2];

    for _ in 0..T {
        head.fill(-1);
        for (i, a) in agents.iter().enumerate() {
            let c = (cell_of(a.y) * CELLS + cell_of(a.x)) as usize;
            next[i] = head[c];
            head[c] = i as i32;
        }

        for i in 0..A {
            let a = agents[i];
            let (cx, cy) = (cell_of(a.x), cell_of(a.y));
            let mut best = -1i32;
            let mut best_d = 32.0 * 32.0;
            for gy in (cy - 1).max(0)..=(cy + 1).min(CELLS - 1) {
                for gx in (cx - 1).max(0)..=(cx + 1).min(CELLS - 1) {
                    let mut j = head[(gy * CELLS + gx) as usize];
                    while j >= 0 {
                        let b = &agents[j as usize];
                        if b.team != a.team {
                            let (dx, dy) = (b.x - a.x, b.y - a.y);
                            let d = dx * dx + dy * dy;
                            if d < best_d {
                                best_d = d;
                                best = j;
                            }
                        }
                        j = next[j as usize];
                    }
                }
            }

            let mut tx = if a.team == 0 { SIZE - 64.0 } else { 64.0 };
            let mut ty = SIZE * 0.5;
            if best >= 0 {
                let b = &mut agents[best as usize];
                tx = b.x;
                ty = b.y;
                if best_d < 64.0 {
                    b.hp -= 1;
                    if b.hp == 0 {
                        kills[a.team] += 1;
                        b.x = rng.coord();
                        b.y = rng.coord();
                        b.vx = 0.0;
                        b.vy = 0.0;
                        b.hp = 10;
                    }
                }
            }
            let a = &mut agents[i];
            let (dx, dy) = (tx - a.x, ty - a.y);
            let d = (dx * dx + dy * dy).sqrt();
            if d > 0.0 {
                a.vx += dx / d * 0.25;
                a.vy += dy / d * 0.25;
            }
            let sp = (a.vx * a.vx + a.vy * a.vy).sqrt();
            if sp > 2.0 {
                a.vx = a.vx / sp * 2.0;
                a.vy = a.vy / sp * 2.0;
            }
            a.x += a.vx;
            a.y += a.vy;
            if a.x < 0.0 {
                a.x = -a.x;
                a.vx = -a.vx;
            } else if a.x >= SIZE {
                a.x = 2.0 * SIZE - a.x - 0.001;
                a.vx = -a.vx;
            }
            if a.y < 0.0 {
                a.y = -a.y;
                a.vy = -a.vy;
            } else if a.y >= SIZE {
                a.y = 2.0 * SIZE - a.y - 0.001;
                a.vy = -a.vy;
            }
        }
    }

    let mut check: i64 = 0;
    let mut hp = 0;
    for a in &agents {
        check = (check * 31 + (a.x * 16.0) as i64 * 1024 + (a.y * 16.0) as i64) % 1_000_000_007;
        hp += a.hp;
    }
    println!("{}", kills[0]);
    println!("{}", kills[1]);
    println!("{}", check);
    println!("{}", hp);
}
