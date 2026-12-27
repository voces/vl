# ser.py FIRST COUNT DIR: series of edits (name.vl.N) over four modules whose functions make functions for one another
import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
def cap(r): return r.choice(['a','a + 1','a * 2','`{a}`' if 0 else 'a - 3'])
def low(r):
  return '\n'.join(['export type Box = { v: i32 | null, w: string }',
  'export let count = %d'%r.randint(0,3),
  'export function adder(a) { %s\n  return (x) => %s }'%(r.choice(['','const k = a','let z = a\n z = z']),r.choice(['x + a','a + x','x','a','[x, a]','{ v: x, w: a }'])),
  'export function counter(from: i32) {\n  let n = from%s\n  %s\n  return { up: () => { n += %d%s; return n }, get: () => n }\n}'%(r.choice([' + 1','',' * 2']),r.choice(['','const q = 5','n += 1']),r.randint(1,3),r.choice(['','; count += 1'])),
  'export function wrap(f) { return (x) => %s }'%r.choice(['f(x)','f(f(x))','[f(x)]','x']),
  'export function has(b: Box%s): boolean { return %s }'%(r.choice(['',' | null']),r.choice(['b != null && b.v != null','b != null','b != null && b.w != ""'])),
  'export const pick = %s'%r.choice(['() => count','() => "p"','() => 7','(): i32 | null => null']),
  'export function nest(a: i32) {\n  function deep(b: i32) { return (c: i32) => a * 100 + b * 10 + c%s }\n  return deep\n}'%r.choice(['',' + 1',' + count']),
  ])+'\n'
def mid(r):
  return '\n'.join(['import { adder, counter, wrap, has, nest, count, pick, Box } from "./low"',
  'export const plus = adder(%s)'%r.choice(['1','2','3','4','5','6','"s"','1.5']),
  'export const c = counter(%d)'%r.randint(0,5),
  'export const twice = wrap(%s)'%r.choice(['(x: i32) => x + 1','(x: i32) => c.up() + x','(x) => x','plus' if 0 else '(x: i32) => x * 3']),
  'export function hold(a) { const g = adder(a)\n  return () => g(%s) }'%r.choice(['1','2','a']),
  'export function val(b: Box): i32 { %s\n  return %s }'%(r.choice(['if has(b) { return 1 }','if !has(b) { return -1 }','']),r.choice(['b.v ?? 9','b.w.length'])),
  'export const n3 = nest(%d)(%d)'%(r.randint(0,4),r.randint(0,4)),
  'export function each(l: i32[], f) { return l.map(%s) }'%r.choice(['(e) => f(e)','(e) => f(e + 1)','wrap(f)']),
  ])+'\n'
def side(r):
  return '\n'.join(['import { counter, adder, pick } from "./low"','import { c, hold, twice } from "./mid"',
  'export const d = %s'%r.choice(['c','counter(9)','{ up: () => 1, get: () => c.get() }']),
  'export const h = hold(%s)'%r.choice(['1','4','"t"','3','2.5']),
  'export function late() { return %s }'%r.choice(['pick','() => 4','adder(5)' if 0 else '() => c.up()']),
  'export const fs = [%s]'%r.choice(['pick','() => 3, () => 4','twice' if 0 else '() => c.get()']),
  ])+'\n'
def main(r):
  t=['show((plus(%s)))'%r.choice(['1','2','3','4','5','"u"']),'print(c.up())','print(c.get())','show((twice(3)))','show((h()))','print(d.up())\nprint(d.get())','show((late()()))','show((n3(%d)))'%r.randint(0,5),
   'print(val({ v: 3, w: "ab" }))\nprint(val({ v: null, w: "" }))','for f in fs { show((f())) }','show((each([1, 2], (e: i32) => %s)))'%r.choice(['e','c.up() + e','"k"']),'print(count)',
   'const loc = adder(%s)\nshow((loc(%s)))'%(r.choice(['4','8','6']),r.choice(['5','7','3'])),'print(plus == plus)' if 0 else 'show((hold(7)()))','const m = wrap(plus)\nshow((m(1)))','const u = if count > 1 { pick } else { late() }\nshow((u()))']
  return '\n'.join(['import { adder, count, wrap, pick } from "./low"','import { plus, c, twice, hold, val, n3, each } from "./mid"','import { d, h, late, fs } from "./side"','function show(x) { if x is i32 { print(x) } else if x is string { print(x) } else if x is f64 { print(x) } else if x is i32[] { for e in x { print(e) } } else if x is { v: i32, w: i32 } { print(x.v + x.w) } else { print("other") } }']+r.sample(t,r.randint(4,9)))+'\n'
G={'low':low,'mid':mid,'side':side,'main':main}
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); f={k:g(r) for k,g in G.items()}
  for i in range(1,7):
    if i>1:
      k=r.choice(['low','mid','mid','side','side','main','main']); o=f[k].split('\n')
      if r.random()<.5: f[k]=G[k](r)
      else:
        q=G[k](r)
        # one declaration of another draw in place of the old
        import re
        A=re.split(r'\n(?=export|print|const|for|import)',f[k]); B=re.split(r'\n(?=export|print|const|for|import)',q)
        if k!='main' and len(A)==len(B): j=r.randrange(len(A)); A[j]=B[j]; f[k]='\n'.join(A)
        else: f[k]=r.choice(['// moved\n\n','print(0)\n'])+f[k] if k=='main' else q
    for k in f: open(f'{p}/{k}.vl.{i}','w').write(f[k])
