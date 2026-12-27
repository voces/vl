# fn.py FIRST COUNT DIR: programs of up to three modules with inner functions read by name in other inner functions, and variables
# that hold one of several functions, some of which write; each folder has main.vl, its modules, and a JavaScript twin (js/*.mjs)
import random,sys,os,re
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
class G:
  def __init__(s,r): s.r=r; s.k=0
  def nm(s,p='v'): s.k+=1; return f'{p}{s.k}'
  def expr(s,sc,depth=0):
    r=s.r; ints=[v for v,t in sc.items() if t in('i','I')]; fs=[v for v,t in sc.items() if t in('f','F')]; mk=[v for v,t in sc.items() if t=='m']
    c=r.random()
    if c<.35 and ints: return r.choice(ints)
    if c<.62 and fs and depth<2: return f'{r.choice(fs)}({s.expr(sc,depth+1)})'
    if c<.7 and mk and depth<2: return f'{r.choice(mk)}({s.expr(sc,depth+1)})({s.expr(sc,depth+1)})'
    if c<.85 and depth<2: return f'({s.expr(sc,depth+1)} {r.choice("+-")} {s.expr(sc,depth+1)})'
    return str(r.randrange(0,9))
  def fval(s,sc,lvl):
    r=s.r; fs=[v for v,t in sc.items() if t in('f','F')]; mk=[v for v,t in sc.items() if t=='m']
    c=r.random()
    if c<.65 and fs: return r.choice(fs)
    if c<.75 and mk: return f'{r.choice(mk)}({s.expr(sc,1)})'
    p=s.nm('p'); sc2=dict(sc); sc2[p]='i'; b=s.block(sc2,lvl+1,1) if r.random()<.4 and lvl<3 else ''
    return f'({p}: i32) => {{\n{b}\nreturn {s.expr(sc2,1)}\n}}' if b else f'({p}: i32) => {s.expr(sc2,1)}'
  def block(s,sc,lvl,size):
    # statements that may extend sc
    return '\n'.join(s.stmt(sc,lvl) for _ in range(size))
  def stmt(s,sc,lvl):
    r=s.r; c=r.random(); W=[v for v,t in sc.items() if t=='I']; FW=[v for v,t in sc.items() if t=='F']
    if c<.12: v=s.nm(); t=s.expr(sc); sc[v]='I'; return f'let {v} = {t}'
    if c<.2 : v=s.nm('o'); t=s.fval(sc,lvl); sc[v]='F'; return f'let {v} = {t}'
    if c<.27: v=s.nm('c'); t=s.fval(sc,lvl); sc[v]='f'; return f'const {v} = {t}'
    if c<.4 and W: v=r.choice(W); return f'{v} = {s.expr(sc)}'
    if c<.52 and FW: v=r.choice(FW); return f'{v} = {s.fval(sc,lvl)}'
    if c<.6: return f'print({s.expr(sc)})'
    if c<.68 and W:
      v=r.choice(W); return f'if {v} > {r.randrange(5)} {{\n{s.block(dict(sc),lvl,1)}\n}} else {{\n{s.block(dict(sc),lvl,1)}\n}}'
    if c<.74 and W:
      # a fact that a call may end
      v=r.choice(W); return f'if {v} == {r.randrange(4)} {{ {s.expr(sc)+"" if False else "print("+s.expr(sc)+")"}\nprint({v}) }}'
    if lvl<3: return s.func(sc,lvl)
    return f'print({s.expr(sc)})'
  def func(s,sc,lvl,ex=''):
    r=s.r; f=s.nm('f' if r.random()<.6 else 'm'); p=s.nm('p'); sc2=dict(sc); sc2[p]='I' if r.random()<.4 else 'i'
    if f[0]=='m':
      b=s.block(sc2,lvl+1,r.randrange(1,4)); ret=s.fval(sc2,lvl+1); sc[f]='m'
      if ex or r.random()<.5: t=''
      else: t=': (i32) => i32'
      return f'{ex}function {f}({p}: i32){t} {{\n{b}\nreturn {ret}\n}}'
    b=s.block(sc2,lvl+1,r.randrange(1,4)); ret=s.expr(sc2); sc[f]='f'
    return f'{ex}function {f}({p}: i32): i32 {{\n{b}\nreturn {ret}\n}}'
def js(t):
  t=re.sub(r'\): \(i32\) => i32 \{',') {',t); t=re.sub(r'\): i32 \{',') {',t); t=t.replace(': i32',''); t=re.sub(r'\bprint\(','P(',t)
  t=re.sub(r'if (v\d+) (>|==) (\d+) \{',r'if (\1 \2 \3) {',t); t=re.sub(r'if (p\d+) (>|==) (\d+) \{',r'if (\1 \2 \3) {',t)
  return re.sub(r'from "\./(\w+)"',r'from "./\1.mjs"',t)
for sd in range(a,a+n):
  r=random.Random(sd); g=G(r); q=f'{d}/{sd}'; os.makedirs(q+'/js',exist_ok=True); mods=['low','mid','main'] if r.random()<.6 else ['low','main']; ex=[]; F={}
  for m in mods:
    sc={}; head=''
    for mm,names in ex:
      if names and (m=='main' or r.random()<.8):
        head+=f'import {{ {", ".join(names)} }} from "./{mm}"\n'
        for x in names: sc[x]='m' if x[0]=='m' else 'f'
    body=[]; mine=[]
    if m!='main':
      for _ in range(r.randrange(1,3)):
        if r.random()<.4: body.append(g.stmt(sc,1) if r.random()<.0 else f'let {(v:=g.nm())} = {r.randrange(5)}'); sc[v]='I'
        t=g.func(sc,0,'export '); body.append(t); mine.append(re.match(r'export function (\w+)',t).group(1))
      ex.append((m,mine))
    else:
      for _ in range(r.randrange(3,7)): body.append(g.stmt(sc,0))
      for v,t in list(sc.items()):
        if t in 'fF': body.append(f'print({v}(1))\nprint({v}(2))')
        if t=='m': body.append(f'const {(z:=g.nm("z"))} = {v}(3)\nprint({z}(1))\nprint({z}(2))')
    F[m]=head+'\n'.join(body)+'\n'
  for m,t in F.items():
    open(f'{q}/{m}.vl','w').write(t); open(f'{q}/js/{m}.mjs','w').write(('const P = (x) => { if (++globalThis.N > 3000) process.exit(9); console.log(String(x | 0)) }\nglobalThis.N ??= 0\n')+js(t))
