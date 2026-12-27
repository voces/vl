import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
B=['{ p(n) }','{ v(n) }','{ return p(n) }','{ if n > 1 { p(n) } else { p(1) } }','{ if n > 1 { v(n) } else { v(1) } }','{ match n { 1 => p(1), _ => p(2) } }','{ match n { 1 => v(1), _ => v(2) } }','{\n  print(n)\n  p(n)\n}','{ return }','{ if n > 1 { return p(n) }\n  p(2) }']
def lib(r,k):
  o='// %d\n'%r.randint(0,3)*r.randint(0,2)+'export function p(n: i32): i32 { return n * 2 }\nexport function v(n: i32) { print(n) }\n'
  for i in range(3): o+='export function w%d%d(n: i32)%s %s\n'%(k,i,r.choice(['','','',': i32',': i32 | null']),r.choice(B))
  o+='export const f%d = (n: i32) => %s\n'%(k,r.choice(['p(n)','v(n)','{ p(n) }','{ v(n) }','w%d0(n)'%k]))
  o+='export const r%d = { a: w%d1, b: f%d }\n'%(k,k,k)
  return o
def main(r):
  o='import { p, v, w00, w01, w02, f0, r0 } from "./m0"\nimport { w10, w11, w12, f1, r1 } from "./m1"\nlet c = [1].length\n'
  for j in range(5):
    e=r.choice(['w00','w01','w02','w10','w11','w12','f0','f1','r0.a','r1.b','r1.a'])+'(%d)'%r.randint(1,3)
    o+=r.choice(['print(%s)\n','const x{j}: i32 | null = %s\nprint(x{j})\n','print(if c > 1 { %s } else { 3 })\n','print((%s) ?? 1)\n','const y{j} = [%s]\nprint(y{j}.length)\n','function g{j}(): i32 { return %s }\nprint(g{j}())\n','%s\n']).replace('{j}',str(j))%e
  return o
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); m=[lib(r,0),lib(r,1),main(r)]
  for i in range(1,8):
    if i>1:
      k=r.randrange(5)%3; m[k]=[lambda:lib(r,0),lambda:lib(r,1),lambda:main(r)][k]()
    for k,nm in enumerate(['m0','m1','main']): open(f'{p}/{nm}.vl.{i}','w').write(m[k])
