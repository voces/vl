# ser.py FIRST COUNT DIR : a program gains and loses a mistake, a parse error or a break between good builds; kept messages must equal fresh ones
import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
OK=['const v%d = [1, 2].map((x) => x + %d)\nprint(v%d.length)\n','function f%d(a: i32): i32 { return a * %d }\nprint(f%d(2))\n','const s%d: Set<i32> = Set()\ns%d.add(%d)\nprint(s%d.has(1))\n','type T%d = { a: i32, b: string }\nconst t%d: T%d = { a: %d, b: "q" }\nprint(t%d.b)\n','export function g%d(l: readonly f64[]) { return l.length + %d }\nprint(g%d([1.5]))\n']
BAD=['const b = 1 < 2 < 3\n','function h() {\n  5\n}\nconst q = h()\n','const l = [1.5]\nfunction k(x: f32) {}\nk(l[0])\n','for i in 0 until 3 { print(i) \n','const z = \n','const z = (1 + \nprint(3)\n','print("a)\n','const w = while 1 > 2 { print(1) }\n','function m(x) { return [] as i32[] }\nm(1)\n','const x: i32[][] = [[1]]\nconst y: f64[][] = x\n','const e = 5 as string\n','if 1 { print(2) }\n','let u = 3 }\n','const r = { a: 1, }}\n','print(low2(1))\n','import { nope } from "./low"\n','@x for i in 0 until 2 { break @y }\n','const m2: Map<string, i32> = Map()\nm2.add(1)\n','function lost( { return 1 }\nprint(1)\n']
def piece(r,i):
  s=r.choice(OK); k=s.count('%d'); return s.replace('%d',str(i),k-1 if False else k) 
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True)
  low=[piece(r,i) for i in range(3)]; main=[piece(r,i+5) for i in range(3)]; bl=bm=None
  for i in range(1,9):
    c=r.randint(0,5)
    if i>1:
      if c==0: bl=(r.randint(0,3),r.choice(BAD))
      elif c<=2: bm=(r.randint(0,3),r.choice(BAD))
      elif c==3: bl=bm=None
      elif c==4: low[r.randrange(3)]=piece(r,20+i)
      else: main[r.randrange(3)]=piece(r,30+i); bm=None
    def j(x,b): return ''.join(x[:b[0]]+[b[1]]+x[b[0]:]) if b else ''.join(x)
    open(f'{p}/low.vl.{i}','w').write(j(low,bl)+'export function low1(x: i32) { return x + 1 }\n')
    open(f'{p}/main.vl.{i}','w').write('import { low1 } from "./low"\n'+j(main,bm)+'print(low1(3))\n')
