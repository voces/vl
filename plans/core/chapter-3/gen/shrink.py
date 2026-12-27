import sys,subprocess
f,mode,arg=sys.argv[1],sys.argv[2],sys.argv[3] if len(sys.argv)>3 else ''
def run(path,new):
    import os
    e=dict(os.environ); 
    e['PATH']='/home/user/c3/scripts/vl-host/target/release:'+e['PATH']; e['VL_STD']='/home/user/c3/std'
    e['VL_COMPILER_WASM']='/tmp/c3new.wasm' if new else '/home/user/w87/build/vl-compiler.wasm'
    if new: e['VL_CORE']='new'
    try: p=subprocess.run(['vl','run',path],env=e,capture_output=True,text=True,timeout=10)
    except subprocess.TimeoutExpired: return ('T','','')
    return (p.returncode,p.stdout,p.stderr)
def bad(ls):
    open('/tmp/lg/_s.vl','w').write('\n'.join(ls))
    n=run('/tmp/lg/_s.vl',True)
    if mode=='err':
        return arg in n[2]
    o=run('/tmp/lg/_s.vl',False)
    if 'ERROR' in o[2] or 'ERROR' in n[2]: return False
    return (o[0]!=n[0]) or o[1]!=n[1]
ls=open(f).read().split('\n')
assert bad(ls)
k=len(ls)//2
while k>=1:
    i=0
    while i<len(ls):
        t=ls[:i]+ls[i+k:]
        if bad(t): ls=t
        else: i+=k
    k//=2
print('\n'.join(ls))
