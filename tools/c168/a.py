from g import *
lines=lambda f:F[f].count('\n')
clean=[f for f in old if not (clos(f)&{'check_types','emit_state','check_core_state'})]
print('clean old files',len(clean),sum(map(lines,clean)))
for f in sorted(clean):
    u=[k for k in F if f in deps[k]]
    c=collections.Counter('core' if k in core else 'low' if k in low else 'kept' if k in kept else 'old' for k in u)
    print(' ',f,lines(f),dict(c), 'reach old:',sorted(clos(f)&old-{f})[:6])
print('old files core imports:')
for f in sorted(old):
    n=sorted({(a) for k in core for a,_,t,_ in IMP[k] if t==f})
    if n: print(' ',f,lines(f),'clean' if f in clean else 'DIRTY',n)
