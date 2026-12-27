from u import *
# symbol graph: (file,decl)->set of (file,decl)
import functools
own={};G={}
for f in F:
    if re.search(r'(^|/)(tests?|.*\.test)',f): continue
    L,d=decls(f); own[f]={n for _,n in d}
imp={f:{l:(t,a) for a,l,t,k in IMP[f]} for f in F if f in own}
def resolve(f,n):
    seen=set()
    while f in own and n not in own[f] and (f,n) not in seen:
        seen.add((f,n))
        if n in imp[f]: f,n=imp[f][n]
        else: return None
    return (f,n) if f in own and n in own[f] else None
for f in own:
    L,d=decls(f); D=dict(d); at='<top>'; skip=False
    for i,l in enumerate(L):
        if re.match(r'(import|export)\s*\{',l): skip=not re.search(r'\}\s*from',l); continue
        if skip:
            if re.search(r'\}',l): skip=False
            continue
        if i in D: at=D[i]
        s=G.setdefault((f,at),set())
        for w in set(re.findall(r'[A-Za-z_]\w*',code(l))):
            if w in own[f] or w in imp[f]:
                r=resolve(f,w)
                if r and r!=(f,at): s.add(r)
def reach(roots,cut=()):
    seen=set(roots);q=list(roots);why={}
    while q:
        x=q.pop()
        for y in G.get(x,()):
            if y not in seen and y not in cut: seen.add(y);why[y]=x;q.append(y)
    return seen,why
