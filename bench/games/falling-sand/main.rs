// A falling-sand cellular automaton. See main.vl for the shape.
const W: usize = 400;
const H: usize = 300;
const T: i32 = 4_000;

const EMPTY: u8 = 0;
const WALL: u8 = 1;
const SAND: u8 = 2;
const WATER: u8 = 3;

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

fn main() {
    let mut rng = Rng(2024);
    let mut grid = vec![EMPTY; W * H];
    let mut moved = vec![-1i32; W * H];
    for (i, c) in grid.iter_mut().enumerate() {
        let (x, y) = (i % W, i / W);
        if x == 0 || x == W - 1 || y == 0 || y == H - 1 {
            *c = WALL;
        }
    }
    for _ in 0..40 {
        let y = 40 + (rng.next() % (H as i32 - 80)) as usize;
        let x0 = 1 + (rng.next() % (W as i32 - 60)) as usize;
        let x1 = x0 + 20 + (rng.next() % 30) as usize;
        for x in x0..x1 {
            grid[y * W + x] = WALL;
        }
    }

    for tick in 0..T {
        for x in 60..80 {
            if grid[W + x] == EMPTY && rng.next() % 4 == 0 {
                grid[W + x] = SAND;
            }
        }
        for x in 320..340 {
            if grid[W + x] == EMPTY && rng.next() % 4 == 0 {
                grid[W + x] = WATER;
            }
        }
        for d in 1..4 {
            let at = (H - 2) * W + d * 100;
            grid[at] = EMPTY;
            grid[at + 1] = EMPTY;
        }

        let ltr = tick % 2 == 0;
        for y in (1..=H - 2).rev() {
            for k in 1..W - 1 {
                let x = if ltr { k } else { W - 1 - k };
                let i = y * W + x;
                let c = grid[i];
                if c < SAND || moved[i] == tick {
                    continue;
                }
                let below = i + W;
                let mut to: Option<usize> = None;
                if grid[below] == EMPTY || (c == SAND && grid[below] == WATER) {
                    to = Some(below);
                } else {
                    let (a, b) = if rng.next() % 2 == 0 { (below - 1, below + 1) } else { (below + 1, below - 1) };
                    let (sa, sb) = if a < below { (i - 1, i + 1) } else { (i + 1, i - 1) };
                    if grid[a] == EMPTY {
                        to = Some(a);
                    } else if grid[b] == EMPTY {
                        to = Some(b);
                    } else if c == WATER {
                        if grid[sa] == EMPTY {
                            to = Some(sa);
                        } else if grid[sb] == EMPTY {
                            to = Some(sb);
                        }
                    }
                }
                if let Some(to) = to {
                    grid[i] = grid[to];
                    grid[to] = c;
                    moved[to] = tick;
                }
            }
        }
    }

    let mut sand = 0;
    let mut water = 0;
    let mut check: i64 = 0;
    for &c in &grid {
        if c == SAND {
            sand += 1;
        }
        if c == WATER {
            water += 1;
        }
        check = (check * 4 + c as i64) % 1_000_000_007;
    }
    println!("{}", sand);
    println!("{}", water);
    println!("{}", check);
}
