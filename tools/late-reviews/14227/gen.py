# gen.py: identity functions of 40 forms put into an export's slot (list, map, record) x 45 uses; the same use with the bare argument is what it must answer.
import os
LIB={'l':('export const pages = [(q) => q]\n','pages.push(F)','pages[pages.length - 1]'),
 'm':('export const pages = { a: (q) => q }\n','pages.a = F','pages.a'),
 'k':('export const pages = Map()\npages["x"] = (q) => q\n','pages["x"] = F','(pages["x"]!)')}
F=['(q) => q','(q) => { const a = q\n return a }','(q) => { let a = q\n a = q\n return a }','(q) => { const l = [q]\n return l[0] }','(q) => { const r = { v: q }\n return r.v }','(q) => { const f = () => q\n return f() }',
'(q) => if t { q } else { q }','(q) => { for i in 0 until 3 { if i == 1 { return q } }\n return q }','(q) => same(q)','(q) => { const l = [q, q]\n l.push(q)\n return l[2] }','(q) => pages0(q)','(q) => { const m = Map()\n m["a"] = q\n return m["a"]! }',
'(q) => { const m = Map()\n m["a"] = q\n return m["a"] ?? q }','(q) => { const l = [q]\n return l.pop() ?? q }','(q) => { const l = [q]\n for x in l { return x }\n return q }','(q) => [q].map((x) => x)[0]','(q) => { const l = [q]\n const o = l.find((_x) => true)\n return o ?? q }',
'(q) => { kept.push(q)\n return q }','(q) => { last = q\n return q }','(q) => { box.v = q\n return q }','(q) => { hold = () => q\n return q }','(q) => { if q == null { print("null") }\n return q }','(q) => { print("\\{q}")\n return q }','(q) => { if q is i32 { print("i") }\n return q }',
'(q) => { if [q].includes(q) { print("in") }\n return q }','(q) => { if { a: q } == { a: q } { print("eq") }\n return q }','(q) => { const o = q ?? 1\n return q }','(q) => q!','(q) => { const s = Set()\n s.add(q)\n return q }','(q) => { if [q] == [q] { print("eq") }\n return q }',
'(q) => { if q === q { print("same") }\n return q }','(q) => { seen.push(() => q)\n return q }','(q) => { put(q)\n return q }','(q) => match q { null => q, _ => q }','(q) => { const l = [[q]]\n if l[0] == l[0] { print("eq") }\n return l[0][0] }','(q) => { const l = [q]\n print(l.indexOf(q))\n return q }',
'(q) => { const a = { v: q, w: 1 }\n const b = { ...a, w: 2 }\n return b.v }','(q) => { const x: unknownish = q\n return q }','(q) => { let r = q\n const g = () => { r = q }\n g()\n return r }','(q) => { if q { print("t") }\n return q }','(q) => { const l = [q].concat([q])\n return l[1] }','(q) => { const l = [q, q].slice(1)\n return l[0] }','(q) => { const o = if t { q } else { null }\n return o ?? q }','(q) => { const o = [q][5] ?? q\n return o }','(q) => { try1(() => q)\n return q }','(q) => { const l = [q, q].reversed()\n return l[0] }','(q) => { const o = mayb(q)\n if o == null { print("lost") }\n return q }']
U=['print(@(7))','print(@("t"))','print(@(2.5))','print(@(5000000000))','print(@(true))','const n: i32 | null = null\nprint(@(n) == null)','const n: i32 | null = 4\nprint(@(n) ?? 9)','const xs = [1, 2]\nconst ys = @(xs)\nys.push(3)\nprint(xs.length)\nprint(xs == ys)','const r = { a: 1, b: "x" }\nconst s = @(r)\ns.a = 5\nprint(r.a)\nprint(r === s)',
'const u: i32 | string = "q"\nconst v = @(u)\nprint(if v is string { v } else { "i" })','const u: i32 | string = 5\nif u is i32 { print(@(u) + 1) }','const f = @(() => 8)\nprint(f())','const x: f64 = @(1.5)\nprint(x)','const m: Map<string, i32> = Map()\nm["a"] = 1\nconst w = @(m)\nw["b"] = 2\nprint(m.length)','print(@(@(3)) + @(4))','const o: { a: i32 } | null = { a: 3 }\nconst p = @(o)\nprint(if p == null { 0 } else { p.a })',
'const o: { a: i32 | null } = { a: 3 }\nif o.a != null {\n const z = @(o)\n z.a = null\n print(o.a ?? 77)\n}','const xs: (i32 | null)[] = [1]\nif xs[0] != null {\n const ys = @(xs)\n ys[0] = null\n print(xs[0] ?? 55)\n}','const k: "a" | "b" = "a"\nprint(@(k))\nprint(@(k) == "a")','const b: u8[] = [200, 7]\nprint(@(b[0]))\nprint(@(b)[1])','const s: Set<i32> = Set()\ns.add(4)\nprint(@(s).has(4))','let c = 0\nfunction nx() { c += 1\n return c }\nprint(@(nx()) + @(nx()) * 10)\nprint(c)','for i in 0 until 3 { print(@(i)) }','const f: f32 = 0.1\nprint(@(f))','const l: i64 = 7\nprint(@(l))',
'const t2 = [@(1), @(2)]\nprint(t2.length)\nprint(t2[1])','const q1 = { h: @("z") }\nprint(q1.h)','function g(x) { return @(x) }\nprint(g(5))\nprint(g("s"))\nprint(g([1, 2]).length)','const e: string[] = []\n@(e).push("a")\nprint(e.length)','print("\\{@(12)}")','const c1 = if @(true) { 1 } else { 2 }\nprint(c1)','const rr: readonly i32[] = [4]\nprint(@(rr)[0])','type N = new i32\nconst nn: N = 5\nprint(@(nn) == nn)','const fs = [(x: i32) => x + 1]\nprint(@(fs)[0](2))','const g2 = @((x: i32) => x * 2)\nprint(g2(4))','print(@(null) == null)','const a1 = @({ a: 1 })\na1.a = 9\nprint(a1.a)','const z: (i32 | string)[] = @([1, "a"])\nprint(z.length)','const y: f64 = @(1)\nprint(y)','@(5)\nprint("end")','const j = @([])\nprint(j.length)','const d = @({ a: { b: [1] } })\nd.a.b.push(2)\nprint(d.a.b.length)','const h1 = [[1], [2]]\nconst h2 = @(h1[1])\nh2.push(6)\nprint(h1[1].length)','type T1 = { k: "p", x: i32 } | { k: "q", y: string }\nconst tt: T1 = { k: "q", y: "yy" }\nconst uu = @(tt)\nprint(if uu.k == "q" { uu.y } else { "p" })']
AUX='function same(x) { return x }\nfunction pages0(x) { return x }\nfunction mayb(x) { return if t { x } else { null } }\nfunction try1(f) { f() }\nfunction put(x) { put2.push(x) }\n'
D={'kept':'const kept = []\n','last':'let last = null\n','box.':'const box = { v: null }\n','hold':'let hold = () => 0\n','seen':'const seen = []\n','put(':'const put2 = []\n'}
import re
def main(k,f,u,bare=False):
  lib,add,get=LIB[k]; a=''
  for n,b in {'same(':0,'pages0(':1,'mayb(':2,'try1(':3,'put(':4}.items():
    if n in f: a+=AUX.split('\n')[b]+'\n'
  for n,b in D.items():
    if n in f: a=b+a
  return ('' if bare else 'import { pages } from "./lib%s"\n'%k)+'const t = 1 > 0\n'+('' if bare else a+add.replace('F',f)+'\n')+(u.replace('@','') if bare else u.replace('@',get))+'\n'
if __name__=='__main__':
  os.makedirs('p',exist_ok=True)
  for k in LIB: open(f'p/lib{k}.vl','w').write(LIB[k][0])
  for j,u in enumerate(U): open(f'p/b_{j}.vl','w').write(main('l',F[0],u,True))
  n=0
  for i,f in enumerate(F):
    for j,u in enumerate(U):
      ks='lmk' if i<2 or j<3 else 'l'
      for k in ks: open(f'p/{k}_{i}_{j}.vl','w').write(main(k,f,u)); n+=1
  print(n,len(F),len(U))
