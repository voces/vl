import subprocess,sys
def show(s,f):
    r=subprocess.run(["git","show",f":{s}:{f}"],capture_output=True,text=True)
    return r.stdout.split("\n") if r.returncode==0 else []
for f in ["scripts/both-cores/known.txt","scripts/both-cores/right.txt"]:
    b,o,t=[show(i,f) for i in (1,2,3)]
    if not t: continue
    key=lambda l:l.split("\t")[0]
    head=[l for l in o if l.startswith("#")]
    B={l for l in b if l and l[0]!="#"};O={l for l in o if l and l[0]!="#"};T={l for l in t if l and l[0]!="#"}
    R=(O-(B-T))|(T-B)
    ks=[key(l) for l in R]
    d={k for k in ks if ks.count(k)>1} if len(ks)<3000 else set()
    if d: print("same name twice:",[l for l in R if key(l) in d])
    open(f,"w").write("\n".join(head+sorted(R,key=lambda l:l.encode()))+"\n")
    subprocess.run(["git","add",f]); print("merged",f,len(O),len(T),len(R))
