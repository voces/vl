// Record-keyed map. Same skeleton as ../map-i32 with a two-field struct key.
//
// Idiomatic Rust: std `HashMap` over a `#[derive(Hash, Eq)]` struct, DEFAULT hasher (SipHash-1-3).
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
struct Key {
    x: i32,
    y: i32,
}

fn main() {
    let n: i32 = 100_000;
    let r = 20;
    let total = 2 * n;

    let mut probe: Vec<Key> = Vec::new();
    for i in 0..n {
        probe.push(Key { x: i % 400, y: i / 400 });
    }
    for i in 0..n {
        probe.push(Key { x: i % 400, y: i / 400 + 1000 });
    }

    let mut m: HashMap<Key, i32> = HashMap::new();
    for i in 0..n {
        m.insert(Key { x: i % 400, y: i / 400 }, i * 3 + 1);
    }

    let mut hits: i64 = 0;
    let mut misses: i64 = 0;
    for _ in 0..r {
        for i in 0..total {
            let v = m.get(&probe[i as usize]).copied().unwrap_or(-1);
            if v == -1 {
                misses += 1;
            } else {
                hits += v as i64;
            }
        }
    }

    let mut iter: i64 = 0;
    for v in m.values() {
        iter += *v as i64;
    }

    println!("{}", m.len());
    println!("{}", hits);
    println!("{}", misses);
    println!("{}", iter);
}
