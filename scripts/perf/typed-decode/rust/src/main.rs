use serde::Deserialize;
use std::time::Instant;

#[derive(Deserialize)]
#[allow(dead_code)]
struct Rec { id: i32, name: String, note: Option<String>, score: f64 }

fn main() {
    let doc = r#"{"id": 42, "name": "alice", "score": 3.5, "note": null}"#;
    let n = 200_000u32;
    let mut sum = 0.0f64;
    for _ in 0..3 {
        let t0 = Instant::now();
        for _ in 0..n {
            let r: Rec = serde_json::from_str(std::hint::black_box(doc)).unwrap();
            sum += r.score + r.id as f64 + r.name.len() as f64;
        }
        let ns = t0.elapsed().as_nanos() as f64 / n as f64;
        println!("{} {:.0}", sum, ns);
    }
}
