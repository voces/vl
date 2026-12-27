# redG.py FILE COMPILER TEXT TAG: the fewest lines for which COMPILER says TEXT and the interpreter runs the program
import subprocess,sys,os
f,V,T,tag=sys.argv[1:]; src=open(f).read().rstrip('\n').split('\n')
E={**os.environ,'VL_CORE':'new'}; O=f'/tmp/g/redG{tag}.vl'
def bad(ls):
    open(O,'w').write('\n'.join(ls)+'\n')
    r=subprocess.run(['timeout','20','vl','run',O,'--compiler',V],capture_output=True,text=True,env=E)
    if T not in r.stdout+r.stderr: return False
    r=subprocess.run(['timeout','20','node','--experimental-strip-types','/home/user/vl/scripts/oracle/oracle.ts','run',O],capture_output=True,text=True)
    return r.returncode==0
assert bad(src)
ch=True
while ch:
    ch=False
    for n in (6,3,2,1):
        i=0
        while i<len(src):
            t=src[:i]+src[i+n:]
            if t and bad(t): src=t; ch=True
            else: i+=1
print('\n'.join(src))
