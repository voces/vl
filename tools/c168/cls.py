from reach import *
import json
g=set(json.load(open('goes.json')))
gen=lambda f:f.startswith(('ir_','gen_','emit_bytes'))
rows=[]
for f in sorted(own):
    if f in g or gen(f): continue
    for l,(t,a) in sorted(imp[f].items()):
        if t in g: rows.append((f,t,a))
print(len(rows)); json.dump(rows,open('rows.json','w'))
by=collections.defaultdict(list)
for f,t,a in rows: by[(f,t)].append(a)
for k,v in sorted(by.items()): print(k[0],'<',k[1],':',' '.join(v))
