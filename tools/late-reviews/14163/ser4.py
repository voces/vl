# ser4.py FIRST COUNT DIR: six modules that each give warnings, hints or errors with places in them, some with externs, members of a union that are one type, long texts; one to three modules change at a step
import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
def piece(r,i,j):
  q='%d%d'%(i,j)
  return r.choice([
  'export function a%s(x: i32): i32 {\n  if x == null { return 0 }\n  return x ?? 3\n}'%q,
  'export function a%s(x: i32 | null): i32 {\n  if x == null { return 0 }\n  if x != null { return x! }\n  return x\n}'%q,
  'type A%s = { v: i32 }\ntype B%s = { v: i32 }\nexport type U%s = A%s | B%s\nexport function a%s(x: i32): i32 {\n  const u: U%s = { v: x }\n  return u.v\n}'%((q,)*7),
  'export function a%s(x: i32): i32 {\n  const m = Map<string, i32>()\n  m["k"] = x\n  const unused = 3\n  return m["k"] ?? 1\n}'%q,
  'extern function nowMillis(): i64\nexport function a%s(x: i32): i32 {\n  return if nowMillis() > 0 { x } else { 0 }\n}'%q if j==0 else 'export function a%s(x: i32): i32 { return x + %s }'%(q,q),
  'export function a%s(x: i32): i32 {\n  const s: string = "%s"\n  return s.length + x\n}'%(q,'y'*r.choice([3,10002])),
  'export function a%s(x: i32): i32 {\n  const f = (y: i32) => y + x\n  function g(z) { return f(z) }\n  1 + x\n  return g(2)\n}'%q,
  'export function a%s(x: i32): i32 {\n  const r = { p: { q: x } }\n  const t = r?.p?.q\n  if t is i32 { return t }\n  return 1\n}'%q,
  'export function a%s(x: i32): i32 {\n  const y: i32 = x\n  const l: i32[] = [y]\n  return l[0] ?? 2\n}'%q,
  'type T%s = "a" | "b"\nexport function a%s(x: i32): i32 {\n  const t: T%s = if x > 1 { "a" } else { "b" }\n  return match t { "a" => 1, "b" => 2, _ => 3 }\n}'%((q,)*3)]
  +(['export function a%s(x: i32): i32 {\n  return "s"\n}'%q,'export function a%s(x: i32): i32 { return nope%s }'%(q,q)] if r.random()<.12 else []))
def mod(r,i): return [('import { a%d0 } from "./m%d"\n'%(i-1,i-1) if i else '')]+[piece(r,i,j) for j in range(3)]+(['export const c%d = a%d0(%d)'%(i,i-1,r.randint(1,4))] if i else [])
def main(r): return ''.join('import { a%d0, a%d1, a%d2 } from "./m%d"\n'%(i,i,i,i) for i in range(6))+'\n'.join('print(a%d%d(%d))'%(r.randrange(6),r.randrange(3),r.randint(0,5)) for _ in range(6))+'\n'
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); ms=[mod(r,i) for i in range(6)]; mn=main(r)
  for i in range(1,8):
    if i>1:
      for k in r.sample(range(7),r.choice([1,1,2,3])):
        if k==6: mn=main(r)
        else:
          q=r.random()
          if q<.3: ms[k]=ms[k][:]; ms[k][0]='// line %d\n'%i+ms[k][0] if not ms[k][0].startswith('//') else ms[k][0].split('\n',1)[1]
          else: ms[k]=ms[k][:]; j=r.randrange(3); ms[k][1+j]=piece(r,k,j)
    for k in range(6): open(f'{p}/m{k}.vl.{i}','w').write('\n'.join(x for x in ms[k] if x)+'\n')
    open(f'{p}/main.vl.{i}','w').write(mn)
