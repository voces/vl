// A bullet-hell boss fight played by a dodging bot. See main.vl for the shape.
const FRAMES: i32 = 30_000;
const W: f64 = 640.0;
const H: f64 = 480.0;
const COS: f64 = 0.9951847266721969;
const SIN: f64 = 0.0980171403295606;

struct Bullet {
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
}

fn main() {
    let mut dirs: Vec<(f64, f64)> = vec![(1.0, 0.0)];
    for i in 1..64 {
        let (x, y) = dirs[i - 1];
        dirs.push((x * COS - y * SIN, x * SIN + y * COS));
    }

    let mut bullets: Vec<Bullet> = Vec::new();
    let (mut boss_x, mut boss_v, boss_y) = (W * 0.5, 1.5, 60.0);
    let (mut px, mut py) = (W * 0.5, H - 40.0);
    let (mut hits, mut fired, mut peak, mut damage) = (0, 0, 0, 0);

    for frame in 0..FRAMES {
        boss_x += boss_v;
        if boss_x < 80.0 || boss_x > W - 80.0 {
            boss_v = -boss_v;
        }

        let mut fire = |(dx, dy): (f64, f64), speed: f64| {
            bullets.push(Bullet { x: boss_x, y: boss_y, vx: dx * speed, vy: dy * speed });
            fired += 1;
        };
        if frame % 4 == 0 {
            for k in 0..32 {
                fire(dirs[((2 * k + frame / 4) % 64) as usize], 2.0);
            }
        }
        for arm in [0, 32] {
            fire(dirs[((frame * 3 + arm) % 64) as usize], 3.0);
        }
        if frame % 20 == 0 {
            let (ax, ay) = (px - boss_x, py - boss_y);
            let len = (ax * ax + ay * ay).sqrt();
            let (ux, uy) = (ax / len, ay / len);
            for k in -2i32..=2 {
                let (rx, ry) = dirs[((k + 64) % 64) as usize];
                fire((ux * rx - uy * ry, ux * ry + uy * rx), 4.0);
            }
        }

        for b in bullets.iter_mut() {
            b.x += b.vx;
            b.y += b.vy;
        }
        bullets.retain(|b| b.x >= 0.0 && b.x <= W && b.y >= 0.0 && b.y <= H);
        peak = peak.max(bullets.len());

        let (mut best_x, mut best_y, mut best) = (px, py, f64::MAX);
        for my in -1..=1 {
            for mx in -1..=1 {
                let cx = px + mx as f64 * 3.0;
                let cy = py + my as f64 * 3.0;
                if cx < 8.0 || cx > W - 8.0 || cy < H * 0.5 || cy > H - 8.0 {
                    continue;
                }
                let home = cy - (H - 40.0);
                let chase = cx - boss_x;
                let mut danger = 0.0001 * home * home + 0.00002 * chase * chase;
                for b in &bullets {
                    let dx = b.x + 4.0 * b.vx - cx;
                    let dy = b.y + 4.0 * b.vy - cy;
                    let d2 = dx * dx + dy * dy;
                    if d2 < 2304.0 {
                        danger += 1.0 / (d2 + 16.0);
                    }
                }
                if danger < best {
                    (best, best_x, best_y) = (danger, cx, cy);
                }
            }
        }
        px = best_x;
        py = best_y;

        let before = bullets.len();
        bullets.retain(|b| {
            let (dx, dy) = (b.x - px, b.y - py);
            dx * dx + dy * dy >= 16.0
        });
        hits += before - bullets.len();
        let off = px - boss_x;
        if frame % 4 == 0 && off * off < 1600.0 {
            damage += 1;
        }
    }

    let mut check: i64 = 0;
    for b in &bullets {
        check = (check * 31 + (b.x * 16.0) as i64 * 8192 + (b.y * 16.0) as i64) % 1_000_000_007;
    }
    println!("{}\n{}\n{}\n{}\n{}", hits, fired, peak, damage, check);
}
