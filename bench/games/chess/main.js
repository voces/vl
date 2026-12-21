// Two alpha-beta chess engines play each other. See main.vl for the shape.
const GAMES = 12;
const DEPTH = 3;
const MAX_PLIES = 120;
const OFF = 99;
const MATE = 100_000;

const VALUE = [0, 100, 320, 330, 500, 900, 0];
const KNIGHT = [-21, -19, -12, -8, 8, 12, 19, 21];
const DIAG = [-11, -9, 9, 11];
const ORTHO = [-10, -1, 1, 10];
const ALL = [-11, -10, -9, -1, 1, 9, 10, 11];

let seed = 31337;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

class Game {
  constructor() {
    this.board = new Int8Array(120).fill(OFF);
    const back = [4, 2, 3, 5, 6, 3, 2, 4];
    for (let f = 0; f < 8; f++) {
      this.board[21 + f] = back[f];
      this.board[31 + f] = 1;
      for (let r = 2; r < 6; r++) this.board[21 + r * 10 + f] = 0;
      this.board[81 + f] = -1;
      this.board[91 + f] = -back[f];
    }
    this.kings = [25, 95];
  }

  attacked(sq, by) {
    const b = this.board;
    const fwd = by > 0 ? -10 : 10;
    if (b[sq + fwd - 1] === by || b[sq + fwd + 1] === by) return true;
    if (KNIGHT.some((d) => b[sq + d] === 2 * by)) return true;
    if (ALL.some((d) => b[sq + d] === 6 * by)) return true;
    const ray = (d, a, q) => {
      let t = sq + d;
      while (b[t] === 0) t += d;
      return b[t] === a || b[t] === q;
    };
    return DIAG.some((d) => ray(d, 3 * by, 5 * by)) || ORTHO.some((d) => ray(d, 4 * by, 5 * by));
  }

  slide(out, from, side, dirs, far) {
    for (const d of dirs) {
      for (let t = from + d; ; t += d) {
        const p = this.board[t];
        if (p === OFF || p * side > 0) break;
        out.push({ from, to: t, promo: false });
        if (p !== 0 || !far) break;
      }
    }
  }

  moves(side) {
    const out = [];
    const b = this.board;
    for (let sq = 21; sq < 99; sq++) {
      const p = b[sq] * side;
      if (p <= 0 || p === OFF) continue;
      switch (p) {
        case 1: {
          const fwd = 10 * side;
          const last = side > 0 ? sq >= 81 : sq < 39;
          if (b[sq + fwd] === 0) {
            out.push({ from: sq, to: sq + fwd, promo: last });
            const home = side > 0 ? sq < 39 : sq >= 81;
            if (home && b[sq + 2 * fwd] === 0) out.push({ from: sq, to: sq + 2 * fwd, promo: false });
          }
          for (const t of [sq + fwd - 1, sq + fwd + 1]) {
            if (b[t] !== OFF && b[t] * side < 0) out.push({ from: sq, to: t, promo: last });
          }
          break;
        }
        case 2: this.slide(out, sq, side, KNIGHT, false); break;
        case 3: this.slide(out, sq, side, DIAG, true); break;
        case 4: this.slide(out, sq, side, ORTHO, true); break;
        case 5: this.slide(out, sq, side, ALL, true); break;
        default: this.slide(out, sq, side, ALL, false);
      }
    }
    return out;
  }

  make(m) {
    const b = this.board;
    const p = b[m.from];
    const taken = b[m.to];
    b[m.to] = m.promo ? 5 * Math.sign(p) : p;
    b[m.from] = 0;
    if (p === 6) this.kings[0] = m.to;
    if (p === -6) this.kings[1] = m.to;
    return taken;
  }

  unmake(m, taken) {
    const b = this.board;
    const p = b[m.to];
    b[m.from] = m.promo ? Math.sign(p) : p;
    b[m.to] = taken;
    if (p === 6) this.kings[0] = m.from;
    if (p === -6) this.kings[1] = m.from;
  }

  inCheck(side) {
    return this.attacked(this.kings[side > 0 ? 0 : 1], -side);
  }

  evaluate(side) {
    let score = 0;
    for (let sq = 21; sq < 99; sq++) {
      const p = this.board[sq];
      if (p === 0 || p === OFF) continue;
      const kind = Math.abs(p);
      const f = (sq % 10) - 1;
      const r = Math.trunc(sq / 10) - 2;
      let v = VALUE[kind];
      if (kind === 2 || kind === 3) v += 4 * (Math.min(f, 7 - f) + Math.min(r, 7 - r));
      else if (kind === 1) v += 6 * (p > 0 ? r - 1 : 6 - r);
      score += p > 0 ? v : -v;
    }
    return score * side;
  }

  search(side, depth, alpha, beta, ply) {
    nodes++;
    if (depth === 0) return this.evaluate(side);
    let legal = 0;
    for (const m of this.moves(side)) {
      const taken = this.make(m);
      if (!this.inCheck(side)) {
        legal++;
        alpha = Math.max(alpha, -this.search(-side, depth - 1, -beta, -alpha, ply + 1));
      }
      this.unmake(m, taken);
      if (alpha >= beta) return alpha;
    }
    if (legal === 0) return this.inCheck(side) ? -MATE + ply : 0;
    return alpha;
  }

  legalMoves(side) {
    return this.moves(side).filter((m) => {
      const taken = this.make(m);
      const ok = !this.inCheck(side);
      this.unmake(m, taken);
      return ok;
    });
  }

  bestMove(side) {
    let best = -MATE - 1;
    let pick = null;
    for (const m of this.legalMoves(side)) {
      const taken = this.make(m);
      const s = -this.search(-side, DEPTH - 1, -MATE - 1, -best, 1);
      this.unmake(m, taken);
      if (s > best) {
        best = s;
        pick = m;
      }
    }
    return pick;
  }
}

let nodes = 0;

function main() {
  const results = [0, 0, 0];
  let plies = 0;
  let check = 0;
  for (let game = 0; game < GAMES; game++) {
    const g = new Game();
    let side = 1;
    let ply = 0;
    let outcome = 1;
    for (;;) {
      const legal = g.legalMoves(side);
      if (legal.length === 0) {
        outcome = g.inCheck(side) ? 1 + side : 1;
        break;
      }
      if (ply >= MAX_PLIES) break;
      const m = ply < 4 ? legal[rand() % legal.length] : g.bestMove(side);
      g.make(m);
      side = -side;
      ply++;
    }
    results[outcome]++;
    plies += ply;
    for (let sq = 21; sq < 99; sq++) check = (check * 31 + g.board[sq] + 7) % 1_000_000_007;
  }
  console.log(results[0]);
  console.log(results[1]);
  console.log(results[2]);
  console.log(plies);
  console.log(nodes);
  console.log(check);
}
main();
