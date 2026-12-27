import json,glob,os,subprocess
from concurrent.futures import ThreadPoolExecutor
fs=[]
for p in glob.glob('build/both-cores/warnings-new/*.stdout'):
    for l in open(p,errors='replace'):
        if 'nothing uses the result' in l: fs.append(json.loads(l)['file'])
def one(f):
    e=dict(os.environ,VL_CORE='new')
    o=subprocess.run(['vl','check','--compiler','/tmp/c6/un7.wasm',f],capture_output=True,text=True,env=e); t=(o.stdout+o.stderr).split('\n')
    r=[]
    for i,l in enumerate(t):
        if 'nothing uses the result' in l:
            at=next(x for x in t[i:] if x.startswith('  at ')); r.append(int(at.split(':')[-2]))
    return r
n=0
with ThreadPoolExecutor(3) as ex:
    for f,r in zip(sorted(set(fs)),ex.map(one,sorted(set(fs)))):
        src=open(f).read().split('\n')
        for k in r:
            n+=1; print(f[12:],k,'|',src[k-1].strip()[:100])
print(n,len(set(fs)))
