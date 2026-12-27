import json,sys,collections,re
p=json.load(open(sys.argv[1])); N={n['id']:n for n in p['nodes']}
par={}
for n in p['nodes']:
    for c in n.get('children',[]): par[c]=n['id']
self_=collections.Counter()
for s,d in zip(p['samples'],p['timeDeltas']): self_[s]+=d
tot=sum(self_.values())
nm={i:re.sub(r'\$m\d+','',n['callFrame']['functionName']) for i,n in N.items()}
own=collections.Counter();inc=collections.Counter()
import functools
for i,t in self_.items():
    own[nm[i]]+=t; seen=set();x=i
    while x is not None:
        seen.add(nm[x]);x=par.get(x)
    for q in seen: inc[q]+=t
k=int(sys.argv[2])
print('total s',tot/1e6)
print('INCL');print('\n'.join('%6.2f %s'%(v/1e6,n) for n,v in inc.most_common(k)))
print('OWN');print('\n'.join('%6.2f %s'%(v/1e6,n) for n,v in own.most_common(k*2//3)))
if len(sys.argv)>3:
  for target in sys.argv[3:]:
    c=collections.Counter()
    for i,t in self_.items():
        x=i;hit=None
        while x is not None:
            if nm[x]==target:hit=x
            x=par.get(x)
        # callers of target (nearest non-same)
        if hit is not None:
            y=par.get(hit)
            c[nm.get(y)]+=t
    print('CALLERS',target);print('\n'.join('%6.2f %s'%(v/1e6,n) for n,v in c.most_common(10)))
