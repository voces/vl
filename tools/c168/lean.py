import subprocess,re,sys
sys.path.insert(0,'/tmp/w/c168')
from mv import items,fmt
R='/home/user/vl/';B='d13c1e35'
g=lambda *a:subprocess.run(['git',*a],capture_output=True,text=True,cwd=R).stdout
I=re.compile(r'(?m)^import \{([^}]*)\} from "([^"]*)"\n')
def imp(s): return {(x[0],m[2]) for m in I.finditer(s) for x in items(m[1])}
def body(s): return re.sub(r'\n\s*\n+','\n',I.sub('',s)).strip()
def one(m,keep):
    its=[x for x in items(m[1]) if keep(x[0],m[2])]
    if len(its)==len(items(m[1])): return m[0]
    if not its: return ''
    if not any(c for _,c in its):
        l='import { '+', '.join(x for x,_ in its)+' } from "'+m[2]+'"\n'
        if len(l)<=101: return l
    return fmt('import',its,m[2])
for f in g('diff','--cached','--name-only','--diff-filter=M',B,'--','compiler').split():
    new=open(R+f).read();old=g('show',B+':'+f)
    a,b=imp(old),imp(new)
    if body(old)!=body(new): print('body differs',f,len(a-b),len(b-a)); continue
    s=I.sub(lambda m:one(m,lambda n,p:(n,p) in b),old)
    for p in sorted({p for _,p in b-a}):
        add=sorted(n for n,q in b-a if q==p)
        m=next((m for m in I.finditer(s) if m[2]==p),None)
        if m:
            its=sorted(items(m[1])+[(n,'') for n in add],key=lambda x:(x[0].lower()!=x[0] and not x[0][0].isupper(),0)) if False else items(m[1])+[(n,'') for n in add]
            l='import { '+', '.join(x for x,_ in its)+' } from "'+p+'"\n'
            s=s[:m.start()]+(l if len(l)<=101 and not any(c for _,c in its) else fmt('import',its,p))+s[m.end():]
        else:
            m=I.search(s); l='import { '+', '.join(add)+' } from "'+p+'"\n'
            s=s[:m.start()]+l+s[m.start():]
    assert imp(s)==b,(f,)
    open(R+f,'w').write(s); print('lean',f,len(a-b),len(b-a))
