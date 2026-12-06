// record-sort — see main.vl. Idiomatic Rust: a Vec of structs and the stable
// `sort_by` with a comparator closure.
struct Rec {
    id: i32,
    name: String,
    v: f64,
}

fn main() {
    const N: i32 = 10_000;
    const ROUNDS: i32 = 400;
    let mut total = 0.0f64;
    let mut first_ids: i64 = 0;
    for _ in 0..ROUNDS {
        let mut a: Vec<Rec> = Vec::new();
        for i in 0..N {
            a.push(Rec { id: i, name: "x".to_string(), v: i as f64 });
        }
        a.sort_by(|x, y| (y.id & 1023).cmp(&(x.id & 1023)));
        let mut s = 0.0f64;
        let mut w = 1.0f64;
        for rec in &a {
            if rec.name == "x" {
                s += rec.v * w;
            }
            w += 1.0;
        }
        total += s;
        first_ids += a[0].id as i64 + a[(N - 1) as usize].id as i64;
    }
    println!("{}", first_ids);
    println!("{}", total);
}
