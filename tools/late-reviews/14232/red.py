# red.py DIR : drops lines, record members and statements of a store program while the PR's compiler takes over 6 s and today's runs it
import subprocess,sys,os,re,shutil
d=sys.argv[1]; o=f'/dev/shm/rep/red_{os.path.basename(d)}'; os.makedirs(o,exist_ok=True)
fs=[f for f in('lib.vl','m.vl') if os.path.exists(f'{d}/{f}')]
def bad(src):
    for f,s in src.items(): open(f'{o}/{f}','w').write(s)
    r=subprocess.run(['timeout','20','/tmp/b/b148.o','run',f'{o}/m.vl'],capture_output=True,text=True,env={**os.environ,'NO_COLOR':'1'})
    if r.returncode or 'ERROR' in r.stdout+r.stderr: return False
    return subprocess.run(['timeout','5','/tmp/b/h232.n','run',f'{o}/m.vl'],capture_output=True).returncode==124
def split(s):  # tokens: lines, and members of a returned record
    out=[]
    for l in s.split('\n'):
        if l.startswith('  return { '):
            body=l[11:-2]; parts=[];dep=0;cur='';q=False
            for ch in body:
                if ch=='"':q=not q
                if not q:
                    dep+=ch in '([{'; dep-=ch in ')]}'
                if ch==',' and dep==0 and not q: parts.append(cur.strip());cur=''
                else: cur+=ch
            parts.append(cur.strip()); out.append('  return {'); out+=['    '+p+',' for p in parts]; out.append('  }')
        else: out.append(l)
    return out
src={f:split(open(f'{d}/{f}').read().rstrip()) for f in fs}
J=lambda s:{f:'\n'.join(x)+'\n' for f,x in s.items()}
assert bad(J(src))
def blocks(ls):
    for i,l in enumerate(ls):
        if re.match(r'(export )?function \w+\(.*\{$',l):
            yield i,ls.index('}',i)+1
ch=True
while ch:
    ch=False
    for f in fs[::-1]:
        for a,b in list(blocks(src[f]))[::-1]:
            t={**src,f:src[f][:a]+src[f][b:]}
            if bad(J(t)): src=t; ch=True; break
        i=len(src[f])-1
        while i>=0:
            t={**src,f:src[f][:i]+src[f][i+1:]}
            if bad(J(t)): src=t; ch=True
            i-=1
for f,s in J(src).items(): open(f'{o}/{f}','w').write(s); print(f'--{o}/{f}'); print(s)
