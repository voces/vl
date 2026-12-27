import sys,re
for p in sys.argv[1:]:
    out=[];st=None
    for l in open(p).read().split("\n"):
        if l.startswith("<<<<<<< "): st="o";continue
        if l.startswith("||||||| ") and st: st="b";continue
        if l=="=======" and st: st="t";continue
        if l.startswith(">>>>>>> ") and st: st=None;continue
        if st!="b": out.append(l)
    open(p,"w").write("\n".join(out))
