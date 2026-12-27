# ser.py FIRST COUNT DIR : lib exports a list of functions, mid calls and hands on its elements, main puts functions in; each step changes one of them
import random,sys,os
a,n,d=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
def lib(r):
  o=r.choice(['','// c\n','const zz = 1\n'])
  o+='export const pages = ['+r.choice(['(q) => q','(q) => { const a = q\n return a }','same','(q) => q, (q) => q','(q: i32) => q','(q) => [q]','(q) => 1','(q) => { print("own")\n return q }','(q) => q'])+']\nfunction same(x) { return x }\n'
  o+='export const on = ['+r.choice(['(a, b) => {}','(a, b) => { print("own2") }','(a) => {}','(a, b) => a','(a, b: i32) => {}'])+']\n'
  if r.random()<.5: o+='export function run() { return pages['+r.choice(['0','pages.length - 1'])+']('+r.choice(['3','"s"','[1]'])+') }\n'
  else: o+='export function run() { return 3 }\n'
  return o
def mid(r):
  o='import { pages, on } from "./lib"\n'
  o+=r.choice(['export function last(x) { return pages[pages.length - 1](x) }\n','export function last(x) { return pages[0](x) }\n','export function last(x) { return x }\n','export function last(x) {\n  const y = pages[pages.length - 1](x)\n  return y\n}\n'])
  o+=r.choice(['','pages.push((q) => q)\n','export const f = pages[0]\n'])
  o+=r.choice(['export function tell() { on[on.length - 1](1, 2) }\n','export function tell() { on[0]("a", 3) }\n','export function tell() {}\n'])
  return o
def main(r):
  o='import { pages, on, run } from "./lib"\nimport { last, tell } from "./mid"\n'
  for _ in range(r.randint(0,2)): o+='pages.push('+r.choice(['(q) => q','(q) => { print("main")\n return q }','(q) => { const l = [q]\n return l[0] }','(q: i32) => q + 1','(q) => { const r = { v: q }\n return r.v }','(q) => { if q == 1 { print(1) }\n return q }'])+')\n'
  o+=r.choice(['','on.push((a, b) => { print("m2") })\n','on.push((a, b) => {})\n'])
  o+=''.join(r.sample(['print(last(4))\n','print(last("t"))\n','print(last([1, 2]).length)\n','tell()\n','const w = run()\n','const x = { a: 1 }\nlast(x).a = 7\nprint(x.a)\n','print(pages[pages.length - 1](2.5))\n'],r.randint(2,5)))
  return o
for s in range(a,a+n):
  r=random.Random(s); p=f'{d}/{s}'; os.makedirs(p,exist_ok=True); L,M,X=lib(r),mid(r),main(r)
  for i in range(1,10):
    if i>1:
      q=r.randint(0,2)
      if q==0: L=lib(r)
      elif q==1: M=mid(r)
      else: X=main(r)
    for nm,t in (('lib',L),('mid',M),('main',X)): open(f'{p}/{nm}.vl.{i}','w').write(t)
