// keyword-match — see main.vl
const WORDS: [&str; 20] = [
    "const", "x", "=", "value", "let", "if", "count", "return", "total", "while",
    "index", "fn", "else", "a1", "for", "items", "in", "match", "name", "result",
];

const LEN: usize = 400_000;
const PASSES: usize = 600;

fn build_input(n: usize) -> String {
    let mut s = String::new();
    let mut i = 0usize;
    while s.len() < n {
        let k = (i * 7 + (i / 3) * 13) % WORDS.len();
        s.push_str(WORDS[k]);
        s.push(' ');
        i += 1;
    }
    s.truncate(n);
    s
}

fn main() {
    let s = build_input(LEN);
    let b = s.as_bytes();
    let mut kw: i32 = 0;
    let mut idents: i32 = 0;
    let mut ident_len: i64 = 0;
    let mut last: &str = "";
    for r in 0..PASSES {
        let mut start = 0usize;
        for j in 0..=b.len() {
            if j == b.len() || b[j] == 32 {
                if j > start {
                    let w = &s[start..j];
                    if w == "const" || w == "let" || w == "if" || w == "else" || w == "while" {
                        kw += 1;
                    } else if w == "for" || w == "in" || w == "match" || w == "fn" {
                        kw += 1;
                    } else if w == "return" {
                        kw += 1;
                        if r == PASSES - 1 {
                            last = w;
                        }
                    } else {
                        idents += 1;
                        ident_len += (w.len() + w.as_bytes()[0] as usize) as i64;
                    }
                }
                start = j + 1;
            }
        }
    }
    println!("{}", kw);
    println!("{}", idents);
    println!("{}", ident_len);
    println!("{}", last);
}
