# Hints that only the new core gives on repo programs: strip each one, run both, compare.
import glob,re,random,subprocess,sys,os,collections,concurrent.futures as cf
from an import strip,norm
T='/tmp/w/14089/tests/cases/'
fs=[f for f in glob.glob(T+'*/*.vl') if re.search(r'^\s*(let|const) \w+: ',open(f,errors='replace').read(),re.M)]
random.seed(5); random.shuffle(fs)
def sh(b,cmd,f,cwd=None):
    try:p=subprocess.run([f'/tmp/b/{b}',cmd,f],capture_output=True,text=True,errors='replace',timeout=60)
    except subprocess.TimeoutExpired:return 'TIMEOUT'
    return '\n'.join(l for l in (p.stdout+p.stderr).split('\n') if not l.startswith('vl: waiting'))
def hs(b,f):
    c=sh(b,'check',f)
    if '[ERROR]' in c: return None
    return set((m[0],m[1]) for m in re.findall(r'annotation: `(\w+)` is.*?\n(?:.*\n)*?\s+at .*?:(\d+):',c))
def one(f):
    n=hs('89.n',f)
    if n is None: return f,'refused',[]
    if not n: return f,'none',[]
    o=hs('89.o',f)
    if o is None: return f,'today refuses',[]
    out=[]; ls=open(f,errors='replace').read().split('\n'); a=None
    for nm,l in sorted(n-o):
        l=int(l); 
        if a is None: a=norm(sh('89.n','run',f))
        k=ls[:]; k[l-1]=strip([ls[l-1]],[nm])[0]
        if k==ls: out.append(('nostrip',nm,l)); continue
        t=os.path.join(os.path.dirname(f),f'zz_{os.getpid()}_{abs(hash((f,nm,l)))%10**8}.vl'); open(t,'w').write('\n'.join(k))
        b=norm(sh('89.n','run',t)); os.unlink(t)
        cl=lambda s:re.sub(r'.*(at |wasm|0x|zz_).*\n?','',s)
        out.append(('same' if cl(a)==cl(b) else 'DIFF',nm,l,ls[l-1].strip()[:80],b[:100] if cl(a)!=cl(b) else ''))
    return f,('less' if o-n else 'ok'),out
c=collections.Counter()
with cf.ThreadPoolExecutor(4) as ex:
    for f,k,o in ex.map(one,fs[int(sys.argv[1]):int(sys.argv[2])]):
        c[k]+=1
        for x in o:
            c['hint '+x[0]]+=1
            if x[0]=='DIFF': print(f[len(T):],x[1:],flush=True)
print(len(fs),c)
