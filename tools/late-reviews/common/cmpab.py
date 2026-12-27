import glob,sys,collections
# cmpab.py baseext headext : compare answers of every flat repo program
a,b=sys.argv[1],sys.argv[2]
R=lambda p:open(p,errors="replace").read()
n=same=0; miss=0; d=[]
for dd in ("cases","rest","flat2"):
    for f in sorted(glob.glob(f"/tmp/w/{dd}/*.vl")):
        try: x,y=R(f+"."+a),R(f+"."+b)
        except FileNotFoundError: miss+=1; continue
        n+=1
        if x==y: same+=1
        else: d.append((f,x,y))
print(n,"compared",same,"same",len(d),"differ",miss,"missing")
k=lambda s:" / ".join(l.strip()[:int(sys.argv[3]) if len(sys.argv)>3 else 110] for l in s.strip().split("\n")[:2])
for f,x,y in d[:60]: print(f.split("/",3)[3],"\n   B:",k(x),"\n   H:",k(y))
