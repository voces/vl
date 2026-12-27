from reach import *
from r2 import cut,S
gen=lambda f:f.startswith(('ir_','gen_','emit_bytes','core/'))
g=set(goes)
stay={f for f in own if f not in g}
# users of file f that stay, at symbol level; driver's functions count only when not cut
def users_of(f,g):
    out=collections.defaultdict(set)
    for k,ys in G.items():
        if k[0] in g or k in cut or k[0]==f: continue
        for y in ys:
            if y[0]==f: out[k[0]].add(y[1])
    return out
roots={'entry','entry_tooling','core_build','core_ask'}
ex={t for f in('entry','entry_tooling') for a,l,t,k in IMP[f]} if 'entry' in IMP else set()
ch=True
while ch:
    ch=False
    for f in sorted(stay-g):
        if f in roots or f.startswith('core/') or gen(f): continue
        u=users_of(f,g)
        if not u and f not in ex: g.add(f);ch=True;print('goes too:',f,F[f].count('\n'))
print('entry-exported only:',[(f) for f in sorted(stay-g) if f in ex and not users_of(f,g)])
print('gen files used by no staying file:',[f for f in stay-g if gen(f) and not f.startswith('core/') and not users_of(f,g)])
print('gen-only+:',[(f,dict((k,len(v)) for k,v in users_of(f,g).items())) for f in 'env_share held_flow trap_build name_section binding_regions json_walk'.split()])
import json;json.dump(sorted(g),open('goes.json','w'))
