from reach import *
core=[k for k in G if k[0].startswith('core/') or k[0] in('core_build','core_ask')]
S,why=reach(core)
c=collections.Counter(k[0] for k in S if k[0] in goes)
print('old files reached from the core at symbol level',len(c),sum(c.values()))
# edges kept->old within reach
e=collections.defaultdict(set)
for x in S:
    if x[0] in goes: continue
    for y in G.get(x,()):
        if y[0] in goes: e[y].add(x)
for y in sorted(e): print(y, sorted('.'.join(z) for z in e[y])[:5])
