# far.py DIR : kept builds where a function's type changes in module a, b (and mid) hand it on, and c tests it with `is`
import os,sys
D=sys.argv[1]
G=['(x: i32) => x + 1','(x: string) => x.length','(x: i32) => "s\\{x}"','() => 7','(x: i32) => x + 2','(x: string) => x.length + 1']
N=['function g(x: i32): i32 { return x + 1 }','function g(x: string): i32 { return x.length }','function g(x: i32): string { return "s\\{x}" }','function g(): i32 { return 7 }','function g(x: i32): i32 { return x + 2 }','function g(x) { return x }']
order=[0,1,0,2,3,1,4,5,0]
hand={ # b's text; what c gets
 'ret':('export function get() { return g }','get()'),
 'arg':('export function get(v) { return v }\nexport function mk() { return get(g) }','mk()'),
 'rec':('export function get() { return { f: g, n: 1 } }','get()'),
 'list':('export function get() { return [g] }','get()'),
 'const':('export const held = g','held'),
 'crec':('export const held = { f: g }','held'),
 'clist':('export const held = [g]','held'),
 'two':('function other(x: string): i32 { return 0 }\nexport function get(b: boolean) { return if b { g } else { other } }','get(true)'),
 'null':('export function get(b: boolean) { return if b { g } else { null } }','get(true)'),
 'wrap':('export function get() { return (x: i32) => 3 }\nexport function call(f) { return f(g) }','call((v) => v)'),
 'gen':('export function id<T>(x: T): T { return x }\nexport function get() { return id(g) }','get()'),
}
T={'plain':'v is F','rec':'v is { f: F }','list':'v is F[]'}
for src in('named','lambda'):
 for hn,(b,e) in hand.items():
  for depth in(1,2):
   for via in('direct','param'):
    d=f'{D}/{src}_{hn}_{depth}_{via}'; os.makedirs(d,exist_ok=True)
    for k,i in enumerate(order,1):
     a=('export '+N[i]) if src=='named' else 'export const g = '+G[i]
     open(f'{d}/a.vl.{k}','w').write(a+'\n')
    names=[w.split('(')[0].split()[0] for w in [e]]
    imp=names[0]
    if depth==1: open(d+'/b.vl.1','w').write('import { g } from "./a"\n'+b+'\n')
    else:
     open(d+'/b0.vl.1','w').write('import { g } from "./a"\n'+b+'\n')
     w={'(':f'export function m() {{ return {e} }}'}.get('(' ,'')
     open(d+'/b.vl.1','w').write(f'import {{ {imp} }} from "./b0"\nexport function m() {{ return {e} }}\n'); imp,e2='m','m()'
    ee=e if depth==1 else 'm()'
    kind='rec' if 'rec' in hn else 'list' if 'list' in hn else 'plain'
    t=T[kind]; use={'plain':'v','rec':'v.f','list':'v[0]'}[kind]
    c=f'import {{ {imp} }} from "./b"\ntype F = (x: i32) => i32\ntype S = (x: string) => i32\n'
    body=f'if {t} {{ print({use}(4)) }} else {{ print("not F") }}\n  print({t.replace("F","S")})'
    if via=='direct': c+=f'export function see() {{\n  const v = {ee}\n  {body}\n}}\nsee()\n'
    else: c+=f'function look(v) {{\n  {body}\n}}\nlook({ee})\n'
    open(d+'/main.vl.1','w').write(c)
