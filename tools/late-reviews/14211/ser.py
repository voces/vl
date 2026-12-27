# ser.py FIRST COUNT DIR : three modules; a library keeps functions in lists, maps and records and writes them through second names; one module changes per step
import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
FN=['inc','dbl','(n: i32) => n - 1','(n: i32) => n * n','(n: i32) => n + hid','bump']
def lib(r):
  v=r.random(); T='' if v<.5 else ': F'
  o='export type F = (n: i32) => i32\nlet hid = %d\nexport function inc(n: i32): i32 { return n + 1 }\nexport function dbl(n: i32): i32 { return n * 2 }\nfunction bump(n: i32): i32 {\n  hid += 1\n  return n + hid\n}\n'%r.randint(1,5)
  o+='export const l%s = [%s]\n'%(': F[]' if T else '',', '.join(r.sample(FN,r.randint(1,3))))
  o+='export const box: { f: F, k: i32 } = { f: %s, k: 1 }\n'%r.choice(FN)
  o+='export const m: Map<i32, F[]> = Map()\nm[0] = [%s]\n'%r.choice(FN)
  w=r.sample(['  const al = l\n  al[0] = %s'%r.choice(FN),'  const b = box\n  b.f = %s'%r.choice(FN),'  const q = m[0]\n  if q != null { q[0] = %s }'%r.choice(FN),'  const q = m[0]\n  if q != null { q.push(%s) }'%r.choice(FN),'  (box.f) = %s'%r.choice(FN),'  hid += 2'],r.randint(1,3))
  o+='export function tell() {\n%s\n}\n'%'\n'.join(w)
  o+='export function one(b: boolean) { return if b { %s } else { %s } }\n'%(r.choice(['inc','dbl','bump']),r.choice(['inc','dbl','bump']))
  o+='export function vals(b: boolean) { return %s }\n'%r.choice(['match 1 { 1 => 3, 2 => 2.5, _ => hid }','if b { 3 } else { 2.5 }','if b { hid } else { 2.5 }','if b { 1 } else { hid }'])
  return o
def mid(r):
  o='import { F, l, box, m, inc, one } from "./lib"\nexport function run(x: i32): i32 {\n  let s = 0\n  for f in l { s = s * 3 + f(x) }\n  s += box.f(x)\n  for f in m[0] ?? [] { s = s * 3 + f(x) }\n  return s + one(%s)(x)\n}\n'%r.choice(['true','false','x > 2'])
  o+='export const outs: (() => i32)[] = []\nexport function fill() {\n  for i in 0 until 3 {\n    let t = i * %d\n    outs.push(() => {\n      t += %s\n      return t\n    })\n  }\n}\n'%(r.randint(1,9),r.choice(['1','i','inc(i)']))
  o+='export function un(v: F | string | null): i32 {\n  if v == null { return %d }\n  if v is string { return v.length }\n  return v(4)\n}\n'%r.randint(1,9)
  if r.random()<.5: o+='export function late() { l[0] = %s }\n'%r.choice(['inc','(n) => n + 7','(n: i32) => n + outs.length'])
  else: o+='export function late() {}\n'
  return o
def main(r):
  c=['tell()','late()','fill()','print(run(3))','for o in outs { print(o()) }','print(un(inc))','print(un("ab"))','print(un(null))','print(un(l[0]))','print(vals(true))','print(vals(false))','box.f = l[0]','l.push(box.f)','m[0] = [one(false)]','print(run(5))']
  b=[r.choice(c) for _ in range(r.randint(5,11))]
  return 'import { l, m, box, inc, one, tell, vals } from "./lib"\nimport { fill, late, outs, run, un } from "./mid"\n'+'\n'.join(b)+'\n'
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); L,M,X=lib(r),mid(r),main(r)
  for i in range(1,9):
    if i>1:
      q=r.randint(0,4)
      if q<=2: L=lib(r)
      elif q==3: M=mid(r)
      else: X=main(r)
    for nm,t in (('lib',L),('mid',M),('main',X)): open(f'{p}/{nm}.vl.{i}','w').write(t)
