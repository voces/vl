import re,glob,os,collections,sys
C='/home/user/vl/compiler/'
F={f[len(C):-3]:open(f).read() for f in glob.glob(C+'**/*.vl',recursive=True)}
exec(open('tools/c132/seam.py').read().split('\nLOW=')[0].split('F={')[0])
OLDP=eval(re.search(r'OLDP=(\(.*?\)\n)',open('tools/c132/seam.py').read(),re.S)[1])
old={f for f in F if '/' not in f and f.startswith(OLDP) and f not in('symbols','emit_bytes')}
low={f for f in F if '/' not in f and (f.startswith('ir_') or f in('ir','emit_bytes'))}-old
core={f for f in F if '/' in f}
kept=set(F)-old-low-core
def res(f,s):
    if s.startswith('std:'): return None
    return os.path.normpath(os.path.join(os.path.dirname(f),s))
IMP=collections.defaultdict(list)  # f -> [(name,local,mod)]
RX=re.compile(r'^(import|export)\s*\{([^}]*)\}\s*from\s*"([^"]+)"',re.M)
for f,s in F.items():
    for m in RX.finditer(s):
        t=res(f,m[3])
        if t is None or t not in F: continue
        body=re.sub(r'//[^\n]*','',m[2])
        for x in body.split(','):
            x=x.strip()
            if x:
                a=x.split(' as '); IMP[f].append((a[0].strip(),a[-1].strip(),t,m[1]))
deps={f:{t for _,_,t,_ in IMP[f]} for f in F}
def clos(f,skip=()):
    seen={f};st=[f]
    while st:
        for d in deps[st.pop()]:
            if d not in seen: seen.add(d);st.append(d)
    return seen
