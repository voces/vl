# strips each hinted annotation alone and compares the program's output on the new core
import subprocess,re,os,sys,random,collections
from concurrent.futures import ThreadPoolExecutor
c=sys.argv[1];src=sys.argv[2];N=int(sys.argv[3]);random.seed(int(sys.argv[4]) if len(sys.argv)>4 else 1)
L=[re.match(r'(.*?\.vl):(\d+):',l) for l in open(src)]
L=[(m[1],int(m[2])) for m in L if m];random.shuffle(L);L=L[:N]
e=dict(os.environ,VL_CORE='new')
def run(f):
    try: r=subprocess.run(['vl','run','--compiler',c,f],capture_output=True,text=True,errors="replace",env=e,timeout=60)
    except subprocess.TimeoutExpired: return 'timeout','',''
    er=[l for l in r.stderr.split('\n') if 'ERROR' in l]
    return r.returncode,r.stdout,(er or [''])[0]
def one(k):
    f,n=k;ls=open(f).read().split('\n');s=ls[n-1]
    m=re.search(r'\b(let|const) \w+(: )',s)
    if not m: return k,'noline',s
    i=m.start(2);d=0;j=i+1;hit=-1
    while j<len(s):
        ch=s[j]
        if ch in '([{<': d+=1
        elif ch in ')]}' or ch=='>' and s[j-1]!='=': d-=1
        elif ch=='=' and d==0 and s[j+1:j+2] not in ('>','='): hit=j;break
        j+=1
    if hit<0: return k,'noeq',s
    ls[n-1]=s[:i]+' '+s[hit:]
    t=os.path.join(os.path.dirname(f),'zz_%d_%d.vl'%(os.getpid(),abs(hash(k))%10**9))
    open(t,'w').write('\n'.join(ls))
    try: a=run(f);b=run(t)
    finally: os.remove(t)
    return k,('same' if a[:2]==b[:2] else 'differs'),s.strip()[:100]+' | '+b[2][:140]
with ThreadPoolExecutor(4) as ex: R=list(ex.map(one,L))
print(collections.Counter(r[1] for r in R))
for k,v,s in R:
    if v!='same': print(v,k[0].replace('tests/cases/',''),k[1],s)
