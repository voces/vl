# ser2.py FIRST COUNT DIR: functions inside functions three deep, common variables, handed-down functions, defaults, methods, generics; edits touch only one module, often back to an earlier text
import random,sys,os,re
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
ty=lambda r:r.choice(['i32','i32','i32','string'])
def low(r):
  k=r.randint(1,3)
  return ['export type Node = { v: i32, go: (x: i32) => i32 }',
  'export function deep(a) {\n  let t = %d\n  function one(b) {\n    function two(c) { t += %d; return %s }\n    return two\n  }\n  return one\n}'%(k,r.randint(1,2),r.choice(['a','b','c','t'])),
  'export function pair(a: i32) {\n  let s = a\n  const inc = () => { s += %d }\n  const get = () => s%s\n  return [inc, get] \n}'%(r.randint(1,3),'') if 0 else 'export function pair(a: i32) {\n  let s = a\n  return { inc: () => { s += %d }, get: () => s%s }\n}'%(r.randint(1,3),r.choice(['',' * 2'])),
  'export function mk(v: i32): Node { return { v, go: (x) => %s } }'%r.choice(['x + v','x','v','x * v']),
  'export function<T> hold(x: T) { return () => x }' if 0 else 'export function hold<T>(x: T) { return () => %s }'%r.choice(['x','[x]','x']),
  'export function run(f, n: i32) {\n  function again(i: i32) { if i > 0 { f(i)\n again(i - 1) } }\n  again(n)\n}',
  'export function isF(x): boolean { return %s }'%r.choice(['x is i32','x is string','x != null'])]
def mid(r):
  return ['import { deep, pair, mk, hold, run, isF, Node } from "./low"',
  'export const p = pair(%d)'%r.randint(0,4),
  'export const d1 = deep(%d)(%d)'%(r.randint(0,4),r.randint(0,4)),
  'export const ns: Node[] = [%s]'%r.choice(['mk(1)','mk(1), mk(2)','{ v: 9, go: (x) => x }','mk(3), { v: 1, go: d1 }' if 0 else 'mk(3), { v: 1, go: (x) => x + p.get() }']),
  'export const m = Map<string, () => i32>()\nm["a"] = %s\nm["b"] = p.get'%r.choice(['() => 1','p.get','hold(3)' if 0 else '() => p.get() + 1']),
  'export function thru(f) { return () => { %s } }'%r.choice(['return f()','p.inc()\n return f()']),
  'export const held = hold(%s)'%r.choice(['1','"s"','2']),
  'export function ask(x: i32 | string | null): i32 { if isF(x) { return 1 }\n return 0 }']
def side(r):
  return ['import { p, thru, held, ns, m } from "./mid"','import { hold, pair } from "./low"',
  'export const q = %s'%r.choice(['p','pair(8)']),
  'export const w = thru(%s)'%r.choice(['p.get','held','() => 6','() => "z"']),
  'export let total = 0','export function walk() { for n in ns { total += n.go(%d) } }'%r.randint(1,3),
  'export const w2 = thru(%s)'%r.choice(['w','() => total','hold(5)'])]
def main(r):
  t=['p.inc()\nprint(p.get())','print(d1(3))\nprint(d1(4))','for n in ns { print(n.go(5)) }','walk()\nprint(total)','for k, f in m { print(f()) }','show(w())','show(w2())','show(held())','q.inc()\nprint(q.get())\nprint(p.get())','run((i: i32) => { print(i) }, 2)','run((i: i32) => { p.inc() }, 3)\nprint(p.get())','print(ask(1))\nprint(ask("s"))','show(thru(() => held())())','const l = [w, w2]\nprint(l.length)','print(deep("a")(2)(3) == deep("a")(2)(3))','const o: () => i32 = p.get\nprint(o())']
  return ['import { run, deep } from "./low"','import { p, d1, ns, m, held, thru, ask } from "./mid"','import { q, w, w2, total, walk } from "./side"','function show(x) { if x is i32 { print(x) } else if x is string { print(x) } else if x is i32[] { print(x.length) } else { print("other") } }']+r.sample(t,r.randint(4,9))
G={'low':low,'mid':mid,'side':side,'main':main}
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); f={k:g(r) for k,g in G.items()}; old=[dict(f)]
  for i in range(1,8):
    if i>1:
      k=r.choice(['low','low','mid','mid','side','main']); q=r.random()
      if q<.25: f[k]=r.choice(old)[k]
      elif q<.75 and k!='main': f[k]=list(f[k]); j=r.randrange(len(f[k])); z=G[k](r); f[k][j]=z[j%len(z)]
      elif q<.85: f[k]=['// c%d'%i]+f[k]
      else: f[k]=G[k](r)
      old.append(dict(f))
    for k in f: open(f'{p}/{k}.vl.{i}','w').write('\n'.join(f[k])+'\n')
