# two.py SEED COUNT DIR : series of kept builds: a's functions change type, two or three modules ask whether they fit, each in its own way, one maybe asked before
import os,random,sys
seed,count,D=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]
G=['g(x: i32): i32 { return x }','g(x: string): i32 { return 1 }','g(x: string): i32 { return x.length }','g(x: i32): string { return "s" }','g(x: string): string { return x }','g(): i32 { return 4 }','g(x) { return 9 }']
K=['k(x: string): i32 { return 2 }','k(x: i32): i32 { return x + 2 }','k(x: string): string { return x + "k" }']
T='type F = (x: string) => i32\ntype G = (x: i32) => i32\ntype H = (x: string) => string\n'
def use(r,i,e):
    n=f'q{i}'; a,b=r.sample(['F','G','H'],2); say=lambda t,v:f'"{t}\\{{{v}{"(4)" if t=="G" else chr(40)+chr(34)+"abc"+chr(34)+chr(41)}}}"'
    U={
    'is':f'function {n}(v) {{ return if v is {a} {{ {say(a,"v")} }} else if v is {b} {{ {say(b,"v")} }} else {{ "no" }} }}\nprint({n}({e}))\n',
    'match':f'function {n}(v) {{ return match v {{\n  {a} => {say(a,"v")}\n  _ => "no"\n}} }}\nprint({n}({e}))\n',
    'field':f'function {n}(v) {{ return if v.f is {a} {{ {say(a,"v.f")} }} else {{ "no" }} }}\nprint({n}({{ f: {e}, n: 1 }}))\n',
    'rec':f'type R{i} = {{ f: {a}, n: i32 }}\nfunction {n}(v) {{ return if v is R{i} {{ {say(a,"v.f")} }} else {{ "no" }} }}\nprint({n}({{ f: {e}, n: 1 }}))\n',
    'list':f'function {n}(v) {{ return if v is {a}[] {{ {say(a,"v[0]")} }} else {{ "no" }} }}\nprint({n}([{e}]))\n',
    'top':f'const {n} = {e}\nprint({n} is {a})\nprint({n} is {b})\n',
    'null':f'function {n}(b: boolean) {{ return if b {{ {e} }} else {{ null }} }}\nconst w{i} = {n}(true)\nprint(if w{i} is {a} {{ {say(a,f"w{i}")} }} else {{ "no" }})\n',
    'inner':f'function {n}(v) {{ const t = () => v is {a}\n  return t() }}\nprint({n}({e}))\n',
    'gen':f'function {n}<T>(v: T): boolean {{ return v is {a} }}\nprint({n}({e}))\n',
    'say':f'const {n}: {a} | {b} = {e}\nprint({n} is {a})\n',
    }
    return U[r.choice(list(U)[:9] if r.random()<.85 else list(U))]
for s in range(seed,seed+count):
    r=random.Random(s); d=f'{D}/{s}'; os.makedirs(d,exist_ok=True); w=lambda f,k,t:open(f'{d}/{f}.vl.{k}','w').write(t)
    pick=r.choice(['export function pick(n: i32) { return if n == 1 { g } else { k } }\n','export function pick(n: i32) { return g }\n','export const held = g\nexport function pick(n: i32) { return held }\n','export function pick(n: i32) { return if n == 1 { { f: g } } else { { f: k } } }\n','export function pick(n: i32) { return if n == 1 { [g] } else { [k] } }\n'])
    suf='.f' if '{ f:' in pick else '[0]' if '[g]' in pick else ''
    us=random.Random(s*7); same=r.random()<.6
    def uses(i,e):
        q=random.Random(s*7+(0 if same else i)); return ''.join(use(q,i*10+j,e(1+j%2)+suf) for j in range(q.randint(1,2)))
    e=lambda n:f'pick({n})'
    three=r.random()<.5
    w('b',1,'import { g, k } from "./a"\n'+T+pick+(uses(1,e) if r.random()<.85 else ''))
    if three:
        w('m',1,'import { pick } from "./b"\n'+T+'export function hand(n: i32) { return pick(n) }\n'+(uses(2,e) if r.random()<.6 else ''))
        w('main',1,'import { hand } from "./m"\n'+T+uses(3,lambda n:f'hand({n})'))
    else: w('main',1,'import { pick } from "./b"\n'+T+uses(3,e))
    g,k=r.randrange(7),0
    for t in range(1,7):
        w('a',t,f'export function {G[g]}\nexport function {K[k]}\n')
        if r.random()<.25: k=r.randrange(3)
        else: g=r.choice([x for x in range(7) if x!=g])
