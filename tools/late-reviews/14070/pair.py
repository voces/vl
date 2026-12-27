# Two numbers of named types that meet, against the same program with plain types.
import sys,concurrent.futures as cf,collections,num
num.B=sys.argv[1]; TY={'I':'i32','L':'i64','F':'f64','G':'f32'}
D=['function a(x, y) { return x + y }','function a(x, y) { return if x > y { x } else { y } }','function a<T>(x: T, y: T) { return [x, y].join(",") }','function a<T>(x: T, y: T): T { return y }',
'function a(x, y) { return x == y }','function a(x, y) { const xs = [x]\n  xs.push(y)\n  return xs.join(",") }','function a(x, y) { let s = x\n  s = y\n  return s }','function a(x, y) { return [x] == [y] }',
'function a(x, y) { const m = Map([[x, y]])\n  return m[x] ?? y }','function a(x, y) { return [x, y, 1].map((q) => q * 2).join(",") }','function a(x, y) { return { a: x } == { a: y } }','function n<T>(v: T): T | null { return v }\nfunction a(x, y) { return n(x) ?? y }',
'function n<T>(v: T): T | null { return v }\nfunction a(x, y) { return n(x) == y }','function a(x, y) { return if x is i32 { y } else { y } }','let s = 0\nfunction a(x, y) { s = s + 1\n  return x * y + s }','function a(x, y) { return [x, y].includes(y) }',
'function a(x, y) { return [y, x].sort().join(",") }','function a(x, y) { return [x, y].reduce((p, q) => p + q, 0) }','function b(p: f64, q: f64): f64 { return p / q }\nfunction a(x, y) { return b(x, y) }','function b(p: i64): i64 { return p * 3 }\nfunction a(x, y) { return b(x) + b(y) }',
'function a(x, y) { const o = { a: x, b: 2 }\n  o.b = 3\n  o.a = y\n  return o.a + o.b }','function a(x, y) { let t = 0\n  for i in x until y + 2 { t += i }\n  return t }','function a(x, y) { return x % 3 + (y - 1) }','function a(x, y) { return x << 2 | y }',
'function a(x: @A, y: @B) { const f = (q: @A): @A => q\n  return f(x) == x && y > 2 }','function a(x: @A | null, y: @B) { return (x ?? 3) + 1 }','function a(x: @A | string, y: @B) { return if x is string { "s" } else { "\\{x + 1}" } }','type R = { a: @A, b: @B[] }\nfunction a(x, y) { const r: R = { a: x, b: [y, 2] }\n  return r.b[1] + r.b[0] }',
'let g: @A = 3\nfunction a(x, y) { const z = g\n  g = x\n  return "\\{z} \\{g}" }','function a(x: @A, y: @B): @A { return if y > 1 { 4 } else { x } }','const c: @A = 2\nfunction a(x, y) { return c * 3 + (y - y) }','function a(x: @A, y) { return match x { 7 => y, _ => y } }',
'function b(...qs: @A[]): i32 { return qs.length }\nfunction a(x, y) { return b(x, 1, x) }','function b(p: @A = 3) { return p }\nfunction a(x, y) { return b() + b(x) }']
full=[(k,p,q) for k in range(len(D)) for p in ['I1','L1','F1','G1'] for q in ['I1','I2','L2','F2','G2']]
def src(k,p,q,pl):
    t=lambda n:TY[n[0]] if pl else n; o=lambda n:n[0]+'1' if pl else n
    if pl: imp='\n'.join(sorted({f'import {{ mk{o(n)} }} from "./pl{o(n)}"' for n in (p,q)}))
    else: imp='\n'.join(sorted({f'import {{ {n}, mk{n} }} from "./{n}"' for n in (p,q)}))
    return imp+'\n'+D[k].replace('@A',t(p)).replace('@B',t(q))+f'\nconst v = mk{o(p)}()\nprint("\\{{a(v, mk{o(q)}())}}")\nprint("\\{{a(mk{o(p)}(), mk{o(q)}())}}")\n'
def one(i):
    r=[]
    for pl in (0,1):
        f=f'r/d{i}_{pl}.vl'; open(f,'w').write(src(*full[i],pl)); r.append(num.sh(f))
    return i,r
if __name__=='__main__':
    st=collections.Counter()
    with cf.ThreadPoolExecutor(4) as ex:
        for i,(a,b) in ex.map(one,range(len(full))):
            ea,eb=num.errs(a),num.errs(b); k='both refused' if ea and eb else 'ONE' if ea or eb else 'same' if a==b else 'DIFF'; st[k]+=1
            if k in('ONE','DIFF'): print(i,k,full[i],'|',(ea or [a.strip()[-60:]])[0][:130],'|',(eb or [b.strip()[-60:]])[0][:130])
    print(dict(st))
