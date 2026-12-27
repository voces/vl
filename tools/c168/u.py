from b import *
def decls(f):
    L=F[f].split('\n');out=[];cur=None
    for i,l in enumerate(L):
        m=re.match(r'(?:export )?(?:function|const|let|type|extern function)\s+(\w+)',l)
        if m: out.append((i,m[1]))
    return L,out
def code(l):
    l=re.sub(r'"(?:\\.|[^"\\])*"',lambda m:' '.join(re.findall(r'\\\{([^}]*)\}',m[0])),l)
    return re.sub(r'//.*','',l)
def users(f,names):
    L,d=decls(f);res=collections.defaultdict(set)
    start=d[0][0] if d else 0
    # skip imports
    k=0;at='<top>'
    D=dict(d)
    imp=False
    for i,l in enumerate(L):
        if re.match(r'(import|export)\s*\{',l): imp=not re.search(r'\}\s*from',l); continue
        if imp:
            if re.search(r'\}\s*from',l): imp=False
            continue
        if i in D: at=D[i]
        for w in re.findall(r'[A-Za-z_]\w*',code(l)):
            if w in names: res[w].add(at)
    return res
if __name__=='__main__':
    for f in sys.argv[1:]:
        nm={l:(a,t) for a,l,t,k in IMP[f] if t in goes}
        r=users(f,set(nm))
        by=collections.defaultdict(set)
        for w,us in r.items():
            for u in us: by[u].add(w)
        print('##',f); 
        for u in sorted(by,key=lambda u:-len(by[u])): print('  ',u,':',' '.join(sorted(by[u])))
        print('   unused:',[w for w in nm if w not in r])
