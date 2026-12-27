import os,random,sys,re
seed0,n,out=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
# Each function: name -> list of variants (text). All consistent by name so edits swap variants.
V={}
def f(name,*vs): V[name]=list(vs)
# types module
T=[ 'export type Id = i32\nexport type Node = { v: i32, next: Node | null }\nexport type Opt = i32 | null\nexport type Shp = { k: "a", r: i32 } | { k: "b", s: string }\nexport type Bx = new { a: i32, f: (i32) => i32 }\nexport get dbl(self: Bx): i32 { return self.a * 2 }',
    'export type Id = i32 | null\nexport type Node = { v: i32, next: Node | null }\nexport type Opt = i32 | null\nexport type Shp = { k: "a", r: i32 } | { k: "b", s: string }\nexport type Bx = new { a: i32, f: (i32) => i32 }\nexport get dbl(self: Bx): i32 { return self.a * 2 }',
    'export type Id = string\nexport type Node = { v: i32, next: Node | null, w: i32 }\nexport type Opt = i32 | null\nexport type Shp = { k: "a", r: i32 } | { k: "b", s: string }\nexport type Bx = new { a: i32, f: (i32) => i32 }\nexport get dbl(self: Bx): i32 { return self.a * 2 }',
    'export type Id = i32\nexport type Node = { v: i32, next: Node | null }\nexport type Opt = i32\nexport type Shp = { k: "a", r: i32 } | { k: "b", s: string } | { k: "c" }\nexport type Bx = new { a: i32, f: (i32) => i32 }\nexport get dbl(self: Bx): i32 { return self.a * 2 }',
    'type Hid = i32\nexport type Id = Hid\nexport type Node = { v: i32, next: Node | null }\nexport type Opt = Hid | null\nexport type Shp = { k: "a", r: i32 } | { k: "b", s: string }\nexport type Bx = new { a: i32, f: (i32) => i32 }\nexport get dbl(self: Bx): i32 { return self.a * 3 }']
C=['export const K = 2\nexport const NAME = "n"','export const K = 3\nexport const NAME = "n"','export const K = 2.5\nexport const NAME = "n"','export const K = 2\nexport const NAME = "zz"','export let K = 2\nexport const NAME = "n"\nexport function bump() { K += 1 }']
LOW={
 'isId':['(x: i32 | string | null) { return x is Id }','(x: i32 | string | null) { return !(x is Id) }','(x: i32 | string | null): boolean { return x is Id }','(x: i32 | string | null) { print("t")\n return x is Id }'],
 'has':['(x: Opt) { return x != null }','(x: Opt) { return x == null }','(x: Opt) { return x is i32 }','(x: Opt): boolean { return true }'],
 'narrow':['(x: i32 | null) {\n  if has(x) { return () => { const g = () => x\n return g() } }\n  return () => 0\n}','(x: i32 | null) {\n  if has(x) { const g = () => (() => x)\n return () => g()() }\n  return () => 0\n}','(x: i32 | null) {\n  if x == null { return () => K }\n  return () => x + K\n}'],
 'later':['(x: i32 | string | null) {\n  if !isId(x) { return { get: () => 0, up: () => {} } }\n  let c = 0\n  return { get: () => c, up: () => { c += 1\n print(x) } }\n}','(x: i32 | string | null) {\n  let c = K\n  function up() { c += 1 }\n  function get() { return c }\n  if isId(x) { up() }\n  return { get, up }\n}'],
 'cell':['(z) {\n  let c = z\n  return { put: (x) => { c = x }, get: () => c }\n}','(z) {\n  let c = [z]\n  return { put: (x) => { c.push(x) }, get: () => c[0] }\n}','(z) {\n  let c = z\n  return { put: (x) => { c = x }, get: () => { const go = () => c\n return go() } }\n}'],
 'deep':['(n: i32) {\n  return (m: i32) => {\n    const q = n + K\n    return (x: i32) => {\n      const go = (y: i32) => y + q + m\n      return go(x)\n    }\n  }\n}','(n: i32) {\n  function a(m: i32) {\n    function b(x: i32) { return if x > n { x } else { b(x + m) } }\n    return b\n  }\n  return a\n}','(n: i32) {\n  return (m: i32) => (x: i32) => x + n * m\n}'],
 'poly':['<T>(v: T) {\n  const w = [v]\n  return () => { const h = () => w[0]\n return h() }\n}','<T>(v: T) {\n  return () => v\n}','<T>(v: T) {\n  function inner(d: i32): T { return if d > 0 { inner(d - 1) } else { v } }\n  return () => inner(K as i32)\n}'],
 'tag':['(s: Shp) {\n  if s.k == "a" { return () => s.r }\n  return () => 0\n}','(s: Shp) {\n  const f = () => if s.k == "b" { s.s.length } else { 1 }\n  return f\n}','(s: Shp) {\n  return () => { if s.k != "a" { return 5 }\n const h = () => s.r\n return h() }\n}'],
 'walkn':['(n: Node | null) {\n  let t = 0\n  const go = (m: Node | null) => { if m != null { t += m.v\n go(m.next) } }\n  go(n)\n  return () => t\n}','(n: Node | null) {\n  return () => { const q = n\n if q != null { const z = () => q.v\n return z() }\n return -1 }\n}'],
 'pick':['(b: boolean) { return if b { (x: i32) => x + 1 } else { (x: i32) => x * K } }','(b: boolean) {\n  const o = (x: i32) => x - 1\n  if b { return o }\n  return (x: i32) => o(o(x))\n}'],
 'ap':['(g: (i32) => i32) { return g(3) }','(g: (i32) => i32) { return (() => g(3))() }','(g) { return g(3) }','(g: ((i32) => i32) | null) { return if g == null { 0 } else { g(3) } }'],
 'wrap':['(g) { return (x: i32) => g(x) }','(g: (i32) => i32) { return (x: i32) => g(x) + 1 }','(g) { const r = { g }\n return (x: i32) => r.g(x) }'],
 'getter':['(n: i32) { return { val: n + 1, f: () => n } }','(n: i32) {\n let c = n\n return { val: c, f: () => { c += 1\n return c } } }'],
 'own':['(n: i32) {\n  const b: Bx = { a: n, f: (x: i32) => x + n }\n  return () => b.dbl\n}','(n: i32) {\n  const b: Bx = { a: n, f: (x: i32) => x * K }\n  return () => b.f(b.dbl)\n}'],
}
del LOW['later']; del LOW['cell']; DEP.pop('later',None) if 'DEP' in dir() else None
LOW['getter']=LOW['getter'][:1]; LOW['walkn']=LOW['walkn'][1:]
LOW['loop']=['(n: i32) {\n  let a = 1\n  const out = []\n  for i in 0 until 3 { out.push((x: i32) => x + i * n) }\n  return (x: i32) => out[a](x)\n}','(n: i32) {\n  let last: i32 | null = null\n  let t = 0\n  for i in 0 until n { if last != null { t += last }\n last = i }\n  const s = t\n  return (x: i32) => { const h = () => (() => s + x)\n return h()() }\n}']
LOW['chain']=['(n) { return { v: n, next: (g) => () => g(n) } }','(n) { return { v: n, next: (g) => { const r = g(n)\n return () => r } } }']
DEP={'narrow':['has']}
def uses(t):
  return set(re.findall(r'\b[A-Za-z]\w*\b',re.sub(r'"[^"]*"','',t)))
def fex(r,h,d=0):
  c=['((x: i32) => x + %d)'%r.randint(1,9)]
  if 'deep' in h: c+=['deep(%d)(%d)'%(r.randint(1,4),r.randint(1,4))]*2
  if 'loop' in h: c+=['loop(%d)'%r.randint(1,4)]*2
  if 'pick' in h: c+=['pick(%s)'%r.choice(['true','false'])]*2
  if 'wrap' in h and d<2: c+=['wrap(%s)'%fex(r,h,d+1)]*2
  for x in h:
    if x[0]=='F': c+=[x+'()']*2
  return r.choice(c)
def vex(r,h):
  c=[]
  n=r.randint(1,9); a=r.choice([str(n),'null','"s"'])
  if 'narrow' in h: c.append('narrow(%s)()'%r.choice([str(n),'null']))
  if 'later' in h: c.append('later(%s).get()'%a)
  if 'cell' in h: c.append('cell(%s).get()'%r.choice(['1','1.5','"s"']))
  if 'poly' in h: c+=['poly(%s)()'%r.choice(['1','"s"','2.5'])]*2
  if 'tag' in h: c.append('tag(%s)()'%r.choice(['{ k: "a", r: 4 }','{ k: "b", s: "xy" }']))
  if 'walkn' in h: c.append('walkn(%s)()'%r.choice(['null','{ v: 1, next: { v: 2, next: null } }']))
  if 'ap' in h: c+=['ap(%s)'%fex(r,h)]*3
  if 'getter' in h: c.append('getter(%d).%s'%(n,r.choice(['val','f()'])))
  if 'chain' in h: c+=['chain(%s).next(%s)()'%(r.choice([str(n),'%d'%n]),fex(r,h)),'chain(%s).next((k: (i32) => i32) => k(2))()'%fex(r,h),'chain(%s).next((k) => () => k(2))()()'%fex(r,h)]
  if 'own' in h: c.append('own(%d)()'%n)
  if 'isId' in h: c.append('isId(%s)'%a)
  for x in h:
    if x[0]=='G': c+=[x+'()']*2
  c.append(fex(r,h)+'(%d)'%n)
  return r.choice(c)
def midfn(r,k,h):
  t=r.randint(0,9)
  if t<3: return 'F','() { return %s }'%fex(r,h)
  if t<5: return 'G','() { return %s }'%vex(r,h)
  if t==5: return 'G','() {\n  const a = %s\n  const b = () => a\n  return b()\n}'%vex(r,h)
  if t==99: return 'F','() {\n  const g = %s\n  let c = %d\n  return (x: i32) => { c += 1\n const z = () => g(x + c)\n return z() }\n}'%(fex(r,h),r.randint(1,5))
  if t==7 and 'cell' in h: return 'G','() {\n  const c = cell(%s)\n  c.put(%s)\n  return c.get()\n}'%('1',r.choice(['2','4','3']))
  if t==8 and 'later' in h: return 'G','() {\n  const c = later(%s)\n  c.up()\n  return c.get()\n}'%r.choice(['1','null','"x"'])
  return 'F','() {\n  const u: ((i32) => i32) | null = %s\n  if u == null { return (x: i32) => x }\n  const g = () => u\n  return g()\n}'%fex(r,h)
def mainst(r,h,j):
  t=r.randint(0,12); n=r.randint(1,9)
  if t<4: return 'print(%s)'%vex(r,h)
  if t==4: return 'const a%d: ((i32) => i32) | ((i32) => string) = %s\nif a%d is (i32) => i32 { print(a%d(%d)) } else { print("o") }'%(j,fex(r,h),j,j,n)
  if t==5: return 'const a%d: ((i32) => i32)[] = [%s, %s]\nfor x in a%d { print(x(%d)) }'%(j,fex(r,h),fex(r,h),j,n)
  if t==6: return 'const a%d = { p: %s, q: %s }\nprint(a%d.p(%d))\nprint(a%d.q)'%(j,fex(r,h),vex(r,h),j,n,j)
  if t==7 and 'cell' in h: return 'const c%d = cell(%s)\nc%d.put(%s)\nprint(c%d.get())'%(j,r.choice(['1','null']),j,r.choice(['2','"q"','2.5']),j)
  if t==8 and 'later' in h: return 'const c%d = later(1)\nc%d.up()\nfor i in 0 until 2 { c%d.up() }\nprint(c%d.get())'%(j,j,j,j)
  if t==9: return 'const a%d = if %s { %s } else { %s }\nprint(a%d(%d))'%(j,r.choice(['K > 2','true']),fex(r,h),fex(r,h),j,n)
  if t==10 and r.random()<.4: return 'const s%d: string = %s'%(j,r.choice([fex(r,h),vex(r,h)]))
  if t==11: return 'let g%d = %s\nfunction r%d() { return (() => g%d(%d))() }\nprint(r%d())'%(j,fex(r,h),j,j,n,j)
  if t==12: return 'const f%d = %s\nconst w%d = () => () => f%d(%d)\nprint(w%d()())'%(j,fex(r,h),j,j,n,j)
  return 'print(%s)'%vex(r,h)
for s in range(seed0,seed0+n):
  r=random.Random(s); d=f'{out}/s{s:05}'; os.makedirs(d,exist_ok=True)
  names=list(LOW); r.shuffle(names); names=names[:r.randint(3,9)]
  names+=[x for x in ('chain','loop') if x not in names]
  for x in list(names):
    for y in DEP.get(x,[]):
      if y not in names: names.append(y)
  home={x:'l0' if x in('has','isId') else 'l1' if x in DEP else r.choice(['l0','l1']) for x in names}
  var={x:r.randrange(len(LOW[x])) for x in names}
  st={'ty':T[0],'cfg':C[0]}
  re_=r.random()<.5  # through a re-export module, some renamed
  ring=False
  mids={'m0':[],'m1':[]}
  h=list(names)
  for k in (0,1):
    hh=h if k==0 or r.random()<.5 else names
    for j in range(r.randint(2,4)):
      p,t=midfn(r,k,hh); nm=f'{p}{k}{j}'; mids[f'm{k}'].append([nm,t,list(hh)]); hh=hh+[nm]
    h=h+[x[0] for x in mids[f'm{k}']]
  mainb=lambda hs:[mainst(r,hs,j) for j in range(r.randint(2,5))]
  mb=mainb(h); ob=mainb(h)
  def imp(body,me):
    u=uses(body); g={}
    for x in ['Id','Node','Opt','Shp','Bx']:
      if x in u: g.setdefault('ty',[]).append(x)
    for x in ['K']:
      if x in u: g.setdefault('cfg',[]).append(x)
    for x in names:
      if x in u and home[x]!=me: g.setdefault('via' if re_ and me[0] in 'mo' else home[x],[]).append(('z_'+x+' as '+x) if re_ and me[0] in 'mo' and ord(x[0])%2 else x)
    for k in mids:
      for x in mids[k]:
        if x[0] in u and k!=me: g.setdefault(k,[]).append(x[0])
    return ''.join(f'import {{ {", ".join(v)} }} from "./{k}"\n' for k,v in g.items())+body+'\n'
  def render():
    o={'ty':st['ty']+'\n','cfg':st['cfg']+'\n'}
    for l in ('l0','l1'):
      b='\n'.join(f'export function {x}'+LOW[x][var[x]] for x in names if home[x]==l) or 'export const Z = 1'
      if ring and l=='l0': b+='\nexport function ringy(n: i32) { return if n <= 0 { () => 0 } else { ringz(n - 1) } }'
      if ring and l=='l1': b+='\nexport function ringz(n: i32): () => i32 { return ringy(n - 1) }'
      t=imp(b,l)
      if ring: t=('import { ringz } from "./l1"\n' if l=='l0' else 'import { ringy } from "./l0"\n')+t
      o[l]=t
    if re_: o['via']=''.join(f'export {{ {x} as z_{x} }} from "./{home[x]}"\n' if ord(x[0])%2 else f'export {{ {x} }} from "./{home[x]}"\n' for x in names)
    for k in mids: o[k]=imp('\n'.join(f'export function {x[0]}{x[1]}' for x in mids[k]),k)
    o['main']=imp('\n'.join(mb),'main'); o['other']=imp('\n'.join(ob),'other')
    return o
  cur={}
  def write(i):
    for k,t in render().items():
      if cur.get(k)!=t: open(f'{d}/{k}.vl.{i}','w').write(t); cur[k]=t
  write(1)
  for i in range(2,r.randint(5,7)+1):
    open(f'{d}/entry.{i}','w').write(r.choice(['main.vl','main.vl','other.vl']))
    k=r.random()
    if k<.12: st['ty']=r.choice(T)
    elif k<.24: st['cfg']=r.choice([C[0],C[1],C[3],C[4]])
    elif k<.55: x=r.choice(names); var[x]=r.randrange(len(LOW[x]))
    elif k<.72:
      m=r.choice(['m0','m1']); x=r.choice(mids[m])
      for _ in range(20):
        p,t=midfn(r,0,x[2])
        if p==x[0][0]: x[1]=t; break
    elif k<.9: mb=mainb(h)
    write(i)
