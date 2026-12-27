import subprocess,sys,re,os
from concurrent.futures import ThreadPoolExecutor
c=sys.argv[1]; pat=re.compile(r"This expression has no effect|this line is a separate|this string is built|as a code point|byte|freeze the export")
fs=[l.split()[0] for l in open('/home/user/vl/scripts/both-cores/right.txt') if l.strip() and l[0]!='#']
def w(f,core):
    e=dict(os.environ); a=["vl","check"]
    if core: e["VL_CORE"]="new"; a+=["--compiler",c]
    p='tests/cases/'+f if os.path.exists('tests/cases/'+f) else f
    o=subprocess.run(a+[p],capture_output=True,text=True,env=e); o=o.stdout+o.stderr
    r=[];m=None
    for l in o.split("\n"):
        x=re.match(r"\[(WARNING|ERROR|INFO|HINT)\]: (.*)",l)
        if x: m=x.group(2)
        x=re.match(r"  at .*:(\d+:\d+)$",l)
        if x and m:
            if pat.search(m): r.append((x.group(1),m[:170]))
            m=None
    return r
def one(f):
    A=w(f,1)

    B=w(f,0); pb={x[0] for x in B}
    pa={x[0] for x in A}; return f,[("new",)+x for x in A if x not in B]+[("today",)+x for x in B if x not in A]
with ThreadPoolExecutor(4) as ex:
    for r in ex.map(one,fs):
        if r and r[1]:
            print("==",r[0])
            for x in r[1]: print("  ",*x)
