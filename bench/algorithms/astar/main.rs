// A* shortest paths on a 4-connected grid with random walls. See main.vl for the shape.
// The open set is std's BinaryHeap; keys are unique, so its pop order matches the
// hand-written heaps of the other versions.
use std::cmp::Reverse;
use std::collections::BinaryHeap;

const W: i32 = 512;
const H: i32 = 512;
const Q: i32 = 600;

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

fn main() {
    let mut rng = Rng(42);
    let n = W * H;
    let wall: Vec<bool> = (0..n).map(|_| rng.next() % 100 < 25).collect();
    let mut g = vec![0i32; n as usize];
    let mut seen = vec![-1i32; n as usize];
    let mut done = vec![-1i32; n as usize];
    let mut heap: BinaryHeap<Reverse<i64>> = BinaryHeap::new();
    const DX: [i32; 4] = [1, -1, 0, 0];
    const DY: [i32; 4] = [0, 0, 1, -1];

    let mut total: i64 = 0;
    let mut unreachable = 0;
    let mut expanded: i64 = 0;
    for q in 0..Q {
        let mut s = rng.next() % n;
        while wall[s as usize] {
            s = rng.next() % n;
        }
        let mut t = rng.next() % n;
        while wall[t as usize] {
            t = rng.next() % n;
        }
        let (tx, ty) = (t % W, t / W);

        heap.clear();
        g[s as usize] = 0;
        seen[s as usize] = q;
        let h0 = (s % W - tx).abs() + (s / W - ty).abs();
        heap.push(Reverse(h0 as i64 * 4194304 + s as i64));
        let mut found = -1;
        while let Some(Reverse(k)) = heap.pop() {
            let c = (k % 4194304) as i32;
            let cu = c as usize;
            if done[cu] == q {
                continue;
            }
            done[cu] = q;
            expanded += 1;
            if c == t {
                found = g[cu];
                break;
            }
            let (cx, cy) = (c % W, c / W);
            for d in 0..4 {
                let (nx, ny) = (cx + DX[d], cy + DY[d]);
                if nx < 0 || nx >= W || ny < 0 || ny >= H {
                    continue;
                }
                let m = (ny * W + nx) as usize;
                if wall[m] || done[m] == q {
                    continue;
                }
                let ng = g[cu] + 1;
                if seen[m] != q || ng < g[m] {
                    seen[m] = q;
                    g[m] = ng;
                    let f = ng + (nx - tx).abs() + (ny - ty).abs();
                    heap.push(Reverse(f as i64 * 4194304 + m as i64));
                }
            }
        }
        if found < 0 {
            unreachable += 1;
        } else {
            total += found as i64;
        }
    }
    println!("{}", total);
    println!("{}", unreachable);
    println!("{}", expanded);
}
