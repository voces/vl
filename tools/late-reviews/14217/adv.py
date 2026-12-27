import re,subprocess,sys,glob
from concurrent.futures import ThreadPoolExecutor as P
def run(f,b='h217.n'):
  p=subprocess.run(['/tmp/b/'+b,'check',f],capture_output=True,text=True,env={**__import__('os').environ,'NO_COLOR':'1'})
  return p.stdout+p.stderr
def one(f):
  s=open(f).read(); r=run(f); o=[]
  for m in re.finditer(r'\[ERROR\]: (.*)',r):
    w=m[1]; k=re.search(r'to only read it, declare (.*?) `([^`]*)`',w); q=re.search(r'annotate|: f32',w)
    if k:
      got=re.search(r'expected (.*?), got',w)[1]; L=[(got,k[2])]
      pat=[x for x in [got] ]
      # the file writes the place's type in its own words, the last type in it that isn't x's
      t=re.search(r's\(y: (.*?)\) \{|const y: \{ q: (.*?) \} =|const y: (.*?) = x|\): (.*?) \{ return x',s); a=next(x for x in t.groups() if x)
      n=s.replace(a,k[2],1) if 'f' else s
      if s.index(a)<s.index('x: ') + 0 or True:
        i=t.start()+t.group(0).index(a); n=s[:i]+k[2]+s[i+len(a):]
      g='/tmp/f217/m/adv_'+f.split('/')[-1]; open(g,'w').write(n); z=run(g); e=re.search(r'\[ERROR\]: (.*)',z)
      o.append((f,k[1],k[2],'fine' if not e else 'STILL '+e[1][:160]))
    elif 'never widens' in w: o.append((f,'no view offered',w[:170]))
    elif 'f32' in s: o.append((f,'msg',w[:230]))
  return o
fs=sorted((f for f in glob.glob('/tmp/f217/m/[0-9]*.vl') if int(f.split('/')[-1][:-3])>120),key=lambda f:int(f.split('/')[-1][:-3]))
for r in P(3).map(one,fs):
  for x in r: print(*[str(y).replace('/tmp/f217/m/','') for y in x],sep=' | ')
