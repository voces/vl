# Programs over numbers of named types: (a) each `show` answers for its type; (b) arithmetic is as with plain types.
import random,sys,subprocess,re,collections,concurrent.futures as cf
B='70'; T='ILFG'
SHOW={ # channel: (decl, call) ; E the value ; expected = name
 'un':('function f%(x) { return x.show() }','f%(E)'),
 'gen':('function f%<T>(x: T): string { return x.show() }','f%(E)'),
 'elem':('function f%(xs) { return xs[0].show() }','f%([E])'),
 'each':('function f%(xs) { let r = ""\n  for x in xs { r = x.show() }\n  return r }','f%([E, E])'),
 'field':('function f%(o) { return o.a.show() }','f%({ a: E })'),
 'cap':('function f%(x) { const g = () => x.show()\n  return g }','f%(E)()'),
 'caprec':('function f%(o) { const g = () => o.a.show()\n  return g }','f%({ a: E })()'),
 'let':('function f%(x) { let y = x\n  y = x\n  return y.show() }','f%(E)'),
 'if':('function f%(x, c) { const y = if c { x } else { x }\n  return y.show() }','f%(E, true)'),
 'nul':('function f%(x) { return if x == null { "null" } else { x.show() } }','f%(nl%(E))'),
 'ret':('function i%(x) { return x }\nfunction f%(x) { return i%(x).show() }','f%(E)'),
 'map':('function f%(m) { let r = ""\n  for k, v in m { r = v.show() }\n  return r }','f%(mp%(E))'),
 'push':('function f%(x) { const xs = []\n  xs.push(x)\n  return xs[0].show() }','f%(E)'),
 'mapm':('function f%(xs) { return xs.map((q) => q.show())[0] }','f%([E])'),
 'rec':('function f%(n: i32, x) { return if n > 0 { f%(n - 1, x) } else { x.show() } }','f%(2, E)'),
 'defer':('function f%(x) { const o = { v: x, w: 1 }\n  return "\\{o.v.show()}" }','f%(E)'),
 'two':('function f%(x, y) { return x.show() + y.show() }','f%(E, E)'),
}
EXTRA={'nul':'function nl%<T>(x: T): T | null { return x }','map':'function mp%<T>(x: T): Map<string, T> { const m: Map<string, T> = Map()\n  m["a"] = x\n  return m }'}
ARI=[ 'x + 1','x * x','x - 2 * x','-x','x > 3','x == x','x < 7','"\\{x}"','if x > 1 { x } else { 0 }','if x > 1 { x } else { x * 2 }','[x, x].length','[x, 1][1]',
 'x as f64','x as i32','x as i64','(x as i32) & 3','[x][0] + 1','[1, 2].map((q) => q as f64 + (x as f64))[0]','{ a: x }.a + 1','if x == 7 { "seven" } else { "no" }',
 '[x, x + 1].join(",")','(() => x + 1)()','x != 7.5','x is i32','x is f64','x is i64','x is string','match x { 7 => "7", _ => "o" }','x >= x - 1','[x] == [x]','[x].includes(7)','[x].indexOf(x)','{ a: x } == { a: x }','x.toString()','x / 2 as f64']
STM=['let s = x\n  s = s + 1\n  return s','let s = 0\n  s = x\n  return s','let s = 0\n  s += x\n  return s','let s = x\n  for i in 0 until 3 { s += i }\n  return s','let s = x\n  s += 1\n  s -= 3\n  return s',
 'const m = Map<string, i32>()\n  m["a"] = 1\n  return m["a"] ?? x','let s = 1\n  if x > 2 { s = x }\n  return s','const xs = [1]\n  xs.push(x)\n  return xs.join(",")','const xs = []\n  xs.push(x)\n  xs.push(1)\n  return xs.join(",")',
 'let a: f64 = x\n  a = a / 2\n  return a','let a: i64 = x\n  return a * 3','const g = (q: f64) => q / 4\n  return g(x)','const g = (q: i64) => q + 4\n  return g(x)','let s = x\n  const g = () => { s = s + 1 }\n  g()\n  return s',
 'const o = { a: 1 }\n  o.a = x\n  return o.a','let i = 0\n  while x > i { i += 1 }\n  return i','const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9]\n  return xs[x]','let r = 0\n  for i in 0 until x { r += i }\n  return r','return Set([x, x, 7]).size','const m = Map([[x, "a"]])\n  return m[x] ?? "n"']
def prog(s):
    R=random.Random(s); d=[]; c=[]
    for k in range(R.randint(2,4)):
        ch=R.choice(list(SHOW)); q=str(k); D,C=SHOW[ch]
        if ch in EXTRA: d.append(EXTRA[ch].replace('%',q))
        d.append(D.replace('%',q))
        for _ in range(R.randint(2,4)):
            t=R.choice('ILFGSB'); i=R.choice('12'); e=f'mk{t}{i}()'
            if R.random()<.4: c.append((None,f'const v{len(c)} = {e}')); e=f'v{len(c)-1}'
            exp=t+i; exp=exp*2 if ch=='two' else exp
            c.append((exp+' '+ch,'\\{'+C.replace('%',q).replace('E',e)+'}'))
    out=''.join(f'import {{ mk{t}{i} }} from "./{t}{i}"\n' for t in 'ILFGSB' for i in '12')+'\n'.join(d)+'\n'
    for e,x in c: out+= x+'\n' if e is None else f'print("[{e}] {x}")\n'
    return out
def ari(s,lib):
    R=random.Random(s); d=[]; c=[]
    for k in range(3):
        body=R.choice(STM) if R.random()<.5 else 'return '+R.choice(ARI)
        g=R.random(); 
        d.append(f'function a{k}'+('(x)' if g<.8 else '<T>(x: T)')+' { '+body+' }')
        for t in R.sample(T,2): c.append(f'print("{k}{t} \\{{a{k}(mk{t}1())}}")')
    return ''.join(f'import {{ mk{t}1 }} from "./{lib}{t}1"\n' for t in T)+'\n'.join(d+c)+'\n'
def sh(f,k='n'):
    try: p=subprocess.run([f'/tmp/b/{B}.{k}','run',f],capture_output=True,text=True,timeout=60)
    except subprocess.TimeoutExpired: return 'TIMEOUT'
    return re.sub(r'vl: waiting.*\n','',p.stdout+p.stderr)
def one(s):
    if s%2:
        f=f'r/s{s}.vl'; open(f,'w').write(prog(s)); return s,sh(f),None
    f,g=f'r/a{s}.vl',f'r/p{s}.vl'; open(f,'w').write(ari(s,'')); open(g,'w').write(ari(s,'pl')); return s,sh(f),sh(g)
def errs(t): return re.findall(r'\[ERROR\]: (.*)',t)
def main():
    global B
    B=sys.argv[3]; st=collections.Counter()
    with cf.ThreadPoolExecutor(4) as ex:
        for s,a,b in ex.map(one,range(int(sys.argv[1]),int(sys.argv[2]))):
            if b is None:
                st['show']+=1
                if errs(a): st['refused']+=1; print(s,'REFUSED',errs(a)[0][:150]); continue
                n=0
                for l in a.split('\n'):
                    m=re.match(r'\[(\S+) (\w+)\] (.*)$',l)
                    if m: n+=1; st['ok' if m[1]==m[3] else 'WRONG']+=1
                    if m and m[1]!=m[3]: print(s,'WRONG',l)
                    elif not m and l.strip(): st['ODD']+=1; print(s,'ODD',l[:150]); break
            else:
                st['ari']+=1; ea,eb=errs(a),errs(b)
                if ea and eb: st['both refused']+=1; print(s,'BOTH',ea[0][:120],'|',eb[0][:60]); continue
                if ea or eb: st['ONE REFUSED']+=1; print(s,'ONE REFUSED','named' if ea else 'plain',(ea or eb)[0][:150]); continue
                if a!=b: st['DIFF']+=1; print(s,'DIFF',[(x,y) for x,y in zip(a.split('\n'),b.split('\n')) if x!=y][:2])
                else: st['same']+=1
    print(dict(st))
if __name__=='__main__': main()
