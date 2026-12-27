rm -rf /tmp/mm; mkdir -p /tmp/mm; i=0
while read -r t; do while read -r d; do i=$((i+1))
for k in a b; do [ $k = a ] && e="if xs != null { xs } else { $d }" || e="xs ?? $d"
printf 'type K = "aa" | "bb"\ntype S = { a: i32, b: string | null }\nfunction show<T>(x: T) {\n  if x is i32[] { print("i32[]") }\n  if x is i64[] { print("i64[]") }\n  if x is f64[] { print("f64[]") }\n  if x is boolean[] { print("boolean[]") }\n  if x is string[] { print("string[]") }\n  if x is K[] { print("K[]") }\n  if x is (i32 | null)[] { print("(i32 | null)[]") }\n  if x is i32[][] { print("i32[][]") }\n  if x is { a: i64 } { print("{ a: i64 }") }\n  if x is { v: string[] } { print("{ v: string[] }") }\n  if x is i32 { print("i32") }\n  if x is i64 { print("i64") }\n  if x is f64 { print("f64") }\n  if x is f32 { print("f32") }\n  if x is string { print("string") }\n  if x is boolean { print("boolean") }\n  if x is Map<string, i32> { print("Map<string, i32>") }\n  print("end")\n}\nfunction id<T>(x: T): T { return x }\nfunction f(xs: (%s) | null) { const r = %s; return r }\nconst z = f(null)\nshow(z)\nfunction g<T>(xs: T | null) { const r = %s; return r }\nshow(g<%s>(null))\n' "$t" "$e" "$e" "$t" > /tmp/mm/$i$k.vl; done; done <<'D'
[1]
[1.5]
["aa"]
[]
[[1]]
[{ a: 1 }]
{ a: 1 }
{ a: 1.5, b: "x" }
{ v: [] }
Map()
"aa"
"c"
1
2.5
true
id([2])
id(3)
D
done <<'T'
i32[]
i64[]
f64[]
boolean[]
string[]
K[]
(i32 | null)[]
(i32 | string)[]
S[]
i32[][]
S
{ a: i64 }
{ v: string[] }
K
i32
i64
f32
f64
string
i32 | string
readonly f64[]
Map<string, i32>
T
ls /tmp/mm | wc -l
