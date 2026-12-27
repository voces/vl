# ser.py FIRST COUNT DIR : lib makes stores that fill empty lists; mid makes, fills and hands on some; main uses both; each step changes one file
import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
def lib(r):
  C=r.choice
  o=C(['','// c\n','const zz = 1\n'])
  o+='export function store() {\n  const xs = '+C(['[]','[]','[]','Set()'])+'\n'+C(['','  const more = Map()\n','  let hits = 0\n'])
  st='Set()' in o
  add='xs.add(x)' if st else 'xs.push(x)'
  if 'more' in o: add+=C(['; more["\\{x}"] = x','; more[x] = [x]'])
  if 'hits' in o: add+='; hits += 1'
  body=C([f'(x: i32) => {{ {add} }}']*3+[f'(x: i32) => {{ {add.replace("(x)","(x * 2)")} }}'])
  if C([0,1]): o+=f'  const add = {body}\n  return {{ add, '
  else: o+=f'  return {{ add: {body}, '
  o+='size: () => '+C(['xs.length','xs.length + 1','xs.length']+(['more.length'] if 'more' in o else []))+', sum: () => { let s = 0; for x in xs { s += x }; return s } }\n}\n'
  o+='export function bag('+C(['seed','seed'])+') {\n  const ys = []\n'+C(['  ys.push(seed)\n','','  each((q) => { ys.push(seed) })\n','  each((q) => { if q > 1 { ys.push(seed) } })\n'])
  o+='  return { put: () => { ys.push(seed) }, len: () => ys.length, '+C(['last: () => ys[ys.length - 1]','last: () => ys.pop() ?? seed'])+' }\n}\n'
  o+='function each(f: (q: i32) => void) { '+C(['f(1); f(2)','f(3)','for i in 0 until 3 { f(i) }'])+' }\n'
  o+=C(['export const shared = store()\n','export const shared = store()\nshared.add(4)\n'])
  return o
def mid(r):
  C=r.choice
  o='import { store, bag, shared } from "./lib"\n'
  o+=C(['export const mine = store()\n','export const mine = shared\n','export const mine = store()\nmine.add(9)\n'])
  o+='export function group() {\n  const all = []\n  return { grow: () => { all.push('+C(['store()','store()','shared','mine'])+') }, add: (x: i32) => { for s in all { s.add(x) } }, total: () => { let t = 0; for s in all { t += s.'+C(['sum','size'])+'() }; return t } }\n}\n'
  o+='export function log() {\n  const lines = []\n  '+C(['const b = bag("m")\n  ','const b = bag(5)\n  ',''])
  o+='return { say: (s: string) => { '+C(['lines.push(s)','lines.push("<" + s)','lines.push(s); shared.add(1)'])+(C(['; b.put()','']) if 'const b' in o else '')+' }, text: () => { let t = '+('"\\{b.len()}"' if 'const b' in o else '""')+'; for l in lines { t += l }; return t } }\n}\n'
  return o
def main(r):
  C=r.choice
  o='import { store, bag, shared } from "./lib"\nimport { mine, group, log } from "./mid"\n'
  ls=['const s = store()\ns.add(3)\nprint(s.sum())\nprint(s.size())\n','shared.add(2)\nprint(shared.sum())\n','mine.add(5)\nprint(mine.size())\n','const g = group()\ng.grow()\ng.grow()\ng.add(7)\nprint(g.total())\n','const l = log()\nl.say("a")\nl.say("b")\nprint(l.text())\n','const b1 = bag(1)\nb1.put()\nprint(b1.len())\nprint(b1.last())\n','const b2 = bag("t")\nb2.put()\nprint(b2.last())\n','const b3 = bag([1])\nb3.put()\nprint(b3.last().length)\n','const all = []\nconst t = store()\nconst f = (x: i32) => { all.push(x); t.add(x) }\nf(1); f(2)\nprint(all.length + t.sum())\n','const g2 = group()\nprint(g2.total())\n']
  return o+''.join(r.sample(ls,r.randint(3,6)))
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); L,M,X=lib(r),mid(r),main(r)
  for i in range(1,10):
    if i>1:
      q=r.randint(0,4)
      if q<2: L=lib(r)
      elif q<4: M=mid(r)
      else: X=main(r)
    for nm,t in(('lib',L),('mid',M),('main',X)): open(f'{p}/{nm}.vl.{i}','w').write(t)
