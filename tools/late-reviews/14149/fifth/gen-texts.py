# throwaway generator (Python: vl has no file-writing loop handy here): choices of numbers at places with literal types
places = {
 "q1": ('"a" | "b"', 'print(v)'),
 "q2": ('"a" | "b" | i32', 'print(if v is i32 { "i32" } else { "txt" }); print(v)'),
 "q3": ('"a" | 1 | f64', 'print(if v is f64 { "f64" } else if v is string { "txt" } else { "lit" }); print(v)'),
 "q4": ('string | 1 | 2', 'print(if v is string { "str" } else { "lit" }); print(v)'),
 "q5": ('"a" | "b" | null', 'print(v ?? "nil")'),
 "q6": ('"a" | f32 | 1', 'print(if v is f32 { "f32" } else if v is string { "txt" } else { "lit" }); print(v)'),
 "q7": ('"a" | "b" | 1 | 2 | f64 | null', 'print(if v is f64 { "f64" } else if v is string { "txt" } else if v == null { "nil" } else { "lit" })'),
 "q8": ('string | f64', 'print(if v is f64 { "f64" } else { "str" }); print(v)'),
 "q9": ('"a" | i64 | 1', 'print(if v is i64 { "i64" } else if v is string { "txt" } else { "lit" }); print(v)'),
}
choices = {
 "d1": 'if c { "a" } else { "b" }',
 "d2": 'if c { "a" } else { 1 }',
 "d3": 'if c { "a" } else { 2.5 }',
 "d4": 'if c { "a" } else { st }',
 "d5": 'if c { "a" } else if d { 1 } else { 2.5 }',
 "d6": 'if c { 1 } else if d { "a" } else { 2 }',
 "d7": 'if c { "a" } else { null }',
 "d8": 'match n { 0 => "a", 1 => "b", _ => 1 }',
 "d9": 'match n { 0 => "a", 1 => 1, _ => xf }',
 "da": 'if c { "a" } else { xi }',
 "db": 'if c { if d { "a" } else { "b" } } else { 1 }',
 "dc": 'if c { if d { 1 } else { 2 } } else { "a" }',
 "dd": 'if c { xs } else if d { 1 } else { "a" }',
 "de": 'if c { "a" } else { "a" + "" }',
 "df": '(if c { "a" } else { null }) ?? (if d { 1 } else { "b" })',
 "dg": 'if c { 1 } else { xl }',
}
forms = {
 "f1": lambda P, C, S: f"function go(c: boolean, d: boolean, n: i32) {{\n  const v: {P} = {C}\n  {S}\n}}",
 "f2": lambda P, C, S: f"function r(c: boolean, d: boolean, n: i32): {P} {{ return {C} }}\nfunction go(c: boolean, d: boolean, n: i32) {{\n  const v = r(c, d, n)\n  {S}\n}}",
 "f3": lambda P, C, S: f"function take(v: {P}) {{\n  {S}\n}}\nfunction go(c: boolean, d: boolean, n: i32) {{ take({C}) }}",
 "f4": lambda P, C, S: f"function go(c: boolean, d: boolean, n: i32) {{\n  const xs: ({P})[] = [{C}]\n  const v = xs[0]\n  {S}\n}}",
 "f5": lambda P, C, S: f"type R = {{ f: {P} }}\nfunction go(c: boolean, d: boolean, n: i32) {{\n  const r: R = {{ f: {C} }}\n  const v = r.f\n  {S}\n}}",
 "f6": lambda P, C, S: f"function go(c: boolean, d: boolean, n: i32) {{\n  let v: {P} = {C}\n  v = {C}\n  {S}\n}}",
}
head = "const st: string = \"zz\"\nconst xf: f64 = 7.25\nconst xi: i32 = 7\nconst xs: f32 = 0.5\nconst xl: i64 = 9\n"
tail = "\ngo(true, true, 0); go(true, false, 1); go(false, true, 1); go(false, false, 2)\n"
n = 0
for pk, (P, S) in places.items():
    for ck, C in choices.items():
        for fk, F in forms.items():
            open(f"{pk}{ck}{fk}.vl", "w").write(head + F(P, C, S) + tail); n += 1
print(n)
