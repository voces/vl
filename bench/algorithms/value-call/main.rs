// value-call — see main.vl. Plain `fn` pointers, as dispatch-table uses: a Box<dyn Fn> would add a
// vtable the other runtimes do not have. Phase 4's two signatures are two pointers picked together.

struct H {
    f: fn(i32) -> i32,
}

fn inc(x: i32) -> i32 { (x + 1) & 15 }
fn dbl(x: i32) -> i32 { (x * 2) & 15 }

fn twice_i(x: i32) -> i32 { x + x }
fn thrice_i(x: i32) -> i32 { x + x + x }
fn twice_f(x: f64) -> f64 { x + x }
fn thrice_f(x: f64) -> f64 { x + x + x }

#[inline(never)]
fn via_param(f: fn(i32) -> i32, n: i32) -> i32 {
    let mut acc = 0;
    let mut i = 0;
    while i < n {
        acc = (acc + f(i)) & 1048575;
        i += 1;
    }
    acc
}

#[inline(never)]
fn via_field(h: &H, n: i32) -> i32 {
    let mut acc = 0;
    let mut i = 0;
    while i < n {
        acc = (acc + (h.f)(i)) & 1048575;
        i += 1;
    }
    acc
}

fn pick(k: i32) -> (fn(i32) -> i32, fn(f64) -> f64) {
    if (k & 1) == 0 { (twice_i, twice_f) } else { (thrice_i, thrice_f) }
}

fn main() {
    let n: i32 = 50_000_000;
    let half = n / 2;

    println!("{}", (via_param(inc, half) + via_param(dbl, half)) & 1048575);

    let ops: [fn(i32) -> i32; 2] = [inc, dbl];
    println!("{}", (via_param(ops[0], half) + via_param(ops[1], half)) & 1048575);

    let hs = [H { f: inc }, H { f: dbl }];
    println!("{}", (via_field(&hs[0], half) + via_field(&hs[1], half)) & 1048575);

    let fs: [fn(i32) -> i32; 2] = [inc, dbl];
    let mut a3 = 0;
    let mut i3 = 0;
    while i3 < n {
        a3 = (a3 + fs[(i3 & 1) as usize](i3)) & 1048575;
        i3 += 1;
    }
    println!("{}", a3);

    let mut a4 = 0;
    let mut f4 = 0.0f64;
    let mut r = 0;
    while r < 4 {
        let (gi, gf) = pick(r);
        let mut i = 0;
        while i < n / 4 {
            a4 = (a4 + gi(i & 15)) & 1048575;
            f4 += gf(0.5);
            i += 1;
        }
        r += 1;
    }
    println!("{}", a4);
    println!("{}", f4);
}
