import sys,re,glob,os
# judge.py dirs…: for each scenario's .out (seq with V=1): steps that run, cached/fresh differences, byte differences at steps that run
tot=dict(scn=0,steps=0,runs=0,diff=0,bytes=0,timeout=0,unfinished=0)
for d in sys.argv[1:]:
    for f in sorted(glob.glob(d+'/*.out')):
        s=open(f,errors='replace').read(); tot['scn']+=1
        if 'cached as fresh' not in s and 'differ' not in s and not re.search(r'\[\S+ \d+ run\]',s): tot['unfinished']+=1; continue
        ok={}
        for m in re.finditer(r'\[\S+ (\d+) run\].*?fresh: (.*)',s):
            ok[int(m.group(1))]=m.group(2).rstrip().endswith('rc=0')
        tot['steps']+=len(ok); tot['runs']+=sum(ok.values())
        if 'rc=124' in s: tot['timeout']+=1; print('TIMEOUT',f)
        if 'CACHED differs' in s: tot['diff']+=1; print('DIFF',f)
        for m in re.finditer(r'step (\d+) (build|-O) bytes differ',s):
            if ok.get(int(m.group(1))): tot['bytes']+=1; print('BYTES',f,m.group(0))
print(tot)
