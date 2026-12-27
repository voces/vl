import subprocess,sys,itertools
w=sys.argv[1]
pre='''type R = { x: i32, y: i32 }
function f(m: Map<string, i32>, n: Map<string, i32>, s: Set<i32>, u: Set<i32>, w: Map<i32, f64>, h: Map<string, i32[]>, r: Map<string, R>, k: string, j: string, a: i32, b: i32): i32 {
  '''
post='''
  return 0
}
const m = Map<string, i32>()
const n = Map<string, i32>()
const s = Set<i32>()
const u = Set<i32>()
print(f(m, n, s, u, Map(), Map(), Map(), "k", "j", 1, 2))
'''
T=['m.delete(k)','n.delete(k)','m.delete(j)','m.clear()','n.clear()','print(m.delete(k))','print(m.has(k))','print(n.has(k))','print(m.has(j))','s.add(a)','s.add(b)','u.add(a)','s.delete(a)','print(s.has(a))','print(s.delete(a))','print(s.has(b))','s.clear()','u.clear()','m[k] = a','m[k] = b','m[j] = a','n[k] = a','m.set(k, a)','print(m[k] ?? 0)','print(m[k] ?? 1)','print(m[j] ?? 0)','print(n[k] ?? 0)','print(m.get(k) ?? 0)','print(m.length)','print(n.length)','print(s.length)','print(w[a] ?? 0.5)','print(w[b] ?? 0.5)','print(w[a] ?? 1.5)','w[a] = 0.5','w[b] = 0.5','w[a] = 1.5',
'for q, v in m { print(q) }','for q, v in m { print(v) }','for q, v in n { print(v) }','for q in m.keys() { print(q) }','for q in m.values() { print(q) }','for q in n.keys() { print(q) }','for q in s { print(q) }','for q in u { print(q) }','print(m.keys().length)','print(m.values().length)','print(m.keys()[0])','print(m.values()[0])','for q, v in h { print(v.length) }','for q, v in h { v.push(a) }','for q, v in h { v.push(b) }','for q, v in r { print(v.x) }','for q, v in r { print(v.y) }','for q, v in r { v.x = a }','for q, v in r { v.y = a }','for q, v in m { if v > a { break } }','for q, v in m { if v > a { continue }\n print(q) }','for q, v in m { if v < a { continue }\n print(q) }','for q, v in m { m.delete(q) }','for q, v in m { n.delete(q) }','for q, v in m { return v }','for q, v in m { return v + 1 }','print((h[k] ?? [1]).length)','print((h[k] ?? [2]).length)','h[k] = [a]','h[k] = [b]','h[k] = [a, b]','h[k] = [b, a]','r[k] = { x: a, y: b }','r[k] = { x: b, y: a }','r[k] = { x: 1, y: 2 }','print(m[k] == null)','print(m[k] != null)']
# with and without deletes elsewhere, so that single-token pairs also meet in one delete state
bad=0;ref=0;n=0
for tail in ['','m.delete("zz")\n']:
  for perm in [T, T[::-1], T[::2]+T[1::2]]:
    r=subprocess.run(["vl","run",w,"--",*[pre+t+post+tail for t in perm]],capture_output=True,text=True,cwd="/home/user/vl")
    for l in r.stdout.splitlines():
        if "same" in l:
            n+=1
            i=int(l.split()[0].split('.')[1])
            if "same false" in l: bad+=1; print("BAD",perm[i-1],"->",perm[i]) if bad<12 else 0
            if not l.split(' bytes ')[1].split(' ',1)[1].startswith('[]'): ref+=1; print("REF",perm[i],l[-120:]) if ref<8 else 0
    if r.returncode: print(r.stderr[:400], r.stdout[-300:])
print("pairs",n,"bad",bad,"refused",ref)
