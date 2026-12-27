from reach import *
from r2 import cut,why,S
import json
g=set(json.load(open('goes.json')))
for k in sorted(S):
    if k[0]=='driver':
        y=[a for (t,a) in G[k] if t in g]
        if y:
            p=[];x=k
            while x in why and len(p)<6: x=why[x];p.append(x[1] if x[0]=='driver' else '.'.join(x))
            print(k[1],':',' '.join(sorted(y)),'  <-',' <- '.join(p))
