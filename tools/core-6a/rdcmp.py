# compares the redundant-type hints of both cores: rdcmp.py X.wasm
import subprocess,re,os,sys,collections
from concurrent.futures import ThreadPoolExecutor
c=sys.argv[1]
fs=[l.split()[0] for l in open('scripts/both-cores/right.txt') if l.strip() and l[0]!='#']
fs=['tests/cases/'+f for f in fs if f.endswith('.vl') and os.path.exists('tests/cases/'+f) and re.search(r'(let|const) \w+: ',open('tests/cases/'+f).read())]
def one(f):
    e=dict(os.environ,VL_CORE='new')
    o=subprocess.run(['vl','check','--compiler',c,f],capture_output=True,text=True,env=e); o=o.stdout+o.stderr
    r=set();m=None
    for l in o.split('\n'):
        if l.startswith('[HINT]: redundant type'): m=l
        x=re.match(r'  at .*:(\d+):(\d+)$',l)
        if x:
            if m: r.add((f,int(x.group(1)),m))
            m=None
    return r,('[ERROR]' in o)
new=set();bad=[]
with ThreadPoolExecutor(4) as ex:
    for f,(r,b) in zip(fs,ex.map(one,fs)):
        new|=r
        if b: bad.append(f)
old={}
for l in open('/tmp/c6/rd.txt'):
    m=re.match(r'(.*?\.vl):(\d+):(.*)',l)
    if m: old[(m[1],int(m[2]))]=m[3].strip()
nk={(a,b):m for a,b,m in new}
src=lambda k: open(k[0]).read().split('\n')[k[1]-1].strip()
print('both',len(set(old)&set(nk)),'today only',len(set(old)-set(nk)),'new only',len(set(nk)-set(old)),'errors',len(bad))
open('/tmp/c6/rd_old.txt','w').write('\n'.join('%s:%d: %s'%(k[0],k[1],old[k]) for k in sorted(set(old)-set(nk))))
open('/tmp/c6/rd_new.txt','w').write('\n'.join('%s:%d: %s'%(k[0],k[1],src(k)) for k in sorted(set(nk)-set(old))))
