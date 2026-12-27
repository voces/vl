# A `let c: i32` used at 20 kinds of place: is the annotation hinted, and does removing it change the output? argv: build
import subprocess,sys
from concurrent.futures import ThreadPoolExecutor
B=sys.argv[1]
U={'arg':'big(c)','argnull':'bn(c)','ret':'const h = (): i64 => c\n  h()','retnull':'const h = (): i64 | null => c\n  h()','push':'ls.push(c)','pushnull':'ln.push(c)','add':'print(c + w)','lt':'print(c < w)','fldnull':'const o: { v: i64 | null } = { v: c }\n  print(o.v ?? 0)','list':'const q: i64[] = [c]\n  print(q.length)','listnull':'const q: (i64 | null)[] = [c]\n  print(q.length)','map':'m["a"] = c\n  print(m.length)','mapnull':'mn["a"] = c\n  print(mn.length)','coal':'print(nn ?? c)','iff':'const z: i64 = if w > 1 { c } else { w }\n  print(z)','union':'const z: i64 | string = c\n  print(z is string)','assign':'let z: i64 | null = null\n  z = c\n  print(z ?? 0)','f64null':'fnn(c)','gen':'big(id(c))','gennull':'bn(id(c))','iffnull':'const z: i64 | null = if w > 1 { c } else { null }\n  print(z ?? 0)','deep':'const o: { v: { w: (i64 | null)[] } } = { v: { w: [c] } }\n  print(o.v.w.length)','shared':'const h = () => bn(c)\n  h()'}
PRE='const k = 3\nconst w: i64 = 5000000000\nconst nn: i64 | null = null\nconst ls: i64[] = []\nconst ln: (i64 | null)[] = []\nconst m: Map<string, i64> = Map()\nconst mn: Map<string, i64 | null> = Map()\nfunction id<T>(x: T): T { return x }\nfunction big(n: i64) { print(n) }\nfunction bn(n: i64 | null) { print(n ?? 0) }\nfunction fnn(n: f64 | null) { print(n ?? 0) }\n'
def sh(c,f): 
    p=subprocess.run([f'/tmp/b/{B}',c,f],capture_output=True,text=True); return p.stdout+p.stderr
def one(a):
    n,u,v=a; r=[]
    for an in ('',': i32'):
        f=f'u_{n}_{v}.vl'; open(f,'w').write(PRE+f'function f() {{\n  let c{an} = {v}\n  {u}\n  c = 2147483647\n  print(c + 1)\n}}\nf()\n')
        r.append(sh('run',f))
    return n,v,'REFUSED' if 'ERROR' in r[1] else ('same' if r[0]==r[1] else 'changes'),'hint' if 'annotation: `c`' in sh('check',f) else '-'
with ThreadPoolExecutor(3) as ex:
    R=list(ex.map(one,[(n,u,v) for n,u in U.items() for v in('3','k')]))
bad=[r for r in R if r[2]=='changes' and r[3]=='hint']
print(len(R),'false hints:',bad,'refused:',[r[:2] for r in R if r[2]=='REFUSED'],'hint and same:',sum(r[2]=='same' and r[3]=='hint' for r in R))
