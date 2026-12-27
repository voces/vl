# gen.py: writes files with functions inside functions, for keys3.ts
import random,os
os.makedirs('/tmp/f210/p',exist_ok=True)
B=['const w = add(s.w)\n','const w = n + by\n','let t = 0\nfor q in xs { t += q }\n','const o = xs.map((e) => e + by)\n','const o3 = xs.filter((e) => { const k = e * 2\n return k > n })\n','const g = (x) => [x]\nconst g1 = g(n)\nconst g2 = g("a")\n','const r = { f: (z: i32) => z + n, w: n }\nconst rf = r.f(1)\n','const u = if n > 1 { "a" } else { n }\nconst v = if u is string { u.length } else { u }\n','const rec = (d: i32): i32 => if d == 0 { 0 } else { rec(d - 1) }\nconst rr = rec(n)\n','const f2 = (y) => y\nconst y1 = f2(1)\nconst y2 = f2("s")\n','const e = []\ne.push(n)\n','const m: Map<string, i32> = Map()\nm["a"] = SIZE\n','const l64: i64 = SIZE\n']
N=0
def body(r,d):
  o=''.join(r.sample(B[1:],r.randint(1,3)))
  if d and r.random()<.7: o+='const both = () => {\n'+body(r,d-1)+'return n\n}\nconst bb = both()\n'
  return o
for s in range(120):
  r=random.Random(s)
  t='const SIZE = 192\ntype S = { w: i32, h: i32 }\nfunction grow(s: S, by: i32, xs: i32[]) {\nconst n = s.w\nconst add = (p: i32) => p + by\n'+B[0]*(r.random()<.5)+body(r,2)+'return [n, by]\n}\nfunction gen(s, by) {\nconst n = by\nconst xs = [1]\n'+body(r,1)+'return s\n}\nprint(grow({ w: 1, h: 2 }, 3, [1, 2]).length)\nprint(gen("a", 1))\n'+('print(gen(2.5, 2))\n' if s%2 else '')
  open(f'/tmp/f210/p/{s:03}.vl','w').write(t)
