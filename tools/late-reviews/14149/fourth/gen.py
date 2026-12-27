# throwaway generator (Python: vl has no file-writing loop handy here): choices of numbers at places with literal types
places = {
 "p1": ("1 | 2", 'print(v)'),
 "p2": ("1 | 2 | f64", 'print(if v is f64 { "f64" } else { "lit" }); print(v)'),
 "p3": ("1 | f64", 'print(if v is f64 { "f64" } else { "lit" }); print(v)'),
 "p4": ("0 | 1.5", 'print(v)'),
 "p5": ("i32 | 1.5", 'print(if v is i32 { "i32" } else { "lit" }); print(v)'),
 "p6": ("1 | i64", 'print(if v is i64 { "i64" } else { "lit" }); print(v)'),
 "p7": ("f32 | 1", 'print(if v is f32 { "f32" } else { "lit" }); print(v)'),
 "p8": ("1 | 2 | null", 'print(v ?? -1)'),
 "p9": ("i32 | f64", 'print(if v is i32 { "i32" } else { "f64" }); print(v)'),
 "pa": ("1.5 | 2.5", 'print(v)'),
 "pb": ('1 | "a"', 'print(if v is string { "s" } else { "n" }); print(v)'),
 "pc": ("1 | 2.5 | i64", 'print(if v is i64 { "i64" } else { "lit" }); print(v)'),
 "pd": ("i64 | f64", 'print(if v is i64 { "i64" } else { "f64" }); print(v)'),
 "pe": ("1 | 2 | f32 | f64", 'print(if v is f32 { "f32" } else if v is f64 { "f64" } else { "lit" }); print(v)'),
 "pf": ("u8 | 1.5 | 300", 'print(if v is u8 { "u8" } else { "lit" }); print(v)'),
}
choices = {
 "c1": "if c { 1 } else { 2 }",
 "c2": "if c { 1 } else { 2.5 }",
 "c3": "if c { 1 } else { 1.5 }",
 "c4": "if c { 1.5 } else { 2.5 }",
 "c5": "if c { 1 } else { xf }",
 "c6": "if c { 1 } else { xi }",
 "c7": "if c { 1 } else { xs }",
 "c8": "if c { 1 } else if d { 2 } else { 2.5 }",
 "c9": "if c { if d { 1 } else { 2 } } else { 1.5 }",
 "ca": "if c { 0 } else { 1.5 }",
 "cb": "if c { 1 } else { null }",
 "cc": "match n { 0 => 1, 1 => 2, _ => 2.5 }",
 "cd": "if c { 2 } else { xl }",
 "ce": "if c { 1 } else { 1.0 }",
 "cf": "if c { 300 } else { 1.5 }",
 "cg": "if c { xi } else { 2.5 }",
 "ch": "(if c { 1 } else { 2 }) + (if d { 0 } else { 0.5 })",
 "ci": 'if c { 1 } else { "a" }',
}
forms = {
 "f1": lambda P, C, S: f"function go(c: boolean, d: boolean, n: i32) {{\n  const v: {P} = {C}\n  {S}\n}}",
 "f2": lambda P, C, S: f"function r(c: boolean, d: boolean, n: i32): {P} {{ return {C} }}\nfunction go(c: boolean, d: boolean, n: i32) {{\n  const v = r(c, d, n)\n  {S}\n}}",
 "f3": lambda P, C, S: f"function take(v: {P}) {{\n  {S}\n}}\nfunction go(c: boolean, d: boolean, n: i32) {{ take({C}) }}",
 "f4": lambda P, C, S: f"function go(c: boolean, d: boolean, n: i32) {{\n  const xs: ({P})[] = [{C}]\n  const v = xs[0]\n  {S}\n}}",
 "f5": lambda P, C, S: f"type R = {{ f: {P} }}\nfunction go(c: boolean, d: boolean, n: i32) {{\n  const r: R = {{ f: {C} }}\n  const v = r.f\n  {S}\n}}",
 "f6": lambda P, C, S: f"function go(c: boolean, d: boolean, n: i32) {{\n  let v: {P} = {C}\n  v = {C}\n  {S}\n}}",
}
head = "const xf: f64 = 7.25\nconst xi: i32 = 7\nconst xs: f32 = 0.5\nconst xl: i64 = 9\n"
tail = "\ngo(true, true, 0); go(true, false, 1); go(false, true, 1); go(false, false, 2)\n"
n = 0
for pk, (P, S) in places.items():
    for ck, C in choices.items():
        for fk, F in forms.items():
            open(f"{pk}{ck}{fk}.vl", "w").write(head + F(P, C, S) + tail); n += 1
print(n)
