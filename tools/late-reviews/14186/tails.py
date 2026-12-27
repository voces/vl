# tails.py DIR: bodies that end in each form of expression, for each written result (or none), as a function, a lambda, a method, at a void place; compared with today's compiler (accepts or refuses, and what runs)
import sys,itertools
d=sys.argv[1]; n=0
PRE='type R = { x: i32, y: i32 | null, k: i32[] }\nconst r: R = { x: 1, y: null, k: [4] }\nlet o: R | null = r\nconst l = [7, 8]\nconst m = Map<string, i32>()\nm["a"] = 3\nfunction v() { print("v") }\nfunction one(): i32 { print("one")\n return 1 }\nfunction run(f: () => void) { f()\n print("ran") }\nfunction give(f: () => i32 | null) { print(f() ?? 99) }\nlet c = l.length\n'
T=['r.x','r.y','l[0]','m["a"]','o?.x','3','"s"','null','true','[1]','{ x: 1 }.x','one()','v()','(one())','(v())','l.pop()','if c > 1 { 5 } else { 6 }','if c > 1 { one() } else { 6 }','if c > 1 { v() } else { 6 }','if c > 1 { v() } else { v() }','if c > 1 { one() }','match c { 1 => 4, _ => 5 }','match c { 1 => one(), _ => 5 }','match c { 1 => v(), _ => v() }','() => 1','c + 1','-c','c is i32','c as f64','c = 4','r.x = 5','return one()','return','while c > 9 { c -= 1 }','o?.y ?? 3','one() ?? 3','print(1)','l.push(1)','c += 1','(r.x)','[one()]','[v()]','throwIt()','const q = 1','r.k[0]','`x`' if 0 else '"\\{c}"','one() as f64','v() as f64']
R=['',': i32',': i32 | null',': void',': f64',': string | null']
def w(s):
  global n; n+=1; open(f'{d}/t{n}.vl','w').write(PRE+s+'\n')
for t in T:
  if t=='throwIt()': continue
  for r in R:
    call={'':'f()',': void':'f()'}.get(r,'const z = f()\nprint(1)')
    w(f'function f(){r} {{\n  {t}\n}}\n{call}')
    if r in(': i32',': i32 | null'): w(f'const f = (){r} => {{ {t} }}\n{call}')
    if r in (': i32 | null',): w(f'function f(b: boolean){r} {{\n  if b {{ {t} }} else {{ return 2 }}\n}}\nprint(f(false) ?? 0)'); w(f'function f(b: boolean){r} {{\n  if b {{ return 1 }}\n  {t}\n}}\nprint(f(true) ?? 0)')
  w(f'run(() => {{ {t} }})'); w(f'run(() => {t})'); w(f'give(() => {{ {t} }})'); w(f'give(() => {t})'); w(f'function f(b) {{ if b {{ return 1 }}\n {t} }}\nprint(f(true) ?? 0)')
print(n)
