import subprocess,sys,re,os
from concurrent.futures import ThreadPoolExecutor
c=sys.argv[1]; pat=re.compile(r"never run|never match|not a variant|redundant match|tell them apart|this comparison is always")
fs=[l.split()[0] for l in open('/home/user/vl/scripts/both-cores/right.txt') if l.strip() and l[0]!='#']
def w(f,core):
    e=dict(os.environ); a=["vl","check"]
    if core: e["VL_CORE"]="new"; a+=["--compiler",c]
    p='tests/cases/'+f if os.path.exists('tests/cases/'+f) else f
    o=subprocess.run(a+[p],capture_output=True,text=True,env=e); o=o.stdout+o.stderr
    r=[];m=None
    for l in o.split("\n"):
        x=re.match(r"\[(WARNING|ERROR|INFO)\]: (.*)",l)
        if x: m=x.group(2)
        x=re.match(r"  at .*:(\d+:\d+)$",l)
        if x and m:
            if pat.search(m): r.append((x.group(1),m[:170]))
            m=None
    return r
def one(f):
    A=w(f,1)
    if not A: return
    B=w(f,0); pb={x[0] for x in B}
    return f,[x for x in A if x[0] not in pb]
with ThreadPoolExecutor(4) as ex:
    for r in ex.map(one,fs):
        if r and r[1]:
            print("==",r[0])
            for x in r[1]: print("  ",*x)
