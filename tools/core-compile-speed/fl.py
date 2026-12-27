import re,glob,sys,collections
allT={}
for p in glob.glob('*.vl')+glob.glob('../*.vl'):
    s=open(p).read()
    for m in re.finditer(r'^(?:export )?type (\w+) = \{\n(.*?)\n\}',s,re.M|re.S):
        f={}
        for l in m[2].split('\n'):
            q=re.match(r'  (\w+): (.*?),?(?: //.*)?$',l)
            if q:f[q[1]]=q[2]
        allT.setdefault(m[1],[]).append((p,dict(sorted(f.items()))))
rep=open(sys.argv[1]).read()
for a in sys.argv[2:]:
    n,t=a.split('=')
    for p,f in allT[n]:
        print(n,p,len(f));ks=list(f)
        for m in re.finditer(r'^ *(\d+) +([\d.]+) +([\d.]+) T%s\.f(\d+)>'%t,rep,re.M):
            i=int(m[4]);
            if i<len(ks):print('  %8s MB n %s .%s: %s'%(m[3],m[1],ks[i],f[ks[i]]))
