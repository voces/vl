# gen2.py: more uses, one identity function
import gen,os
U=['const r = { a: 1 }\nconst s = @(r)\nconst w: { a: f64 } = r\nw.a = 2.5\nprint(s.a)','const xs = []\nconst ys = @(xs)\nxs.push("a")\nprint(ys[0])','const xs = [1]\nconst ys = @(xs)\nconst zs: f64[] = xs\nprint(ys[0] + 0.5)','let n = null\nconst a = @(n)\nn = 5\nprint(a == null)','let v = 1\nconst a = @(v)\nv = 2\nprint(a)','const r = { a: null }\nconst s = @(r)\nr.a = 4\nprint(s.a ?? 0)',
'type R = { v: i32, n: R | null }\nconst r: R = { v: 1, n: null }\nr.n = r\nprint(@(r).v)\nprint(@(r.n)!.v)','function f(x: i32 | null) { return @(x) }\nprint(f(null) == null)\nprint(f(3) ?? 0)','function f(x) { return @(x) }\nconst a = [f(1), f(2)]\nconst b = [f("a")]\nprint(a[1])\nprint(b[0])','const u: i32 | string | null = "z"\nif u != null { const y = @(u)\n print(if y is string { y } else { "n" }) }','const a = { f: (x: i32) => x + 1 }\nprint(@(a).f(2))\nprint(@(a.f)(3))',
'const x = @(if t { 1 } else { 2 })\nprint(x)','const x = @(if t { 1 } else { "s" })\nprint(if x is i32 { x } else { 0 })','const x = @(if t { null } else { [1] })\nprint(x == null)','function g(): never { while true {} }\nfunction h(z: boolean): i32 { return if z { 1 } else { @(g()) } }\nprint(h(true))','const m = Map<string, i32>()\nm["a"] = 1\nprint(@(m["a"]) ?? 5)\nprint(@(m["b"]) ?? 5)','const b: i16[] = [-3]\nprint(@(b[0]))','const x: 1 | 2 | 3 = 2\nconst y: 1 | 2 | 3 = @(x)\nprint(y)',
'const l: (i32 | null)[] = [null, 4]\nfor e in l { print(@(e) ?? 9) }','const p = { a: [1, 2] }\nconst { a } = @(p)\na.push(1)\nprint(p.a.length)','let s = 0\nfor i in 0 until 5 { s += @(i) }\nprint(s)','const f = (x) => @(x)\nprint(f(1))\nprint(f("k"))','const k = @\nprint(k(3))\nprint(k("u"))','const c = [@, @]\nprint(c[0]("w"))\nprint(c[1](4))','const q = { g: @ }\nprint(q.g(1.5))','print([1, 2, 3].map(@)[1])','print([1, 2, 3].map((x) => @(x) * 2)[2])','function ap(f, x) { return f(x) }\nprint(ap(@, 5))\nprint(ap(@, "p"))','const x: i64 = @(5)\nprint(x)','const x: i64 | string = @(5)\nprint(if x is string { 0 } else { 1 })','const x: i32 | string = @("a")\nprint(x is string)','const g: (i32) => i32 = @\nprint(g(6))',
'const big = { a: 1, b: 2.5, c: "x", d: [1], e: null, f: true }\nconst y = @(big)\nprint(y.b)\nprint(y.c)\nprint(y.d.length)\nprint(y.f)','print(@("a") + @("b"))','print(@(1) == @(1))\nprint(@([1]) == @([1]))\nprint(@({ a: 1 }) === @({ a: 1 }))','const r = { a: 1, b: 2 }\nconst s: { a: i32 } = @(r)\ns.a = 3\nprint(r.a)','const ro: readonly i32[] = @([1, 2])\nprint(ro.length)','const xs: string[] = ["a"]\nconst v: readonly (string | null)[] = xs\nprint(@(v)[0] ?? "n")','const xs: i32[] = [1]\nconst v: readonly f64[] = xs\nprint(@(v)[0] + 0.5)\nxs.push(4)\nprint(@(v).length)']
os.makedirs('p2',exist_ok=True)
for k in gen.LIB: open(f'p2/lib{k}.vl','w').write(gen.LIB[k][0])
I=0
for j,u in enumerate(U):
  bare=u.replace('@(','idv(').replace('@','idv')
  open(f'p2/b_{j}.vl','w').write('const t = 1 > 0\nfunction idv(x) { return x }\n'+bare+'\n')
  for k in gen.LIB: open(f'p2/{k}_0_{j}.vl','w').write(gen.main(k,gen.F[0],u))
  open(f'p2/l_1_{j}.vl','w').write(gen.main('l','(q) => { print("in")\n return q }',u))
  open(f'p2/l_9_{j}.vl','w').write(gen.main('l',gen.F[0],u).replace('pages[pages.length - 1]','pages[0]'))
print(len(U))
