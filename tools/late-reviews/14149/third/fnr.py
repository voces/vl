# fnr.py FIRST COUNT DIR : a function that returns records or lists with lambdas in them, no result type written; `is` tells them, then the function is called
import random,sys
first,count,D=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
F={'(x: i32) => i32':(['(x: i32) => x + 1','inc'],'(4)',lambda q:'5'),'(x: string) => i32':(['(x: string) => x.length','len'],'("abc")',lambda q:'3'),'() => string':(['() => "z"'],'()',lambda q:'z'),'(x: i32) => string':(['(x: i32) => "k\\{x}"','name'],'(4)',lambda q:'k4')}
PRE='function inc(x: i32): i32 { return x + 1 }\nfunction len(x: string): i32 { return x.length }\nfunction name(x: i32): string { return "k\\{x}" }\n'
for i in range(first,first+count):
    r=random.Random(i); fs=r.sample(list(F),r.choice([2,2,3])); vals=[]; out=PRE
    lst=r.random()<.3
    n=r.randint(2,4)
    for q in range(n):
        f=r.choice(fs); fields=r.choice([[],['n'],['n'],['s']]); vals.append((f,fields,r.choice(F[f][0])))
    out+='function pick(b: i32) {\n'
    for q,(f,fl,fn) in enumerate(vals):
        lit=f'[{fn}]' if lst else '{ f: '+fn+''.join(f', {x}: '+('1' if x=='n' else '"s"') for x in fl)+' }'
        out+=(f'  if b == {q} {{ return {lit} }}\n' if q<n-1 else f'  return {lit}\n')
    out+='}\n'
    ts=[]
    for k in range(r.randint(1,3)):
        f=r.choice(fs); fl=[] if lst else r.choice([[],['n'],['s']]); ts.append((f,fl))
        t=f'({f})[]' if lst else '{ f: '+f+''.join(f', {x}: '+('i32' if x=='n' else 'string') for x in fl)+' }'
        out+=f'type T{k} = {t}\n'
    want=[]; wrap=r.choice(['','','list','rec','par'])
    if wrap=='par': out+='function see(a) {\n'+''.join(f'  print(a is T{k})\n' for k in range(len(ts)))+'}\n'
    out+=f'for i in 0 until {n} {{\n  const a = pick(i)\n'
    ok=lambda v,t: v[0]==t[0] and all(x in v[1] for x in t[1])
    if wrap=='list': out+='  const l = [a]\n'
    if wrap=='rec': out+='  const o = { p: a }\n'
    if wrap=='par': out+='  see(a)\n'
    for k,t in enumerate(ts):
        c=('a[0]' if lst else 'a.f')+F[t[0]][1]
        if wrap=='list': out+=f'  print(l is T{k}[])\n'
        elif wrap=='rec': out+=f'  print(o is {{ p: T{k} }})\n'
        elif wrap=='': out+=f'  if a is T{k} {{ print({c}) }} else {{ print("no") }}\n'
    out+='}\n'
    for v in vals:
        for t in ts: want.append((F[t[0]][2](0) if ok(v,t) else 'no') if wrap=='' else ('true' if ok(v,t) else 'false'))
    open(f'{D}/{i}.vl','w').write(out); open(f'{D}/{i}.want','w').write('\n'.join(want)+'\n')
