# ser.py SRC COUNT OUT: from folders of fn.py, series name.vl.1..5: one number or one statement changes in a module, then goes back
import os,random,re,sys
S,n,O=sys.argv[1],int(sys.argv[2]),sys.argv[3]
for s in range(1,n+1):
  r=random.Random(s); d=f'{S}/{s}'; F={f[:-3]:open(f'{d}/{f}').read() for f in os.listdir(d) if f.endswith('.vl')}
  G=dict(F); os.makedirs(f'{O}/{s}',exist_ok=True); steps=[dict(F)]
  for _ in range(3):
    k=r.choice([x for x in F if x!='main'] or ['main']); t=G[k]
    if r.random()<.6:
      m=[x for x in re.finditer(r'(?<![\w])\d(?![\w])',t)]
      if m: x=r.choice(m); t=t[:x.start()]+str(r.randrange(9))+t[x.end():]
    else:
      L=t.split('\n'); c=[i for i,l in enumerate(L) if re.match(r'(print\(|[vo]\d+ = [^{]*$)',l)]
      if c: i=r.choice(c); L.insert(i,L[i]) if r.random()<.4 else L.pop(i); t='\n'.join(L)
    G[k]=t; steps.append(dict(G))
  steps.append(dict(F))
  for i,p in enumerate(steps,1):
    for k,t in p.items(): open(f'{O}/{s}/{k}.vl.{i}','w').write(t)
