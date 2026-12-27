import re,os,subprocess,sys
from concurrent.futures import ThreadPoolExecutor
d,wasm=sys.argv[1:3]; env=dict(os.environ,VL_CORE='new'); os.makedirs('/tmp/c6/ap',exist_ok=True)
jobs=[]
for f in sorted(os.listdir(d+'/out')):
    src='/home/user/vl/tests/cases/'+f[14:-4].replace('__','/',1)
    if not os.path.exists(src): continue
    for l in open(d+'/out/'+f):
        m=re.search(r'error \[(\d+):(\d+)\] (.*)',l)
        if not m: continue
        t=m[3]
        c=re.search(r'copy it with `(\.map\(.*?\))`(,|\)|$| \(in)',t); ro=re.search(r'declare the place `(readonly [^`]*)`',t)
        if c and ' (in ' not in t: jobs.append((src,int(m[1]),int(m[2]),c[1],t))
def run(j):
    src,ln,co,adv,t=j
    L=open(src).read().split('\n'); s=L[ln-1]; m=re.match(r'[A-Za-z_]\w*(\.\w+|\[\w+\])*(\(\))?',s[co-1:])
    if not m: return None
    e=co-1+m.end()
    if s[e:e+1]=='(' : return None
    L[ln-1]=s[:e]+adv+s[e:]
    p='/tmp/c6/ap/%d.vl'%(abs(hash((src,ln,co)))%10**12); 
    open(p,'w').write('\n'.join(x for x in L))
    r=subprocess.run(['vl','check','--concise','--compiler',wasm,p],capture_output=True,text=True,env=env,cwd='/tmp/c6/ap')
    bad=[x.split('error ',1)[1] for x in (r.stdout+r.stderr).split('\n') if 'error [%d:'%ln in x]
    return (src[26:],ln,L[ln-1].strip(),bad)
with ThreadPoolExecutor(3) as ex: R=[r for r in ex.map(run,jobs) if r]
print(len(jobs),len(R),sum(1 for r in R if r[3]))
for r in R:
    if r[3]: print(r[0],r[1],'|',r[2][:150],'\n    ',r[3][0][:260])
