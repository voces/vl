# Random programs full of annotations; every one hinted redundant is removed (each alone, then all): the output must stay.
import random,sys,subprocess,re,collections,concurrent.futures as cf
B=sys.argv[3] if len(sys.argv)>3 else "89.n"
PRE='''type P = { x: i32 }
type Q = { x: i32 | null }
type W = { x: f64 }
type D = "a" | "b"
function id<T>(x: T): T { return x }
function mk() { return { x: 1 } }
function mp(): P { return { x: 2 } }
function big(n: i64): i64 { return n * 3000000000 }
function fl(n: f64): f64 { return n / 2 }
function wh(v: i32 | f64 | string): string { return if v is string { "s" } else if v is i32 { "i" } else { "f" } }
function gen(v) { return if v is i32 { "I" } else if v is f64 { "F" } else if v is string { "S" } else { "O" } }
function opt(k: i32): i32 | null { return if k > 0 { k } else { null } }
function tw(v) { return v / 2 }
function sp(xs) { let s = 0
  for x in xs { s += 1 }
  return s }
function pf(xs: f64[]): i32 { return xs.length }
'''
VAL={'i32':['7','k * 2','3 + 4','-k','k','id(3)','k','k + 1','[4, 5][0]','mk().x','xs0.length','if k > 0 { 1 } else { 2 }','2147483647','-8','y'],
'i64':['7','k','5000000000','big(2)','big(2) + 1','id(7)','y'],
'f64':['7','0.5','fl(3)','k','fl(1) + 1','1 / 2','if k > 0 { 1 } else { 2.5 }','y','1.0'],
'string':['"a"','id("a")','"\\{k}"','"a" + "b"'],
'i32 | null':['opt(k)','null','4','opt(1) ?? 3','if k > 0 { 1 } else { null }'],
'i32[]':['[1, 2]','[]','[k]','xs0','[1].map((q) => q + 1)','[y]','id([1])'],
'f64[]':['[1, 2]','[]','[0.5, 1]','[1.0]'],
'i64[]':['[1, 2]','[]','[big(1)]'],
'(i32 | null)[]':['[1, null]','[1]','[]','[opt(1)]'],
'(i32 | string)[]':['[1, "a"]','["a"]','[]'],
'P':['mk()','mp()','{ x: 3 }','id(mp())','ps0[0]'],
'Q':['mk()','{ x: 3 }','{ x: null }','mp()'],
'W':['{ x: 1 }','mk()','{ x: 1.5 }'],
'{ x: i32 }':['mk()','{ x: 5 }','mp()'],
'{ x: f64 }':['{ x: 5 }','{ x: 2.5 }'],
'D':['"a"','if k > 0 { "a" } else { "b" }'],
'P[]':['[mk()]','[]','ps0','[{ x: 1 }]','[mp()]'],
'Map<string, i32>':['Map()','Map<string, i32>()'],
'Map<string, f64>':['Map()'],
'(i32) => i32':['(q) => q + 1','(q: i32) => q','(q: i32): i32 => 1','inc'],
'(i32) => f64':['(q) => 1','(q: i32) => 0.5'],
'boolean':['k > 0','true','xs0.length == 2']}
def uses(n,t,R,mut):
    num=[f'print(big({n}))',f'print(fl({n}))',f'print({n} / 2)',f'print({n} + 0.5)',f'print(wh({n}))',f'print(gen({n}))',f'print(tw({n}))',f'const u_{n} = [{n}, 2.5]\nprint(u_{n}[0] / 2)',f'fs0.push({n})\nprint(fs0.length)',f'const u_{n} = {{ v: {n} }}\nprint(u_{n}.v / 2)',f'print({n} * 2)',f'const u_{n} = () => {n} / 2\nprint(u_{n}())',f'print(gen({n} + 1))']
    lst=[f'print({n}.length)',f'print(sp({n}))',f'for q_{n} in {n} {{ print(gen(q_{n})) }}',f'const u_{n} = () => {n}.length\nprint(u_{n}())',f'us0.push({n})\nprint(us0.length)']
    rec=[f'print(gen({n}.x ?? 0))' if t=='Q' else f'print({n}.x / 2)',f'const u_{n} = [{n}]\nprint(u_{n}.length)',f'const u_{n} = {n}\nu_{n}.x = 4\nprint({n}.x ?? 0)' if t=='Q' else f'const u_{n} = {n}\nu_{n}.x = 4\nprint({n}.x)',f'print({n} is P)']
    m=[]
    if t in('i32','i64','f64'): u=num; m=[f'{n} = {R.choice(VAL[t])}',f'{n} += 1']+([f'{n} = 0.5'] if t=='f64' else [])
    elif t=='i32 | null': u=[f'print({n} ?? 9)',f'print({n} == null)',f'if {n} != null {{ print({n} / 2) }}',f'const u_{n} = [{n}]\nprint(u_{n}.length)']; m=[f'{n} = null',f'{n} = 5']
    elif t=='string': u=[f'print({n})',f'print(wh({n}))',f'const u_{n}: string[] = [{n}]\nprint(u_{n}[0])',f'print({n}.length)']; m=[f'{n} = "zz"']
    elif t=='D': u=[f'print({n})',f'print({n} == "b")',f'const u_{n} = [{n}]\nu_{n}.push("b")\nprint(u_{n}.length)']; m=[f'{n} = "b"']
    elif t.endswith('[]'):
        u=lst[:]; e=t[:-2].strip('()'); u+=[f'{n}.push({R.choice({"i32":["1","k"],"f64":["1","0.5"],"i64":["1","k"],"i32 | null":["1","null"],"i32 | string":["1",chr(34)+"q"+chr(34)],"P":["mk()","{ x: 8 }"]}[e])})\nprint({n}.length)']*2
        if t=='f64[]': u+=[f'print(pf({n}))']
        m=[f'{n} = []\nprint({n}.length)']
    elif t in('P','Q','W','{ x: i32 }','{ x: f64 }'): u=rec if t in('P','Q','{ x: i32 }') else rec[:2]; m=[f'{n} = {R.choice(VAL[t])}']
    elif t.startswith('Map'): u=[f'print({n}.length)',f'{n}["a"] = 1\nprint(gen({n}["a"] ?? 0))']+([f'{n}["b"] = 0.5\nprint({n}.length)'] if 'f64' in t else [])
    elif '=>' in t: u=[f'print({n}(3))',f'print(gen({n}(3)))',f'const u_{n} = [{n}]\nprint(u_{n}[0](1))']
    else: u=[f'print({n})',f'if {n} {{ print(1) }}']; m=[f'{n} = false']
    return R.sample(u,min(len(u),R.choice([1,1,2])))+(R.sample(m,1)+[R.choice(u)] if mut and m else [])
def prog(s):
    R=random.Random(s); o=[PRE,'const xs0 = [1, 2]\nconst ps0 = [mp()]\nconst fs0: f64[] = []\nconst us0: (i32[] | string[])[] = []\nfunction inc(n: i32) { return n + 1 }']
    names=0
    def body(ind,hasy):
        nonlocal names; out=[]
        for _ in range(R.randint(2,4)):
            t=R.choice(list(VAL)); v=R.choice([x for x in VAL[t] if hasy or 'y' not in re.findall(r'\by\b',x)]); n=f'b{names}'; names+=1; mut=R.random()<.4
            us=uses(n,t,R,mut)
            if t!='i32[]' : us=[x for x in us if 'us0' not in x]
            seen=set(); us=[x for x in us if not(x in seen or seen.add(x)) or 'const u_' not in x]
            out.append(f'{"let" if mut else "const"} {n}: {t} = {v}'); out+=us
        return out
    kind=R.choice(['top','fn','fny','lam'])
    if kind=='top': o+=['const k = 1']+body('',False)
    elif kind=='lam': o+=['const k = 1\nconst go = () => {']+body('',False)+['}\ngo()']
    else: o+=[f'function f(k: i32{", y" if kind=="fny" else ""}) {{']+body('',kind=='fny')+['}',f'f(1{", 2" if kind=="fny" else ""})']+(['f(0, 5)'] if R.random()<.5 else [])if kind=='fny' else [f'function f(k: i32) {{']+body('',False)+['}','f(1)','f(0)']
    return '\n'.join(o)+'\n'
def sh(cmd,f):
    try:p=subprocess.run([f'/tmp/b/{B}',cmd,f],capture_output=True,text=True,timeout=90)
    except subprocess.TimeoutExpired:return 'TIMEOUT'
    return '\n'.join(l for l in (p.stdout+p.stderr).split('\n') if not l.startswith('vl: waiting'))
def norm(a):
    e=re.findall(r'\[ERROR\]: (.*)',a); return 'E '+e[0] if e else a
def strip(ls,names):
    out=[]
    for l in ls:
        m=re.match(r'(\s*(?:let|const) (\w+)): (.*?) = (?!>)',l)
        while m and m[3].count('(')!=m[3].count(')'): m=re.match(r'(\s*(?:let|const) (\w+)): ('+re.escape(m[3])+r' = .*?) = (?!>)',l)
        out.append(f'{m[1]} = {l[m.end():]}' if m and m[2] in names else l)
    return out
def one(s):
    src=prog(s); f=f'bn{s}.vl'; open(f,'w').write(src); a=norm(sh('run',f))
    if a.startswith('E ') or a=='TIMEOUT': return s,'refused',a,0
    c=sh('check',f); hs=re.findall(r'redundant type annotation: `(\w+)`',c)
    if '[ERROR]' in c: return s,'CHECK',c,0
    bad=[]
    for g in ([[h] for h in hs] if len(hs)>1 else [])+([hs] if hs else []):
        t=f'bn{s}_s.vl'; open(t,'w').write('\n'.join(strip(src.split('\n'),g))); b=norm(sh('run',t))
        if b!=a: bad.append((g,b))
    return s,('BAD' if bad else 'ok'),bad,len(hs)
if __name__=='__main__':
    c=collections.Counter(); why=collections.Counter()
    with cf.ThreadPoolExecutor(4) as ex:
        for s,k,b,n in ex.map(one,range(int(sys.argv[1]),int(sys.argv[2]))):
            c[k]+=1; c['hints']+=n
            if k=='refused': why[re.sub(r'`[^`]*`|\d+','X',b)[:110]]+=1
            if k in('BAD','CHECK'): print(s,k,str(b)[:260],flush=True)
    print(c); print(why.most_common(8))
