import json,glob,os,subprocess,shutil
exec(open('/tmp/c6/un.py').read().split("n=0\n")[0].replace('un3','un7'))
def run(f):
    e=dict(os.environ,VL_CORE='new'); o=subprocess.run(['vl','run','--compiler','/tmp/c6/un7.wasm',f],capture_output=True,text=True,env=e); return o.returncode,o.stdout
def t(f):
    out=[]
    ls=open(f).read().split('\n')
    for k in one(f):
        l=ls[k-1].strip()
        if '{' in l and not l.startswith('h('): out.append((f,k,'skip',l)); continue
        d=os.path.join(os.path.dirname(f),'zzun_%d_%s'%(k,os.path.basename(f)))
        g=ls[:]; g[k-1]=''; open(d,'w').write('\n'.join(g))
        try: r=run(d)
        finally: os.remove(d)
        b=run(f); out.append((f,k,'same' if r==b else 'DIFF',l))
    return out
with ThreadPoolExecutor(3) as ex:
    for r in ex.map(t,sorted(set(fs))):
        for x in r:
            if x[2]!='same': print(x)
print('done')
