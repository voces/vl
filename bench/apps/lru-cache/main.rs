// A least-recently-used cache under a skewed key stream. See main.vl for the shape.
//
// The list lives in a slab: nodes sit in a Vec and link by index, and an evicted node's slot
// is reused by the insert that evicted it.
use std::collections::HashMap;

const CAP: usize = 4_096;
const KEYS: i32 = 50_000;
const N: i32 = 8_000_000;
const MOD: i64 = 1_000_000_007;
const NIL: usize = usize::MAX;

struct Node {
    key: i32,
    value: i32,
    prev: usize,
    next: usize,
}

struct LruCache {
    capacity: usize,
    index: HashMap<i32, usize>,
    nodes: Vec<Node>,
    head: usize,
    tail: usize,
    evictions: u32,
}

impl LruCache {
    fn new(capacity: usize) -> Self {
        LruCache {
            capacity,
            index: HashMap::with_capacity(capacity),
            nodes: Vec::with_capacity(capacity),
            head: NIL,
            tail: NIL,
            evictions: 0,
        }
    }

    fn unlink(&mut self, i: usize) {
        let (prev, next) = (self.nodes[i].prev, self.nodes[i].next);
        if prev == NIL {
            self.head = next
        } else {
            self.nodes[prev].next = next
        }
        if next == NIL {
            self.tail = prev
        } else {
            self.nodes[next].prev = prev
        }
    }

    fn push_front(&mut self, i: usize) {
        self.nodes[i].prev = NIL;
        self.nodes[i].next = self.head;
        if self.head == NIL {
            self.tail = i
        } else {
            self.nodes[self.head].prev = i
        }
        self.head = i;
    }

    fn touch(&mut self, i: usize) {
        if self.head != i {
            self.unlink(i);
            self.push_front(i);
        }
    }

    fn get(&mut self, key: i32) -> Option<i32> {
        let i = *self.index.get(&key)?;
        self.touch(i);
        Some(self.nodes[i].value)
    }

    fn put(&mut self, key: i32, value: i32) {
        if let Some(&i) = self.index.get(&key) {
            self.nodes[i].value = value;
            self.touch(i);
            return;
        }
        let i = if self.nodes.len() < self.capacity {
            self.nodes.push(Node {
                key,
                value,
                prev: NIL,
                next: NIL,
            });
            self.nodes.len() - 1
        } else {
            let i = self.tail;
            self.unlink(i);
            self.index.remove(&self.nodes[i].key);
            self.evictions += 1;
            self.nodes[i].key = key;
            self.nodes[i].value = value;
            i
        };
        self.index.insert(key, i);
        self.push_front(i);
    }

    fn keys(&self) -> impl Iterator<Item = i32> + '_ {
        let mut i = self.head;
        std::iter::from_fn(move || {
            if i == NIL {
                return None;
            }
            let node = &self.nodes[i];
            i = node.next;
            Some(node.key)
        })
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
    let mut rng = Rng(4242);
    let mut cache = LruCache::new(CAP);
    let (mut hits, mut misses, mut check) = (0u32, 0u32, 0i64);
    for op in 0..N {
        let outer = 1 + rng.next() % KEYS;
        let key = rng.next() % (1 + rng.next() % outer);
        if rng.next() % 10 == 9 {
            cache.put(key, op);
            continue;
        }
        let v = match cache.get(key) {
            Some(v) => {
                hits += 1;
                v
            }
            None => {
                misses += 1;
                let v = key * 7 + op % 1000;
                cache.put(key, v);
                v
            }
        };
        check = (check * 31 + v as i64) % MOD;
    }
    let order = cache
        .keys()
        .fold(0i64, |acc, k| (acc * 31 + k as i64) % MOD);
    println!(
        "{hits}\n{misses}\n{}\n{}\n{check}\n{order}",
        cache.evictions,
        cache.index.len()
    );
}
