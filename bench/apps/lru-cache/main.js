// A least-recently-used cache under a skewed key stream. See main.vl for the shape.
const CAP = 4_096;
const KEYS = 50_000;
const N = 8_000_000;
const MOD = 1_000_000_007;

let seed = 4242;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

class LruCache {
  constructor(capacity) {
    this.capacity = capacity;
    this.index = new Map();
    this.head = null;
    this.tail = null;
    this.evictions = 0;
  }

  #unlink(node) {
    if (node.prev) node.prev.next = node.next;
    else this.head = node.next;
    if (node.next) node.next.prev = node.prev;
    else this.tail = node.prev;
    node.prev = node.next = null;
  }

  #pushFront(node) {
    node.next = this.head;
    if (this.head) this.head.prev = node;
    else this.tail = node;
    this.head = node;
  }

  get(key) {
    const node = this.index.get(key);
    if (node === undefined) return undefined;
    if (node !== this.head) {
      this.#unlink(node);
      this.#pushFront(node);
    }
    return node.value;
  }

  set(key, value) {
    const node = this.index.get(key);
    if (node !== undefined) {
      node.value = value;
      this.#unlink(node);
      this.#pushFront(node);
      return;
    }
    if (this.index.size === this.capacity) {
      const old = this.tail;
      this.#unlink(old);
      this.index.delete(old.key);
      this.evictions++;
    }
    const fresh = { key, value, prev: null, next: null };
    this.index.set(key, fresh);
    this.#pushFront(fresh);
  }

  *keys() {
    for (let node = this.head; node; node = node.next) yield node.key;
  }
}

function main() {
  const cache = new LruCache(CAP);
  let hits = 0;
  let misses = 0;
  let check = 0;
  for (let op = 0; op < N; op++) {
    const outer = 1 + (rand() % KEYS);
    const key = rand() % (1 + (rand() % outer));
    if (rand() % 10 === 9) {
      cache.set(key, op);
      continue;
    }
    let v = cache.get(key);
    if (v === undefined) {
      misses++;
      v = key * 7 + (op % 1000);
      cache.set(key, v);
    } else {
      hits++;
    }
    check = (check * 31 + v) % MOD;
  }

  let order = 0;
  for (const key of cache.keys()) order = (order * 31 + key) % MOD;
  console.log([hits, misses, cache.evictions, cache.index.size, check, order].join("\n"));
}
main();
