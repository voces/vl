// LZ77 compression of generated text. See main.vl for the shape.
const ROUNDS: usize = 12;
const SIZE: usize = 1 << 20;
const VOCAB: i32 = 2_000;
const WINDOW: usize = 1 << 15;
const MIN_MATCH: usize = 3;
const MAX_MATCH: usize = 258;
const CHAIN: u32 = 24;
const HASH_BITS: u32 = 15;
const MOD: u64 = 1_000_000_007;

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

#[derive(Default)]
struct Stats {
    literals: u32,
    matches: u32,
}

fn corpus(rng: &mut Rng, size: usize) -> Vec<u8> {
    let words: Vec<Vec<u8>> = (0..VOCAB)
        .map(|_| {
            let len = 2 + rng.next() % 8;
            (0..len).map(|_| b'a' + (rng.next() % 26) as u8).collect()
        })
        .collect();
    let mut text = Vec::with_capacity(size);
    while text.len() < size {
        let word = &words[(rng.next() % (1 + rng.next() % VOCAB)) as usize];
        let take = word.len().min(size - text.len());
        text.extend_from_slice(&word[..take]);
        let sep = match rng.next() % 16 {
            0 => b'\n',
            1 => b',',
            _ => b' ',
        };
        if text.len() < size {
            text.push(sep);
        }
    }
    text
}

fn hash3(b: &[u8], i: usize) -> usize {
    ((b[i] as usize) << 10 ^ (b[i + 1] as usize) << 5 ^ b[i + 2] as usize) & ((1 << HASH_BITS) - 1)
}

struct Matcher<'a> {
    src: &'a [u8],
    head: Vec<i32>,
    prev: Vec<i32>,
}

impl Matcher<'_> {
    fn insert(&mut self, i: usize) {
        if i + 2 < self.src.len() {
            let h = hash3(self.src, i);
            self.prev[i] = self.head[h];
            self.head[h] = i as i32;
        }
    }

    /// The longest earlier match for the bytes at `i`, as (length, distance).
    fn longest(&self, i: usize) -> (usize, usize) {
        let src = self.src;
        let mut best = (0, 0);
        if i + 2 >= src.len() {
            return best;
        }
        let limit = (src.len() - i).min(MAX_MATCH);
        let mut cand = self.head[hash3(src, i)];
        for _ in 0..CHAIN {
            if cand < 0 || i - cand as usize > WINDOW {
                break;
            }
            let c = cand as usize;
            let len = src[c..]
                .iter()
                .zip(&src[i..i + limit])
                .take_while(|(a, b)| a == b)
                .count();
            if len > best.0 {
                best = (len, i - c);
                if len == limit {
                    break;
                }
            }
            cand = self.prev[c];
        }
        best
    }
}

fn compress(src: &[u8], stats: &mut Stats) -> Vec<u8> {
    let mut m = Matcher {
        src,
        head: vec![-1; 1 << HASH_BITS],
        prev: vec![-1; src.len()],
    };
    let mut out = Vec::with_capacity(src.len());
    let mut flag_at = 0;
    let mut i = 0;
    let mut tokens = 0;
    while i < src.len() {
        if tokens % 8 == 0 {
            flag_at = out.len();
            out.push(0u8);
        }
        let (len, dist) = m.longest(i);
        if len >= MIN_MATCH {
            out[flag_at] |= 1 << (tokens % 8);
            let d = dist - 1;
            out.extend_from_slice(&[(d >> 8) as u8, d as u8, (len - MIN_MATCH) as u8]);
            stats.matches += 1;
            for j in i..i + len {
                m.insert(j);
            }
            i += len;
        } else {
            out.push(src[i]);
            stats.literals += 1;
            m.insert(i);
            i += 1;
        }
        tokens += 1;
    }
    out
}

fn decompress(packed: &[u8], size: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(size);
    let mut p = 0;
    while p < packed.len() {
        let flags = packed[p];
        p += 1;
        for bit in 0..8 {
            if p >= packed.len() {
                break;
            }
            if flags >> bit & 1 == 0 {
                out.push(packed[p]);
                p += 1;
            } else {
                let dist = ((packed[p] as usize) << 8 | packed[p + 1] as usize) + 1;
                let len = packed[p + 2] as usize + MIN_MATCH;
                p += 3;
                let start = out.len() - dist;
                for k in 0..len {
                    out.push(out[start + k]);
                }
            }
        }
    }
    out
}

fn adler32(b: &[u8]) -> u64 {
    let (lo, hi) = b.iter().fold((1u64, 0u64), |(lo, hi), &c| {
        let lo = (lo + c as u64) % 65521;
        (lo, (hi + lo) % 65521)
    });
    hi * 65536 + lo
}

fn main() {
    let mut rng = Rng(1977);
    let mut stats = Stats::default();
    let (mut input, mut packed_bytes, mut intact, mut check) = (0, 0, 0, 0u64);
    for _ in 0..ROUNDS {
        let text = corpus(&mut rng, SIZE);
        let packed = compress(&text, &mut stats);
        if decompress(&packed, text.len()) == text {
            intact += 1;
        }
        input += text.len();
        packed_bytes += packed.len();
        check = (check * 31 + adler32(&packed)) % MOD;
    }
    println!(
        "{input}\n{packed_bytes}\n{}\n{}\n{intact}\n{check}",
        stats.literals, stats.matches
    );
}
