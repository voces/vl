// A raycasting first-person shooter played by bots. See main.vl for the shape.
const N: usize = 32;
const BOTS: usize = 8;
const FRAMES: i32 = 60_000;
const COLS: usize = 96;
const TURN_COS: f64 = 0.9986295347545738;
const TURN_SIN: f64 = 0.05233595624294383;

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

struct Bot {
    x: f64,
    y: f64,
    dx: f64,
    dy: f64,
    hp: i32,
    team: usize,
    cooldown: i32,
}

struct Map(Vec<bool>);

impl Map {
    fn wall(&self, x: i32, y: i32) -> bool {
        self.0[y as usize * N + x as usize]
    }

    /// The distance along (rx, ry) from (px, py) to the first wall, in units of the ray's length.
    fn cast(&self, px: f64, py: f64, rx: f64, ry: f64) -> f64 {
        let (mut mx, mut my) = (px as i32, py as i32);
        let ddx = if rx == 0.0 { 1.0e30 } else { (1.0 / rx).abs() };
        let ddy = if ry == 0.0 { 1.0e30 } else { (1.0 / ry).abs() };
        let (sx, mut side_x) = if rx < 0.0 { (-1, (px - mx as f64) * ddx) } else { (1, (mx as f64 + 1.0 - px) * ddx) };
        let (sy, mut side_y) = if ry < 0.0 { (-1, (py - my as f64) * ddy) } else { (1, (my as f64 + 1.0 - py) * ddy) };
        loop {
            if side_x < side_y {
                side_x += ddx;
                mx += sx;
                if self.wall(mx, my) {
                    return side_x - ddx;
                }
            } else {
                side_y += ddy;
                my += sy;
                if self.wall(mx, my) {
                    return side_y - ddy;
                }
            }
        }
    }

    fn spawn(&self, rng: &mut Rng, b: &mut Bot) {
        let mut at = (rng.next() % (N * N) as i32) as usize;
        while self.0[at] {
            at = (rng.next() % (N * N) as i32) as usize;
        }
        b.x = (at % N) as f64 + 0.5;
        b.y = (at / N) as f64 + 0.5;
        b.hp = 100;
    }
}

fn main() {
    let mut rng = Rng(4242);
    let map = Map(
        (0..N * N)
            .map(|i| {
                let (x, y) = (i % N, i / N);
                let border = x == 0 || y == 0 || x == N - 1 || y == N - 1;
                border || rng.next() % 100 < 12
            })
            .collect(),
    );
    let mut bots: Vec<Bot> = (0..BOTS)
        .map(|i| {
            let mut b = Bot { x: 0.0, y: 0.0, dx: 1.0, dy: 0.0, hp: 0, team: i % 2, cooldown: 0 };
            map.spawn(&mut rng, &mut b);
            b
        })
        .collect();

    let mut depth = [0.0f64; COLS];
    let mut kills = [0; 2];
    let (mut shots, mut hits) = (0, 0);
    let mut depth_sum = 0.0;

    for _ in 0..FRAMES {
        for i in 0..BOTS {
            let b = &bots[i];
            let (plane_x, plane_y) = (-b.dy * 0.66, b.dx * 0.66);
            for (c, d) in depth.iter_mut().enumerate() {
                let cam = 2.0 * c as f64 / COLS as f64 - 1.0;
                *d = map.cast(b.x, b.y, b.dx + plane_x * cam, b.dy + plane_y * cam);
            }
            depth_sum += depth.iter().sum::<f64>();

            let mut target: Option<usize> = None;
            let mut tdist = 1.0e30;
            for (j, e) in bots.iter().enumerate() {
                if e.team == b.team {
                    continue;
                }
                let (ex, ey) = (e.x - b.x, e.y - b.y);
                let dist = (ex * ex + ey * ey).sqrt();
                if dist < tdist && map.cast(b.x, b.y, ex / dist, ey / dist) > dist {
                    tdist = dist;
                    target = Some(j);
                }
            }

            let (tpos, team) = (target.map(|j| (bots[j].x, bots[j].y)), b.team);
            let b = &mut bots[i];
            if b.cooldown > 0 {
                b.cooldown -= 1;
            }
            let mut killed = None;
            if let (Some(j), Some((ex, ey))) = (target, tpos) {
                let (tx, ty) = ((ex - b.x) / tdist, (ey - b.y) / tdist);
                if b.dx * tx + b.dy * ty < 0.999 {
                    let s = if b.dx * ty - b.dy * tx > 0.0 { TURN_SIN } else { -TURN_SIN };
                    (b.dx, b.dy) = (b.dx * TURN_COS - b.dy * s, b.dx * s + b.dy * TURN_COS);
                }
                if b.dx * tx + b.dy * ty > 0.995 && b.cooldown == 0 {
                    shots += 1;
                    b.cooldown = 8;
                    if rng.next() % 100 < 60 {
                        hits += 1;
                        killed = Some(j);
                    }
                }
            }

            let speed = if target.is_some() && tdist < 4.0 { 0.0 } else { 0.05 };
            let (nx, ny) = (b.x + b.dx * speed, b.y + b.dy * speed);
            let mut blocked = false;
            if !map.wall(nx as i32, b.y as i32) {
                b.x = nx;
            } else {
                blocked = true;
            }
            if !map.wall(b.x as i32, ny as i32) {
                b.y = ny;
            } else {
                blocked = true;
            }
            if blocked {
                (b.dx, b.dy) = (-b.dy, b.dx);
            }

            if let Some(j) = killed {
                let t = &mut bots[j];
                t.hp -= 25;
                if t.hp <= 0 {
                    kills[team] += 1;
                    map.spawn(&mut rng, t);
                }
            }
        }
    }

    let mut check: i64 = 0;
    for b in &bots {
        check = (check * 31 + (b.x * 256.0) as i64 * 65536 + (b.y * 256.0) as i64) % 1_000_000_007;
    }
    println!("{}\n{}\n{}\n{}", kills[0], kills[1], shots, hits);
    println!("{}", (depth_sum * 16.0) as i64);
    println!("{}", check);
}
