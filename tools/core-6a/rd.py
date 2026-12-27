import subprocess,re,os,collections
from concurrent.futures import ThreadPoolExecutor
fs=[l.split()[0] for l in open('scripts/both-cores/right.txt') if l.strip() and l[0]!='#']
fs=['tests/cases/'+f for f in fs if f.endswith('.vl') and os.path.exists('tests/cases/'+f) and re.search(r'(let|const) \w+: ',open('tests/cases/'+f).read())]
print(len(fs))
def one(f):
    o=subprocess.run(['vl','check',f],capture_output=True,text=True); o=o.stdout+o.stderr
    r=[];m=None
    for l in o.split('\n'):
        if l.startswith('[HINT]: redundant type'): m=l
        x=re.match(r'  at .*:(\d+):(\d+)$',l)
        if x:
            if m: r.append(int(x.group(1)))
            m=None
    src=open(f).read().split('\n')
    return [(f,n,src[n-1]) for n in r]
out=[]
with ThreadPoolExecutor(4) as ex:
    for r in ex.map(one,fs): out+=r
c=collections.Counter(); eg={}
for f,n,s in out:
    i=re.sub(r'.*?(let|const) \w+: .*? = ','',s,1).split('//')[0].strip()
    k='num' if re.match(r'-?[\d.]',i) else 'str' if i[:1]=='"' else 'list' if i[:1]=='[' else 'if/match' if re.match(r'(if|match)\b',i) else 'lambda' if '=>' in i else 'map' if re.match(r'(Map|Set)\(',i) else 'bool' if i in('true','false') else 'call' if re.match(r'\w+\(.*\)$',i) else 'method' if re.match(r'[\w.\[\]]+\(.*\)$',i) else 'name' if re.match(r'\w+$',i) else 'other'
    c[k]+=1; eg.setdefault(k,[]).append(s.strip()[:90])
print(len(out),c.most_common())
for k in eg: print(k,eg[k][::max(1,len(eg[k])//5)][:6])
open('/tmp/c6/rd.txt','w').write('\n'.join('%s:%d:%s'%x for x in out))
