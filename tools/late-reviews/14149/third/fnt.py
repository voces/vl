# fnt.py FIRST COUNT DIR : records, lists and unions with functions in them, told apart by `is`; answers known from how each value is made
import random,sys
first,count,D=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
F={'(i32) => i32':(['inc','dbl','(x: i32) => x + 5','(x: i32): i32 => x * 3'],'(4)',{'inc':'5','dbl':'8','(x: i32) => x + 5':'9','(x: i32): i32 => x * 3':'12'}),
 '(string) => string':(['up','(s: string) => s + "?"'],'("a")',{'up':'a!','(s: string) => s + "?"':'a?'}),
 '() => string':(['() => "z"','zed'],'()',{'() => "z"':'z','zed':'Z'}),
 '(i32) => string':(['name','(x: i32) => "k\\{x}"'],'(4)',{'name':'n4','(x: i32) => "k\\{x}"':'k4'}),
 '() => i32':(['() => 1','two'],'()',{'() => 1':'1','two':'2'})}
PRE='function inc(x: i32): i32 { return x + 1 }\nfunction dbl(x: i32): i32 { return x * 2 }\nfunction up(s: string): string { return s + "!" }\nfunction zed(): string { return "Z" }\nfunction name(x: i32): string { return "n\\{x}" }\nfunction two(): i32 { return 2 }\n'
for i in range(first,first+count):
    r=random.Random(i); k=r.choice([2,2,3]); fs=r.sample(list(F),k); shape=r.choice(['rec','rec','rec2','opt','nest','list'])
    ty=[];out=PRE
    for j,f in enumerate(fs):
        n='ABC'[j]
        t={'rec':f'{{ run: {f} }}','rec2':f'{{ run: {f}, n: i32 }}','opt':f'{{ run: ({f}) | null, n: i32 }}','nest':f'{{ in: {{ run: {f} }}, n: i32 }}','list':f'{{ all: ({f})[] }}'}[shape]
        out+=f'type {n} = {t}\n'
    U=' | '.join('ABC'[:k]); extra=r.choice(['',' | null',' | string',' | i32']); 
    order=list(range(k)); r.shuffle(order)
    body='';want=[]
    acc={'rec':'v.run','rec2':'v.run','opt':None,'nest':'v.in.run','list':'v.all[0]'}[shape]
    out+=f'function tell(v: {U}{extra}): string {{\n'
    for o in order[:k if r.random()<.6 else k-1]:
        n='ABC'[o]; call=F[fs[o]][1]
        if acc: out+=f'  if v is {n} {{ return "{n}\\{{{acc}{call}}}" }}\n'
        else: out+=f'  if v is {n} {{ const g = v.run; return if g == null {{ "{n}null" }} else {{ "{n}\\{{g{call}}}" }} }}\n'
    full=order[:k] if out.count('if v is')==k else order[:k-1]
    if extra: out+={' | null':'  if v == null { return "null" }\n',' | string':'  if v is string { return "s" + v }\n',' | i32':'  if v is i32 { return "i\\{v}" }\n'}[extra]
    out+='  return "rest"\n}\n'
    vals=[]
    for q in range(r.randint(2,5)):
        if extra and r.random()<.2: 
            e,w={' | null':('null','null'),' | string':('"q"','sq'),' | i32':('6','i6')}[extra]; vals.append((e,w)); continue
        j=r.randrange(k); fn=r.choice(F[fs[j]][0]); n='ABC'[j]; res=F[fs[j]][2][fn]
        lit={'rec':f'{{ run: {fn} }}','rec2':f'{{ run: {fn}, n: {q} }}','opt':f'{{ run: {fn}, n: {q} }}','nest':f'{{ in: {{ run: {fn} }}, n: {q} }}','list':f'{{ all: [{fn}] }}'}[shape]
        w=(n+res) if j in full else 'rest'
        way=r.choice(['typed','typed','lit','func','var'])
        if way=='typed': body+=f'const x{q}: {n} = {lit}\n'; e=f'x{q}'
        elif way=='lit': e=lit
        elif way=='func': body+=f'function mk{q}(): {n} {{ return {lit} }}\n'; e=f'mk{q}()'
        else: body+=f'let x{q}: {U}{extra} = {lit}\n'; e=f'x{q}'
        vals.append((e,w))
    out+=body; c=r.choice(['each','list','map'])
    if c=='each':
        for e,w in vals: out+=f'print(tell({e}))\n'
    elif c=='list': out+=f'const l: ({U}{extra})[] = [{", ".join(e for e,_ in vals)}]\nfor v in l {{ print(tell(v)) }}\n'
    else:
        out+=f'const m: Map<i32, {U}{extra}> = Map()\n'
        for q,(e,_) in enumerate(vals): out+=f'm[{q}] = {e}\n'
        out+='for _k, v in m { print(tell(v)) }\n'
    open(f'{D}/{i}.vl','w').write(out); open(f'{D}/{i}.want','w').write('\n'.join(w for _,w in vals)+'\n')
