# pair.py BUILD SERIES-DIR STEP SECONDS : the smallest pair of programs (before, after) whose kept build differs from a fresh one
import subprocess,sys,os,shutil,time,re
T,S,k,lim=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]); t0=time.time()
H=f'/tmp/w/{T}/scripts/vl-host/target/release/vl'; C=f'/dev/shm/lc/{T}_0'; n=0; base=f'/dev/shm/rep/pair{os.getpid()}'
def run(d,keep,out):
    e={**os.environ,'VL_STD':f'/tmp/w/{T}/std','VL_CORE':'new','NO_COLOR':'1','VL_CACHE_DIR':C}
    if not keep: e['VL_NO_CACHE']='compile'
    r=subprocess.run(['timeout','20',H,'build','main.vl','-o',out,'--compiler',f'/tmp/b/{T}.wasm'],cwd=d,env=e,capture_output=True,text=True); return r.stdout+r.stderr
def put(d,p):
    for m,t in p.items(): open(f'{d}/{m}.vl','w').write(t)
def bad(P,Q):
    global n; n+=1; d=f'{base}/{n}'; os.makedirs(d); put(d,P); a=run(d,True,'p.wasm')
    if 'ERROR' in a: return False
    put(d,Q); a=run(d,True,'k.wasm'); b=run(d,False,'f.wasm')
    if 'ERROR' in b: return False
    return 'ERROR' in a or open(d+'/k.wasm','rb').read()!=open(d+'/f.wasm','rb').read()
rd=lambda i:{m:open(f'{S}/{m}.vl.{i}').read() for m in('lib','mid','main')}
P,Q=rd(k-1),rd(k)
if not bad(P,Q): print('not from this pair alone'); sys.exit()
ch=True
while ch and time.time()-t0<lim:
    ch=False
    for m in('main','mid','lib'):
        for who in(0,1,2):
            i=0
            while time.time()-t0<lim:
                A,B=P[m].split('\n'),Q[m].split('\n'); X=B if who==2 else A
                if i>=len(X): break
                for w in(4,3,2,1):
                    cut=X[i:i+w]; 
                    def drop(L):
                        for j in range(len(L)):
                            if L[j:j+len(cut)]==cut: return L[:j]+L[j+len(cut):]
                        return L
                    p={**P,m:'\n'.join(drop(A))} if who!=2 else P; q={**Q,m:'\n'.join(drop(B))} if who!=1 else Q
                    if (p,q)!=(P,Q) and bad(p,q): P,Q=p,q; ch=True; break
                else: i+=1
o=f'/tmp/f232/pairs/{os.path.basename(S)}_{k}'; os.makedirs(o,exist_ok=True)
for i,p in((1,P),(2,Q)):
    for m in p: open(f'{o}/{m}.vl.{i}','w').write(p[m]); print(f'== {m}.vl.{i}\n{p[m].strip()}')
print(n,'tries')
