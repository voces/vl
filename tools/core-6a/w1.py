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
        if x and m: r.append((x.group(1),m[:90])); m=None
    return r
for f in sys.argv[2:]:
    A=w(1,f);B=w(0,f)
    print("==",f,len(A),len(B))
    for x in A:
        if x not in B: print("  new only",x)
    for x in B:
        if x not in A: print("  today only",x)
