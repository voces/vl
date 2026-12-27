import subprocess,sys,re,os
c=sys.argv[1]
def w(core,f):
    e=dict(os.environ); a=["vl","check"]
    if core: e["VL_CORE"]="new"; a+=["--compiler",c]
    o=subprocess.run(a+[f],capture_output=True,text=True,env=e); o=o.stdout+o.stderr
    if core and "not built" in o: print("unbuilt",f); 
    r=[];m=None
    for l in o.split("\n"):
        x=re.match(r"\[(WARNING|ERROR|INFO)\]: (.*)",l)
        if x: m=x.group(2)
        x=re.match(r"  at .*:(\d+:\d+)$",l)
        if x and m: r.append((x.group(1),m[:150])); m=None
    return r
pat=sys.argv[2]
for f in sys.argv[3:]:
    A=[x for x in w(1,f) if pat in x[1]];B=[x for x in w(0,f) if pat in x[1]]
    if A==B: continue
    print("==",f,len(A),len(B))
    for x in A:
        if x not in B: print("  new only",x)
    for x in B:
        if x not in A: print("  today only",x)
