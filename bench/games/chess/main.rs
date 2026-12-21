// Two alpha-beta chess engines play each other. See main.vl for the shape.
const GAMES: i32 = 12;
const DEPTH: i32 = 3;
const MAX_PLIES: i32 = 120;
const OFF: i8 = 99;
const MATE: i32 = 100_000;

const VALUE: [i32; 7] = [0, 100, 320, 330, 500, 900, 0];
const KNIGHT: [i32; 8] = [-21, -19, -12, -8, 8, 12, 19, 21];
const DIAG: [i32; 4] = [-11, -9, 9, 11];
const ORTHO: [i32; 4] = [-10, -1, 1, 10];
const ALL: [i32; 8] = [-11, -10, -9, -1, 1, 9, 10, 11];

#[derive(Clone, Copy)]
struct Move {
    from: usize,
    to: usize,
    promo: bool,
}

struct Rng(i64);
impl Rng {
    fn next(&mut self) -> i32 {
        self.0 = (self.0 * 48271) % 2147483647;
        self.0 as i32
    }
}

struct Game {
    board: [i8; 120],
    kings: [usize; 2],
    nodes: i64,
}

impl Game {
    fn new() -> Game {
        let mut board = [OFF; 120];
        let back = [4, 2, 3, 5, 6, 3, 2, 4];
        for f in 0..8 {
            board[21 + f] = back[f];
            board[31 + f] = 1;
            for r in 2..6 {
                board[21 + r * 10 + f] = 0;
            }
            board[81 + f] = -1;
            board[91 + f] = -back[f];
        }
        Game { board, kings: [25, 95], nodes: 0 }
    }

    fn reset(&mut self) {
        let nodes = self.nodes;
        *self = Game::new();
        self.nodes = nodes;
    }

    fn at(&self, sq: usize, d: i32) -> usize {
        (sq as i32 + d) as usize
    }

    fn attacked(&self, sq: usize, by: i8) -> bool {
        let b = &self.board;
        let fwd = if by > 0 { -10 } else { 10 };
        if b[self.at(sq, fwd - 1)] == by || b[self.at(sq, fwd + 1)] == by {
            return true;
        }
        if KNIGHT.iter().any(|&d| b[self.at(sq, d)] == 2 * by) || ALL.iter().any(|&d| b[self.at(sq, d)] == 6 * by) {
            return true;
        }
        let ray = |d: i32, a: i8, q: i8| {
            let mut t = self.at(sq, d);
            while b[t] == 0 {
                t = self.at(t, d);
            }
            b[t] == a || b[t] == q
        };
        DIAG.iter().any(|&d| ray(d, 3 * by, 5 * by)) || ORTHO.iter().any(|&d| ray(d, 4 * by, 5 * by))
    }

    fn slide(&self, out: &mut Vec<Move>, from: usize, side: i8, dirs: &[i32], far: bool) {
        for &d in dirs {
            let mut t = self.at(from, d);
            loop {
                let p = self.board[t];
                if p == OFF || p * side > 0 {
                    break;
                }
                out.push(Move { from, to: t, promo: false });
                if p != 0 || !far {
                    break;
                }
                t = self.at(t, d);
            }
        }
    }

    fn moves(&self, side: i8) -> Vec<Move> {
        let mut out = Vec::new();
        let b = &self.board;
        for sq in 21..99 {
            if b[sq] == OFF || b[sq] * side <= 0 {
                continue;
            }
            match b[sq] * side {
                1 => {
                    let fwd = 10 * side as i32;
                    let last = if side > 0 { sq >= 81 } else { sq < 39 };
                    let one = self.at(sq, fwd);
                    if b[one] == 0 {
                        out.push(Move { from: sq, to: one, promo: last });
                        let home = if side > 0 { sq < 39 } else { sq >= 81 };
                        let two = self.at(one, fwd);
                        if home && b[two] == 0 {
                            out.push(Move { from: sq, to: two, promo: false });
                        }
                    }
                    for t in [one - 1, one + 1] {
                        if b[t] != OFF && b[t] * side < 0 {
                            out.push(Move { from: sq, to: t, promo: last });
                        }
                    }
                }
                2 => self.slide(&mut out, sq, side, &KNIGHT, false),
                3 => self.slide(&mut out, sq, side, &DIAG, true),
                4 => self.slide(&mut out, sq, side, &ORTHO, true),
                5 => self.slide(&mut out, sq, side, &ALL, true),
                _ => self.slide(&mut out, sq, side, &ALL, false),
            }
        }
        out
    }

    fn make(&mut self, m: Move) -> i8 {
        let p = self.board[m.from];
        let taken = self.board[m.to];
        self.board[m.to] = if m.promo { 5 * p.signum() } else { p };
        self.board[m.from] = 0;
        match p {
            6 => self.kings[0] = m.to,
            -6 => self.kings[1] = m.to,
            _ => {}
        }
        taken
    }

    fn unmake(&mut self, m: Move, taken: i8) {
        let p = self.board[m.to];
        self.board[m.from] = if m.promo { p.signum() } else { p };
        self.board[m.to] = taken;
        match p {
            6 => self.kings[0] = m.from,
            -6 => self.kings[1] = m.from,
            _ => {}
        }
    }

    fn in_check(&self, side: i8) -> bool {
        self.attacked(self.kings[if side > 0 { 0 } else { 1 }], -side)
    }

    fn evaluate(&self, side: i8) -> i32 {
        let mut score = 0;
        for sq in 21..99 {
            let p = self.board[sq];
            if p == 0 || p == OFF {
                continue;
            }
            let kind = p.unsigned_abs() as usize;
            let (f, r) = (sq as i32 % 10 - 1, sq as i32 / 10 - 2);
            let v = VALUE[kind]
                + match kind {
                    2 | 3 => 4 * (f.min(7 - f) + r.min(7 - r)),
                    1 => 6 * if p > 0 { r - 1 } else { 6 - r },
                    _ => 0,
                };
            score += if p > 0 { v } else { -v };
        }
        score * side as i32
    }

    fn search(&mut self, side: i8, depth: i32, mut alpha: i32, beta: i32, ply: i32) -> i32 {
        self.nodes += 1;
        if depth == 0 {
            return self.evaluate(side);
        }
        let mut legal = 0;
        for m in self.moves(side) {
            let taken = self.make(m);
            if !self.in_check(side) {
                legal += 1;
                alpha = alpha.max(-self.search(-side, depth - 1, -beta, -alpha, ply + 1));
            }
            self.unmake(m, taken);
            if alpha >= beta {
                return alpha;
            }
        }
        if legal == 0 {
            return if self.in_check(side) { -MATE + ply } else { 0 };
        }
        alpha
    }

    fn legal_moves(&mut self, side: i8) -> Vec<Move> {
        let mut out = self.moves(side);
        out.retain(|&m| {
            let taken = self.make(m);
            let ok = !self.in_check(side);
            self.unmake(m, taken);
            ok
        });
        out
    }

    fn best_move(&mut self, side: i8) -> Move {
        let mut best = -MATE - 1;
        let mut pick = None;
        for m in self.legal_moves(side) {
            let taken = self.make(m);
            let s = -self.search(-side, DEPTH - 1, -MATE - 1, -best, 1);
            self.unmake(m, taken);
            if s > best {
                best = s;
                pick = Some(m);
            }
        }
        pick.unwrap()
    }
}

fn main() {
    let mut rng = Rng(31337);
    let mut g = Game::new();
    let mut results = [0; 3];
    let mut plies = 0;
    let mut check: i64 = 0;
    for _ in 0..GAMES {
        g.reset();
        let mut side: i8 = 1;
        let mut ply = 0;
        let mut outcome = 1;
        loop {
            let legal = g.legal_moves(side);
            if legal.is_empty() {
                outcome = if g.in_check(side) { (1 + side) as usize } else { 1 };
                break;
            }
            if ply >= MAX_PLIES {
                break;
            }
            let m = if ply < 4 { legal[(rng.next() % legal.len() as i32) as usize] } else { g.best_move(side) };
            g.make(m);
            side = -side;
            ply += 1;
        }
        results[outcome] += 1;
        plies += ply;
        for sq in 21..99 {
            check = (check * 31 + g.board[sq] as i64 + 7) % 1_000_000_007;
        }
    }
    println!("{}\n{}\n{}", results[0], results[1], results[2]);
    println!("{}", plies);
    println!("{}", g.nodes);
    println!("{}", check);
}
