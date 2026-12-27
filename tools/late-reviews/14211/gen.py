# gen.py FROM TO DIR : random programs with JavaScript twins (main.vl, main.mjs): loop variables that functions share and write,
# functions put in lists, maps and records through second names, at written and unwritten types, block values, writes through ( )
import random,sys,os
a,z,D=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
class G:
  def __init__(s,r): s.r=r; s.v=[]; s.j=[]; s.n=0
  def o(s,v,j=None): s.v.append(v); s.j.append(v if j is None else j)
  def nm(s,p='x'): s.n+=1; return p+str(s.n)
def fn(g,extra=()):
  r=g.r; k=r.randint(1,9)
  c=[('inc','inc'),('dbl','dbl'),(f'mk({k})',f'mk({k})'),(f'(x: i32) => x + {k}',f'(x) => x + {k}'),(f'up({k})',f'up({k})')]
  c+=list(extra)
  return r.choice(c)
def loops(g):
  r=g.r; fs=g.nm('fs'); ty=r.random()<.6
  g.o(f'const {fs}: (() => i32)[] = []',f'const {fs} = []')
  kind=r.randint(0,4); i=g.nm('i'); k=g.nm('k')
  L=[str(r.randint(0,9)) for _ in range(r.randint(1,4))]
  if kind==0: hv=f'for {i} in [{", ".join(L)}] {{'; hj=f'for (let {i} of [{", ".join(L)}]) {{'
  elif kind==1: hv=f'for {i}, {k} in [{", ".join(L)}] {{'; hj=f'for (let [{k}, {i}] of [{", ".join(L)}].entries()) {{'
  elif kind in(2,3):
    b=r.randint(2,6); s=r.choice([1,1,2]); hv=f'for {i} in 0 until {b}'+(f' step {s}' if s>1 else '')+' {'; hj=f'for (let {i} = 0; {i} < {b}; {i} += {s}) {{'
  else: t='abcd'[:r.randint(1,4)]; hv=f'for {i} in "{t}" {{'; hj=f'for (let {i} of [...("{t}")].map(c => c.charCodeAt(0))) {{'
  g.o(hv,hj)
  guard=f'if guard() {{ break }}'; g.o('  '+guard,f'  if (guard()) {{ break }}')
  vs=[i]+([k] if kind==1 else [])
  w=g.nm('w')
  st=[]
  for _ in range(r.randint(2,5)):
    x=r.choice(vs); c=r.randint(1,3); q=r.randint(0,9)
    if q<=1: g.o(f'  {x} = {x} + {c}')
    elif q==2: g.o(f'  {fs}.push(() => {x})')
    elif q==3: g.o(f'  {fs}.push(() => {{\n    {x} += {c}\n    return {x}\n  }})')
    elif q==4: h=g.nm('h'); g.o(f'  const {h} = () => {{ {x} = {x} + {c} }}\n  {h}()')
    elif q==5: h=g.nm('h'); g.o(f'  function {h}() {{\n    ({x}) += {c}\n    return {x} * 2\n  }}\n  print({h}())')
    elif q==6: g.o(f'  print({x})')
    elif q==7: g.o(f'  if {x} % 2 == 0 {{ continue }}',f'  if ({x} % 2 == 0) {{ continue }}')
    elif q==8: g.o(f'  if {fs}.length > 0 {{ print({fs}[0]()) }}',f'  if ({fs}.length > 0) {{ print({fs}[0]()) }}')
    else: y=g.nm('y'); g.o(f'  let {y} = {x} * 2\n  {fs}.push(() => {{\n    {y} += {x}\n    return {y}\n  }})')
  g.o('}'); g.o(f'for f in {fs} {{ print(f()) }}\nfor f in {fs} {{ print(f()) }}',f'for (const f of {fs}) {{ print(f()) }}\nfor (const f of {fs}) {{ print(f()) }}')
def lists(g):
  r=g.r; x=g.nm('l'); y=g.nm('m'); f1,f2,f3=fn(g),fn(g),fn(g); W='((x: i32) => i32)'
  t=r.choice(['',f': {W}[]'])
  g.o(f'const {x}{t} = [{f1[0]}, {f2[0]}]',f'const {x} = [{f1[1]}, {f2[1]}]')
  t2=r.choice(['',f': {W}[]',f': {W}[]']); g.o(f'const {y}{t2} = {x}',f'const {y} = {x}')
  q=r.randint(0,6)
  if q==0: g.o(f'{y}[{r.randint(0,1)}] = {f3[0]}',f'{y}[{r.randint(0,1)}] = {f3[1]}') if False else (lambda ix:g.o(f'{y}[{ix}] = {f3[0]}',f'{y}[{ix}] = {f3[1]}'))(r.randint(0,1))
  elif q==1: g.o(f'{y}.push({f3[0]})',f'{y}.push({f3[1]})')
  elif q==2: g.o(f'put({y}, {f3[0]})',f'put({y}, {f3[1]})')
  elif q==3: p=g.nm('p'); g.o(f'function {p}(l: {W}[], g: {W}) {{ l[1] = g }}\n{p}({x}, {f3[0]})',f'function {p}(l, g) {{ l[1] = g }}\n{p}({x}, {f3[1]})')
  elif q==4: p=g.nm('p'); g.o(f'const {p}: {W} = {f3[0]}\n({y}[0]) = {p}',f'const {p} = {f3[1]};\n({y}[0]) = {p}')
  elif q==5: p=g.nm('p'); g.o(f'const {p} = () => {{ {y}[0] = {f3[0]} }}\n{p}()',f'const {p} = () => {{ {y}[0] = {f3[1]} }}\n{p}()')
  for v in (x,y): g.o(f'for f in {v} {{ print(f({r.randint(1,5)})) }}' if False else f'print({v}[0](3))\nprint({v}[{v}.length - 1](4))')
def recs(g):
  r=g.r; x=g.nm('r'); y=g.nm('s'); f1,f2=fn(g),fn(g); W='(x: i32) => i32'
  nul=r.random()<.3; T=f'({W}) | null' if nul else W
  g.o(f'const {x}{r.choice(["",f": {{ f: {T} }}"])} = {{ f: {f1[0]} }}',f'const {x} = {{ f: {f1[1]} }}')
  g.o(f'const {y}{r.choice(["",f": {{ f: {T} }}"])} = {x}',f'const {y} = {x}')
  g.o(f'{r.choice([y,x])}.f = {f2[0]}' if False else f'{y}.f = {f2[0]}',f'{y}.f = {f2[1]}')
  for v in(x,y):
    h=g.nm('h'); g.o(f'const {h} = {v}.f\nif {h} != null {{ print({h}(5)) }}',f'const {h} = {v}.f\nif ({h} != null) {{ print({h}(5)) }}')
def maps(g):
  r=g.r; x=g.nm('q'); y=g.nm('u'); f1,f2=fn(g),fn(g); W='(x: i32) => i32'
  t=r.choice(['',f'<string, {W}>']) ; g.o(f'const {x} = Map{t}()\n{x}["a"] = {f1[0]}',f'const {x} = new Map()\n{x}.set("a", {f1[1]})')
  g.o(f'const {y}{r.choice(["",f": Map<string, {W}>"])} = {x}\n{y}["{r.choice("ab")}"] = {f2[0]}'.replace('\n','\n',1),None) if False else None
  k=r.choice('ab'); g.o(f'const {y}{r.choice(["",f": Map<string, {W}>"])} = {x}\n{y}["{k}"] = {f2[0]}',f'const {y} = {x}\n{y}.set("{k}", {f2[1]})')
  h=g.nm('h'); g.o(f'const {h} = {x}["a"]\nif {h} != null {{ print({h}(6)) }}',f'const {h} = {x}.get("a")\nif ({h} != null) {{ print({h}(6)) }}')
def unions(g):
  r=g.r; x=g.nm('e'); f1,f2,f3=fn(g),fn(g),fn(g); W='((x: i32) => i32)'; c=g.nm('c')
  g.o(f'let {c}: {W} = {f1[0]}',f'let {c} = {f1[1]}')
  b=r.choice(['yes()','no()']); e=r.choice([c,f3[0]]); ej=e if e==c else f3[1]
  g.o(f'let {x} = if {b} {{ {c} }} else {{ {f2[0]} }}',f'let {x} = {b} ? {c} : {f2[1]}'); 
  q=r.randint(0,3)
  if q==1: g.o(f'const {x}n = if {b} {{ {x} }} else {{ null }}\nif {x}n != null {{ print({x}n(2)) }} else {{ print("n") }}',f'const {x}n = {b} ? {x} : null\nif ({x}n != null) {{ print({x}n(2)) }} else {{ print("n") }}')
  if q==2: g.o(f'const {x}s = if {b} {{ {x} }} else {{ "t" }}\nif {x}s is string {{ print({x}s) }} else {{ print({x}s(2)) }}',f'const {x}s = {b} ? {x} : "t"\nif (typeof {x}s == "string") {{ print({x}s) }} else {{ print({x}s(2)) }}')
  if q==3: g.o(f'const {x}l = [{x}, {e}]\nfor f in {x}l {{ print(f(1)) }}',f'const {x}l = [{x}, {ej}]\nfor (const f of {x}l) {{ print(f(1)) }}')
  g.o(f'print({x}(7))')
def blocks(g):
  r=g.r; x=g.nm('b'); y=g.nm('t'); k=r.randint(1,9)
  g.o(f'let {x} = {k}\n({x}) = {x} + 1\n(({x})) += 2\nprint({x})',f'let {x} = {k};\n({x}) = {x} + 1;\n(({x})) += 2\nprint({x})')
  g.o(f'const {y} = {{ v: {k} }};\n({y}).v = {k+1}\n({y}.v) += 1\nprint({y}.v)'.replace('};','}'),f'const {y} = {{ v: {k} }};\n({y}).v = {k+1};\n({y}.v) += 1\nprint({y}.v)')
P='function inc(x: i32) { return x + 1 }\nfunction dbl(x: i32) { return x * 2 }\nfunction mk(n: i32) { return (x: i32) => x - n }\nfunction up(n: i32) {\n  let c = n\n  return (x: i32) => {\n    c += x\n    return c\n  }\n}\nfunction put(l, g) { l[0] = g }\nlet spent = 0\nfunction guard(): boolean {\n  spent += 1\n  return spent > 60\n}\nfunction yes(): boolean { return spent < 100000 }\nfunction no(): boolean { return spent > 100000 }\n'
import re
PJ='const print = (x) => console.log(String(x))\n'+re.sub(r'\): (boolean|i32)',')',re.sub(r': i32','',P)).replace(': boolean','')
for s in range(a,z+1):
  r=random.Random(s); g=G(r); inside=r.random()<.4
  for _ in range(r.randint(1,3)): r.choice([loops,loops,lists,lists,recs,maps,unions,blocks])(g)
  v='\n'.join(g.v); j=';\n'.join(g.j)
  if inside: v='function go() {\n'+v+'\n}\ngo()\n'; j='function go() {\n'+j+'\n}\ngo()\n'
  p=f'{D}/{s}'; os.makedirs(p,exist_ok=True); open(p+'/main.vl','w').write(P+v+'\n'); open(p+'/main.mjs','w').write(PJ+j.replace('{;','{')+'\n')
