# gen.py DIR FROM TO : random stores whose functions fill empty lists, maps and sets of the function around them,
# each with its JavaScript twin (.mjs) that says what is right. T: i=whole number, s=text, r=record, l=list with an inner open list
import random,sys,os
D,A,B=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); os.makedirs(D,exist_ok=True)
VT={'i':'i32','s':'string','b':'boolean'}
def lit(R,t): return str(R.randint(0,5)) if t=='i' else '"%s"'%R.choice('abcd') if t=='s' else R.choice(['true','false'])
def dflt(t): return {'i':'-1','s':'"-"','b':'false'}[t]
def store(R,name,lib,inner=None):
    # lines for vl; methods: (name, param types, returns?) ; written annotations stripped for js by markers «: T»
    out=[]; ms=[]; n=R.randint(1,3)
    gen=(not lib) and R.random()<.4   # untyped parameter that also decides the instance
    gt=None
    ret=[]
    head=f'{"export " if lib else ""}function {name}({"seed" if gen else "seed«: i32»"}) {{'
    out.append(head); out.append('  let n = 0')
    if gen: out.append('  print(seed)')
    for c in range(n):
        k=R.choice(['list','map','set','recs','lists','mlist','pair'])
        v=R.choice('isb'); key=R.choice('is'); X=f'c{c}'
        P=lambda nm,t:f'{nm}«: {VT[t]}»'
        block=R.random()<.6
        fn=lambda ps,body,res=None:(f'({", ".join(ps)}) => {{ {body}{"; return "+res if res else ""} }}')
        own = gen and R.random()<.6 and k in('list','set')
        def meth(nm,ps,body,res,ts):
            f=f'({", ".join(ps)}) => {res}' if not body and res else fn(ps,body,res)
            style=R.random()
            if style<.5: ret.append(f'{nm}: {f}')
            elif style<.8: out.append(f'  const {nm} = {f}'); ret.append(R.choice([nm,f'{nm}: {nm}']))
            else: out.append(f'  function {nm}_({", ".join(ps)}) {{ {body}{"; " if body and res else ""}{"return "+res if res else ""} }}'); ret.append(f'{nm}: {nm}_')
            ms.append((nm,ts,res is not None))
        if k=='list':
            out.append(f'  const {X} = []'); Y=X
            if R.random()<.3: out.append(f'  const {X}y = {X}'); Y=X+'y'
            if own:
                meth(f'add{c}',[],f'{Y}.push(seed); n += 1',None,[]); meth(f'get{c}',[P('i','i')],'',f'({X}.length > 0 && i >= 0) ? `${{{X}[i % {X}.length]}}` : "none"',['i'])
            else:
                meth(f'add{c}',[P('x',v)],f'{Y}.push(x); n += 1',None if R.random()<.6 else f'{X}.length',[v])
                meth(f'get{c}',[P('i','i')],'',f'({X}.length > 0 && i >= 0) ? `${{{X}[i % {X}.length]}}` : "none"',['i'])
                if R.random()<.5: meth(f'pop{c}',[],'',f'`${{{Y}.pop() ?? {dflt(v)}}}`',[])
                if R.random()<.3: meth(f'all{c}',[],'',f'JOIN({X}.map((x) => `<${{x}}>`))',[])
        elif k=='map':
            out.append(f'  const {X} = Map()')
            meth(f'put{c}',[P('k',key),P('x',v)],f'MSET({X},k,x)',None,[key,v])
            meth(f'at{c}',[P('k',key)],'',f'`${{MGET({X},k) ?? {dflt(v)}}}`',[key])
            if R.random()<.5: meth(f'len{c}',[],'',f'MLEN({X})',[])
            if R.random()<.4: meth(f'keys{c}',[],f'let s = ""; FORK({X}) {{ s += `${{k}},` }}','s',[])
        elif k=='set':
            out.append(f'  const {X} = Set()')
            if own: meth(f'mark{c}',[],f'{X}.add(seed)',f'MLEN({X})',[])
            else:
                meth(f'mark{c}',[P('x',v)],f'{X}.add(x)',f'MLEN({X})',[v]); meth(f'has{c}',[P('x',v)],'',f'{X}.has(x)',[v])
        elif k=='recs':
            out.append(f'  const {X} = []'); w=R.choice('is')
            meth(f'add{c}',[P('x',v)],f'{X}.push({{ v: x, tags: [], m: Map() }})',f'{X}.length',[v])
            meth(f'tag{c}',[P('i','i'),P('t',w)],f'if ({X}.length > 0) {{ {X}[i % {X}.length].tags.push(t) }}',None,['i',w])
            meth(f'note{c}',[P('i','i'),P('t',w)],f'if ({X}.length > 0) {{ MSET({X}[i % {X}.length].m,t,i) }}',None,['i',w])
            meth(f'say{c}',[],f'let s = ""; FORV({X}) {{ s += `${{x.v}}:${{x.tags.length}}:${{MLEN(x.m)}}`; FORT(x.tags) {{ s += `${{t}}` }} }}','s',[])
        elif k=='lists':
            out.append(f'  const {X} = []')
            meth(f'row{c}',[],f'{X}.push([])',None,[])
            meth(f'cell{c}',[P('i','i'),P('x',v)],f'if ({X}.length > 0) {{ {X}[i % {X}.length].push(x) }}',None,['i',v])
            meth(f'say{c}',[],f'let s = ""; FORV({X}) {{ s += "/"; FORT(x) {{ s += `${{t}}` }} }}','s',[])
        elif k=='mlist':
            out.append(f'  const {X} = Map()')
            meth(f'on{c}',[P('k',key),P('x',v)],f'const had = MGET({X},k) ?? []; had.push(x); MSET({X},k,had)',None,[key,v])
            meth(f'say{c}',[P('k',key)],f'let s = ""; FORT(MGET({X},k) ?? []) {{ s += `${{t}}.` }}','s',[key])
        else:
            out.append(f'  const {X} = {{ a: [], b: [], n: 0 }}'); w=R.choice('is')
            meth(f'left{c}',[P('x',v)],f'{X}.a.push(x); {X}.n += 1',None,[v]); meth(f'right{c}',[P('x',w)],f'{X}.b.push(x)',None,[w])
            meth(f'say{c}',[],f'let s = `${{{X}.n}}`; FORT({X}.a) {{ s += `${{t}}` }}; FORT({X}.b) {{ s += `${{t}}` }}','s',[])
        if R.random()<.35 and k in('list','set','map') and not own:
            # also filled by a callback while the function runs
            arg='CB'
            if k=='map': out.append(f'  each((q) => {{ MSET({X},{"q" if key=="i" else "`${q}`"},{lit(R,v)}) }})')
            else: out.append(f'  each((q) => {{ {X}.{"push" if k=="list" else "add"}({"q" if v=="i" else "`${q}`" if v=="s" else "q == 1"}) }})')
    if inner:
        iname,ims=inner
        m=R.choice(ims); out.append(f'  const in_ = {iname}(3)'); out.append('  const subs = []')
        ret.append(f'sub: () => {{ subs.push({iname}(4)); return subs.length }}'); ms.append(('sub',[],True))
        ps=[P(f'p{i}',t) for i,t in enumerate(m[1])]; call=f'({", ".join(f"p{i}" for i in range(len(ps)))})'
        ret.append(f'via: ({", ".join(ps)}) => {{ in_.{m[0]}{call}; FORV(subs) {{ x.{m[0]}{call} }} }}'); ms.append(('via',m[1],False))
        rd=[x for x in ims if x[2]]
        if rd:
            r=R.choice(rd); ps=[P(f'p{i}',t) for i,t in enumerate(r[1])]; call=f'({", ".join(f"p{i}" for i in range(len(ps)))})'
            ret.append(f'look: ({", ".join(ps)}) => {{ let s = `${{in_.{r[0]}{call}}}`; FORV(subs) {{ s += `|${{x.{r[0]}{call}}}` }}; return s }}'); ms.append(('look',r[1],True))
    ret.append('n: () => n'); ms.append(('n',[],True))
    out.append(f'  return {{ {", ".join(ret)} }}'); out.append('}')
    return out,ms,gen
import re
def vl(s):
    s=re.sub('«(.*?)»',r'\1',s)
    s=re.sub(r'JOIN\((.*)\)(?=\}|,|;| \}|$)',r'glue(\1)',s) if 'JOIN(' in s else s
    s=re.sub(r'MSET\((.*?),(k|t|q|`\$\{q\}`),(.*?)\)',r'\1[\2] = \3',s); s=re.sub(r'MGET\((\w+),k\)',r'\1[k]',s); s=re.sub(r'MLEN\((.*?)\)',r'\1.length',s)
    s=re.sub(r'FORK\((\w+)\)',r'for k in \1.keys()',s); s=re.sub(r'FORV\((.*?)\) \{',r'for x in \1 {',s); s=re.sub(r'FORT\((.*?)\) \{',r'for t in \1 {',s)
    s=re.sub(r'if \((.*? > 0)\) \{',r'if \1 {',s)
    s=re.sub(r'(\([^()]*?>= 0\)) \? (`.*?`) : ("none")',r'if \1 { \2 } else { \3 }',s)
    s=re.sub(r'\$\{',r'\\{',s).replace('`','"')
    return s
def js(s):
    s=re.sub('«(.*?)»','',s).replace('JOIN(','glue(')
    s=re.sub(r'MSET\((.*?),(k|t|q|`\$\{q\}`),(.*?)\)',r'\1.set(\2,\3)',s); s=re.sub(r'MGET\((\w+),k\)',r'\1.get(k)',s); s=re.sub(r'MLEN\((.*?)\)',r'\1.size',s)
    s=re.sub(r'FORK\((\w+)\)',r'for (const k of \1.keys())',s); s=re.sub(r'FORV\((.*?)\) \{',r'for (const x of \1) {',s); s=re.sub(r'FORT\((.*?)\) \{',r'for (const t of \1) {',s)
    return s.replace('= Map()','= new Map()').replace(': Map()',': new Map()').replace('= Set()','= new Set()')
HELP=['function glue(xs«: string[]») { let s = ""; FORV(xs) { s += x }; return s }','function each(f«: (q: i32) => void») { f(1); f(2); f(1) }']
for n in range(A,B):
    R=random.Random(n); two=R.random()<.4; S=[]; lib=[]; main=[]; code=[]
    for i in range(R.randint(1,3)):
        inner=R.choice([(x[0],x[1]) for x in S if not x[2]] or [None]) if R.random()<.45 else None
        o,ms,g=store(R,f's{i}',two,inner); S.append((f's{i}',ms,g)); code+=o
    inst=[]
    for name,ms,g in S:
        for j in range(R.randint(1,2)):
            a=lit(R,R.choice('is')) if g else '1'; v=f'{name}_{j}'; main.append(f'const {v} = {name}({a})'); inst.append((v,ms))
    for _ in range(R.randint(6,22)):
        v,ms=R.choice(inst); m=R.choice(ms); c=f'{v}.{m[0]}({", ".join(lit(R,t) for t in m[1])})'
        main.append(f'print({c})' if m[2] else c)
    if R.random()<.3 and len(inst)>0:
        v,ms=R.choice(inst); main=main+[f'function late() {{ print({v}.n()) }}','late()']
    body=HELP+code
    if two:
        ex='import { '+', '.join(s[0] for s in S)+f' }} from "./lib"\n'
        os.makedirs(f'{D}/{n}',exist_ok=True); open(f'{D}/{n}/lib.vl','w').write('\n'.join(map(vl,body))+'\n'); open(f'{D}/{n}/m.vl','w').write(ex+'\n'.join(map(vl,main))+'\n')
    else:
        os.makedirs(f'{D}/{n}',exist_ok=True); open(f'{D}/{n}/m.vl','w').write('\n'.join(map(vl,body+main))+'\n')
    open(f'{D}/{n}/m.mjs','w').write('const print=(x)=>console.log(String(x));\n'+'\n'.join(js(x).replace('export ','') for x in body+main)+'\n')
