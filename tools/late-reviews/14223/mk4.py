n=300
P=['function f(x) { return x.length }\nconst m = Map()\nm["a"] = f\n','function q(x) { return x.trim() }\nfunction f(x) { return x.length }\nconst m = Map()\nm["a"] = f\nconst k = Map()\nk["a"] = q\n','// a line\nfunction f(x, y) { return x.length + y }\nconst m = Map()\nm["a"] = f\n']
E=['export function e() { return m.length }','export function e(s: i32 | string): i32 { return s as! i32 }','export function e(b: i32): i32 {\n  if b > 2 { __trap__("x") }\n  return 1\n}','function e() { print(m.length) }\ne()','export function e(b: i32): i32 {\n  if b > 2 { __trap__() }\n  return m.length\n}','import { panic } from "std:panic"\nexport function e(b: i32): i32 {\n  if b > 2 { panic("no") }\n  return m.length\n}','print(m.length)\nconst g = m["a"]\nprint(g == null)']
for p in P:
  for e in E:
    n+=1; i=[l for l in e.split('\n') if l.startswith('import')]; r=[l for l in e.split('\n') if not l.startswith('import')]
    open(f'{n}.vl','w').write('\n'.join(i)+('\n' if i else '')+p+'\n'.join(r)+'\n')
