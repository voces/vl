# joins.py FROM TO DIR : one file each with a match, if chain, ?? or nested choice of constants and typed numbers at several places; prints what `is` says
import random,sys,os
a,z,D=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]; os.makedirs(D,exist_ok=True)
P='const i: i32 = 7\nconst l: i64 = 8\nconst d: f64 = 9.5\nconst f: f32 = 1.5\nconst n: i32 | null = null\nfunction pick(k: i32): i32 { return k }\n'
def leaf(r,w): 
  t=['1','30','2.5','0.5','-3','-2.5','i','d','300','1e3','(1)','2.0']
  if w>1: t+=['l','3000000000']
  if w>2: t+=['f','16777217']
  if w>3: t+=['null','"t"']
  return r.choice(t)
def ch(r,w,dep):
  if dep==0 or r.random()<.35: return leaf(r,w)
  k=r.randint(0,4); A=[ch(r,w,dep-1) for _ in range(4)]; m=r.randint(2,4)
  if k==0: return 'match pick(K) { '+', '.join(f'{j} => {A[j]}' for j in range(m-1))+f', _ => {A[m-1]} }}'
  if k==1: return 'if K == 0 { '+A[0]+' } else if K == 1 { '+A[1]+' } else { '+A[2]+' }'
  if k==2: return 'if K < 1 { '+A[0]+' } else { '+A[1]+' }'
  if k==3: return f'(n ?? {A[0]})' if 'match' not in A[0] and 'if' not in A[0] else A[0]
  return '('+A[0]+')' if 'match' not in A[0] else A[0]
PL=['','','i32 | f64','f64','i64 | f64','f32 | i32','f64 | null','i32 | f64 | string | null','i64 | f32','f32']
def sh(v): return f'print("\\{{{v}}}")'
for s in range(a,z+1):
  r=random.Random(s); w=r.choice([1,1,2,2,3,4]); e=ch(r,w,r.choice([1,1,2])).strip(); pl=r.choice(PL)
  if ('null' in e or '"t"' in e) and pl and 'string' not in pl: pl='i32 | f64 | string | null'
  if ' ' not in e: e='if K < 1 { '+e+' } else { '+leaf(r,w)+' }'
  q=r.randint(0,3); o=P; ann=f': {pl}' if pl else ''
  T='function show(v) {\n  if v is null { print("null") }\n  else if v is string { print("s") }\n  else if v is i32 { print("i32") }\n  else if v is i64 { print("i64") }\n  else if v is f32 { print("f32") }\n  else { print("f64") }\n}\n'
  if q==0: b=f'const x{ann} = {e}\n    show(x)\n    print(x)'
  elif q==1: b=f'const x{f": ({pl})[]" if pl else ""} = [{e}, {leaf(r,w)}]\n    show(x[0])\n    print(x[1])\n    print(x[0])'
  elif q==2: b=f'let x{ann} = {leaf(r,w)}\n    x = {e}\n    show(x)\n    print(x)'
  else: o+=f'function g(K: i32){ann} {{ return {e} }}\n'; b='const x = g(K)\n    show(x)\n    print(x)'
  open(f'{D}/{s}.vl','w').write(o+T+'for K in 0 until 4 {\n    '+b+'\n}\n')
