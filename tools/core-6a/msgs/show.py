import sys
a,b,n,cut=map(int,sys.argv[1:5])
gs=open('/tmp/c6/pairs.txt').read().split('\n# ')
for k,g in enumerate(gs[a:b],a):
    h,_,r=g.partition('\n')
    print('#',k,h[:90])
    for e in r.split('## ')[1:n+1]:
        ls=e.rstrip().split('\n')
        out=[ls[0][:70]];c={'T':0,'N':0}
        for l in ls[1:]:
            t=l[2:3]
            if t in c and l.startswith('  '):
                c[t]+=1
                if c[t]<=2: out.append(l[2:cut])
                elif c[t]==3: out.append(t+' ...')
        print('\n '.join(out))
