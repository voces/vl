// An in-memory key-value store with publish/subscribe. See main.vl for the shape.
// Keys and values are shared `Rc<str>`, as the garbage-collected versions share their strings.
use std::collections::HashMap;
use std::rc::Rc;

const K: i32 = 50_000;
const C: i32 = 256;
const P: i32 = 1_000;
const N: i32 = 3_000_000;

struct Msg {
    #[allow(dead_code)]
    key: Rc<str>,
    value: Option<Rc<str>>,
}

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

fn main() {
    let mut rng = Rng(7);
    let keys: Vec<Rc<str>> = (0..K).map(|i| Rc::from(format!("user:{}", i))).collect();
    let chans: Vec<Rc<str>> = (0..C).map(|i| Rc::from(format!("chan:{}", i))).collect();
    let pool: Vec<Rc<str>> = (0..64).map(|i| Rc::from(format!("value-{}", i * 7919))).collect();

    let mut store: HashMap<Rc<str>, Rc<str>> = HashMap::new();
    let mut subs: HashMap<Rc<str>, Vec<i32>> = HashMap::new();
    for c in &chans {
        subs.insert(c.clone(), Vec::new());
    }
    let mut inbox: Vec<Vec<Rc<Msg>>> = Vec::new();
    for p in 0..P {
        inbox.push(Vec::new());
        for _ in 0..4 {
            let list = subs.get_mut(&chans[(rng.next() % C) as usize]).unwrap();
            if !list.contains(&p) {
                list.push(p);
            }
        }
    }

    let mut hits = 0;
    let mut misses = 0;
    let mut bytes: i64 = 0;
    let mut delivered: i64 = 0;
    for op in 0..N {
        let r = rng.next() % 100;
        let k = rng.next() % K;
        let key = &keys[k as usize];
        let chan = &chans[(k % C) as usize];
        if r < 55 {
            match store.get(key) {
                None => misses += 1,
                Some(v) => {
                    hits += 1;
                    bytes += v.len() as i64;
                }
            }
        } else if r < 85 {
            let v = pool[(rng.next() % 64) as usize].clone();
            store.insert(key.clone(), v.clone());
            let msg = Rc::new(Msg { key: key.clone(), value: Some(v) });
            for &p in &subs[chan] {
                inbox[p as usize].push(msg.clone());
            }
        } else if r < 90 {
            if store.remove(key).is_some() {
                let msg = Rc::new(Msg { key: key.clone(), value: None });
                for &p in &subs[chan] {
                    inbox[p as usize].push(msg.clone());
                }
            }
        } else {
            let list = subs.get_mut(chan).unwrap();
            if r < 95 {
                let p = rng.next() % P;
                if !list.contains(&p) {
                    list.push(p);
                }
            } else if !list.is_empty() {
                let at = (rng.next() % list.len() as i32) as usize;
                list.swap_remove(at);
            }
        }
        if op % 1000 == 999 {
            for b in inbox.iter_mut() {
                for m in b.iter() {
                    delivered += 1;
                    if let Some(v) = &m.value {
                        bytes += v.len() as i64;
                    }
                }
                b.clear();
            }
        }
    }

    let live: usize = chans.iter().map(|c| subs[c].len()).sum();
    println!("{}", store.len());
    println!("{}", hits);
    println!("{}", misses);
    println!("{}", bytes);
    println!("{}", delivered);
    println!("{}", live);
}
