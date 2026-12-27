import re,os,glob,sys
R='/home/user/vl/'
files=[f for d in('compiler','compiler/core','tests/vl','tests/vl/core','tests/vl/core/linked','tests/vl-scripts','scripts','scripts/lib','scripts/perf','tests/node') for f in glob.glob(R+d+'/*.vl')]
def rd(f): return open(f).read()
def wr(f,s): open(f,'w').write(s)
def extract(src,name):
    L=src.split('\n')
    for i,l in enumerate(L):
        if re.match(r'(export )?(function|let|const|type) '+name+r'\b',l): break
    else: raise Exception(name)
    a=i
    while a>0 and L[a-1].startswith('//'): a-=1
    b=i
    if re.match(r'(export )?(function|type)',l) or l.rstrip().endswith(('{','[','(')):
        d=0
        while True:
            t=re.sub(r'"(\\.|[^"\\])*"|\'(\\.|[^\'\\])*\'|//.*','',L[b])
            d+=sum(t.count(c) for c in '{[(')-sum(t.count(c) for c in '}])')
            if d==0 and (b>i or '{' in t or '=' in t): break
            b+=1
    blk='\n'.join(L[a:b+1])
    rest=L[:a]+L[b+1:]
    # one blank line at the seam
    if a>0 and a<len(rest) and rest[a-1]=='' and rest[a]=='': del rest[a]
    return blk,'\n'.join(rest)
pat=lambda m:re.compile(r'(?m)^(import|export) \{([^}]*)\} from "([^"]*/)?'+re.escape(m)+r'"\n')
def items(body):
    out=[]
    for l in re.findall(r'[^\n]+',body):
        c=''
        if '//' in l: l,c=l.split('//',1); c=' //'+c.rstrip()
        p=[x.strip() for x in l.split(',') if x.strip()]
        for k,x in enumerate(p): out.append((x,c.strip() if k==len(p)-1 else ''))
    return out
def fmt(kind,its,path):
    if not its: return ''
    return kind+' {\n'+''.join('  '+x+','+(' '+c if c else '')+'\n' for x,c in its)+'} from "'+path+'"\n'
def used(src,n):
    s=re.sub(r'(?ms)^(import|export) \{[^}]*\}( from "[^"]*")?\n','',src)
    s=re.sub(r'(?m)//.*$','',s)
    return re.search(r'(?<![\w.])'+n+r'\b',s) is not None
def move(names,A,B,head=None,reexport=False,export=()):
    fa=R+'compiler/'+A+'.vl';fb=R+'compiler/'+B+'.vl'
    s=rd(fa);bl=[]
    for n in names:
        b,s=extract(s,n)
        if n in export and not re.search(r'(?m)^export ',b): b=re.sub(r'(?m)^(function|let|const|type) '+n,r'export \1 '+n,b)
        bl.append(b)
    wr(fa,s)
    if head is not None and not os.path.exists(fb): wr(fb,head.rstrip()+'\n')
    wr(fb,rd(fb).rstrip()+'\n\n'+'\n\n'.join(bl)+'\n')
    for f in files+[fb]:
        if not os.path.exists(f): continue
        s=rd(f);o=s;own=os.path.abspath(f)==fb
        def sub(m):
            its=items(m[2]);mv=[x for x in its if x[0].split(' as ')[0].strip() in names];st=[x for x in its if x not in mv]
            if not mv: return m[0]
            pre=m[3] or './'
            return fmt(m[1],st,pre+A)+('' if own else fmt(m[1],mv,pre+B))
        s=pat(A).sub(sub,s)
        if os.path.abspath(f)==fa:
            need=[n for n in names if used(s,n)]
            if need: s=addimp(s,need,B)
        if s!=o: wr(f,s)
    return bl
def addimp(s,need,B,pre='./'):
    line=fmt('import',[(n,'') for n in need],pre+B)
    m=re.search(r'(?m)^import ',s)
    if m: return s[:m.start()]+line+s[m.start():]
    m=re.match(r'(//.*\n)+\n?',s); e=m.end() if m else 0
    return s[:e]+line+'\n'+s[e:]
