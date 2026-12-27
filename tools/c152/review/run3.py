import subprocess
def seq(name,*ps):
    r=subprocess.run(["vl","run","zz/arch2/seq.wasm","--",*ps],capture_output=True,text=True,cwd="/home/user/vl")
    print("==",name); print(r.stdout[:2500],r.stderr[:500])
base='type S = { m: readonly Map<string, i64>, n: i32 }\nconst ss: S[] = []\nfunction sn(i: i32): i32 { return ss[i].n }\nfunction sl(i: i32): i32 { return ss[i].m.length }\nconst mm = Map<string, i64>()\nmm["a"] = 5\nss.push({ m: mm, n: 1 })\nprint(sn(0))\nprint(sl(0))\n'
seq("map several",base,base+'const o = Map()\nconst ow = { m: o, n: 2 }\nss.push(ow)\nprint(sl(1))\n',base+'const o = { m: mm, n: 3, z: 1 }\nss.push(o)\nprint(sl(1))\n',base+'mm.delete("a")\n')
b2='type K = { x: i32 }\nconst ms: readonly Map<string, K>[] = []\nconst a = Map<string, K>()\na["q"] = { x: 1 }\nms.push(a)\nfunction f(i: i32): i32 {\n  let t = 0\n  for _k, v in ms[i] { t += v.x }\n  return t\n}\nprint(f(0))\n'
seq("map of wider",b2,b2+'const b = Map<string, { x: i32, y: i32 }>()\nb["q"] = { x: 1, y: 2 }\nms.push(b)\nprint(f(1))\n',b2+'a["r"] = { x: 2, y: 1 }\n',b2+'const w = { x: 2, y: 1 }\na["r"] = w\nprint(f(0))\n')
b3='const ks: { p: readonly i32[] }[] = [{ p: [1] }]\nfunction g(i: i32): i32 { return ks[i].p[0] }\nprint(g(0))\n'
seq("small ints",b3,b3+'const u: u8[] = [200]\nks.push({ p: u })\nprint(g(1))\n',b3+'const u: i8[] = [-5]\nconst uw = { p: u }\nks.push(uw)\nprint(g(1))\n',b3)
b4='type B = { a: %s }\nconst bs: B[] = [{ a: 1 }]\nfunction r(i: i32): %s { return bs[i].a }\nfunction w(i: i32) { bs[i].a = 3 }\nw(0)\nprint(r(0))\n'
wide='const q = { a: bs[0].a, z: 1 }\nbs.push(q)\nprint(r(1))\n'
seq("field numbers",*[b4%(t,t)+x for t in ("i32","i64","f64","f32") for x in ("",wide)])
b5='type R = { a: i32 }\nconst rs = Set<R>()\nfunction h(x: R): boolean { return rs.has(x) }\nrs.add({ a: 1 })\nprint(h({ a: 1 }))\n'
seq("wider key",b5,b5+'const v = { a: 1, b: 2 }\nprint(h(v))\n',b5+'const v = { a: 1, b: 2 }\nrs.add(v)\n',b5+'rs.delete({ a: 1 })\n')
g='function len<T>(xs: T[]): i32 { return xs.length }\nfunction first<T>(xs: T[], d: T): T {\n  for x in xs { return x }\n  return d\n}\ntype K = { x: i32 }\nconst ks: K[] = [{ x: 1 }]\nprint(len(ks))\nprint(first(ks, { x: 4 }).x)\n'
seq("generic over slots",g,g+'const w = { x: 1, y: 2 }\nks.push(w)\nprint(first(ks, w).x)\n',g+'const w = [{ x: 1, y: 2 }]\nprint(len(w))\nprint(first(w, { x: 1, y: 2 }).y)\n',g+'print(len([1.5]))\nprint(first(["a"], "b"))\n')
d='function sz(m: readonly Map<string, i32>): i32 { return m.length }\nfunction hit(m: readonly Map<string, i32>): i32 { return sz(m) + sz(m) }\ntype H = { m: Map<string, i32>, n: i32 }\nfunction nn(h: H): i32 { return h.n }\nfunction pass(h: H): H { return h }\nfunction plain(n: i32): i32 {\n  let t = n\n  while t > 3 { t -= 2 }\n  return t\n}\nconst m = Map<string, i32>()\nm["a"] = 1\nprint(hit(m))\nprint(nn(pass({ m, n: plain(9) })))\n'
seq("deletes elsewhere",d,d+'const z = Set<f64>()\nz.delete(1)\n',d+'function un(s: Set<i32>) { s.clear() }\n',d+'m.clear()\n',d+'const z = Set<i32>()\nz.add(1)\nfor x in z { print(x) }\n')
nst='const n = Map<string, Map<i32, string[]>>()\nfunction put(a: string, b: i32, s: string) {\n  const i = n[a] ?? Map<i32, string[]>()\n  const l = i[b] ?? []\n  l.push(s)\n  i[b] = l\n  n[a] = i\n}\nfunction all(): string {\n  let t = ""\n  for a, i in n { for b, l in i { for s in l { t = t + a + s } } }\n  return t\n}\nput("a", 1, "x")\nprint(all())\n'
seq("nested loops",nst,nst+'(n["a"] ?? Map()).delete(1)\nprint(all())\n',nst+'n.delete("a")\n',nst.replace('i32','i64'))
