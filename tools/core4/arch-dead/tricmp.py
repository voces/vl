import sys
def load(t): 
    d={}
    for l in open('/tmp/w9/tri_%s.txt'%t):
        k,_,v=l.rstrip('\n').partition(' '); d[k]=v
    return d
T,B,N=load('today'),load('b73'),load(sys.argv[1])
err=lambda s:'ERROR' in s or 'error' in s
nb=lambda s:'not built' in s
cats={}
for k in T:
    t,b,n=T[k],B[k],N[k]
    if n==b: c='unchanged'
    elif not err(t) and err(n) and not nb(n): c='FALSE-ERROR(new)'
    elif not err(t) and not err(n) and n!=t: c='WRONG-OUTPUT'
    elif err(t) and not err(n): c='NEWLY-ACCEPTED(today refuses)'
    elif err(t) and err(n): c='now refused like today' if not err(b) else 'words'
    elif not err(t) and not err(n): c='newly runs like today'
    else: c='other'
    cats.setdefault(c,[]).append(k)
for c,v in cats.items(): print(c,len(v),' '.join(v[:40]) if c!='unchanged' else '')
