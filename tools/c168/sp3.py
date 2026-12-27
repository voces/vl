import os; os.chdir('/tmp/w/c168')
import re,json
from reach import *
s=open('/home/user/vl/scripts/lib/todays_core.vl').read()
goes=set(re.findall(r'\w+',' '.join(re.findall(r'"([^"]*)"',s[s.index('NAMES'):]))))|{'today_build'}
roots={k for k in G if k[0] not in goes and k[0]!='driver'}|{('driver','<top>')}
for e in('entry','entry_tooling'):
    for a,l,t,k in IMP.get(e,[]):
        r=resolve(t,a) if t in own else None
        if r: roots.add(r)
roots.discard(('driver','setTodaysCore'))
S,why=reach(roots-{k for k in roots if k[0] in goes},{('driver','setTodaysCore')}|{k for k in G if k[0] in goes})
L,d=decls('driver'); d=sorted(d)
dead=[n for a,n in d if ('driver',n) not in S]
json.dump(dead,open('dead.json','w'))
n=0
for i,(a,nm) in enumerate(d):
    b=d[i+1][0] if i+1<len(d) else len(L)
    if nm in dead: n+=b-a
print(len(dead),n,len(L))
print(' '.join(dead))
import collections
print('from driver:',' '.join(sorted({y[1] for k in G if k[0]=='driver' and k[1] in dead for y in G[k] if y[0]=='driver' and y[1] not in dead})))
print('left:',{k[1]:sorted(y[1] for y in G[k] if y[0] in goes) for k in G if k[0]=='driver' and k[1] not in dead and not re.search('scan|Scan|sig|scope|sym|inlay|member',k[1]) and any(y[0] in goes for y in G[k])})
