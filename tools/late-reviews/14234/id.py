# id.py : `===` between every pair of values that hold functions, directly, through a function and after a test
import os
V={'a':'const @ = { f: (x: i32) => x }','b':'const @ = { f: (x: i32) => x + 1 }','c':'const @: { f: (x: i32) => i32 } = { f: (x) => x }','d':'const @ = [(x: i32) => x]','e':'const @: ((x: i32) => i32)[] = [(x) => x + 2]',
'g':'const @ = { f: (x: string) => x }','h':'const @ = { f: (x) => x }','i':'const @ = { f: (x) => x, n: 1 }','j':'const @ = { f: () => 1 }','k':'const @: { f: (x: i32) => i32 } | null = { f: (x: i32) => x }','l':'const @: readonly ((x: i32) => i32)[] = [(x: i32) => x]',
'm':'const @ = { f: (x: i32, y = 2) => x + y }','n':'const @ = { f: (x: i32) => { print(x) } }','o':'const @ = { g: { f: (x: i32) => x } }','p':'const @ = { g: { f: (x: i32) => x * 2 } }','q':'const @ = [(x) => x]','r':'const @: { f: (x: i32) => i32 | null } = { f: (x: i32) => x }',
's':'const @: { f: (x: i32) => i32 } | { k: string } = { f: (x: i32) => x }','t':'const @ = Map<string, (x: i32) => i32>()','u':'const @ = { f: [(x: i32) => x] }','v':'const @ = [{ f: (x: i32) => x }]','w':'const @ = [{ f: (x: i32) => -x }]','x':'const @: { f: (x: i32) => i32, n: i32 } = { f: (x) => x, n: 1 }','y':'const @ = { f: (x: i32): f64 => x }','z':'const @ = { f: inc }'}
P='function inc(x: i32) { return x + 1 }\n'
for a,s in V.items():
  for b,t in V.items():
    if b<a: continue
    o=P+s.replace('@','p')+'\n'+t.replace('@','q')+'\n'
    open(f'{a}{b}1.vl','w').write(o+'print(p === q)\nprint(q !== p)\nprint(p === p)\n')
    open(f'{a}{b}2.vl','w').write(o+'function same(l, r) { return l === r }\nprint(same(p, q))\nprint(same(q, q))\n')
    open(f'{a}{b}3.vl','w').write(o+'const two = if inc(1) == 2 { p } else { q }\nprint(two === p)\nprint(two === q)\n' if a!=b else o+'const z = q\nprint(z === q)\nprint(z === p)\n')
