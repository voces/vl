# the warnings with a given word that only one core gives: dt.py X.wasm word
import subprocess,re,os,sys
from concurrent.futures import ThreadPoolExecutor
c,word=sys.argv[1:3]
fs=[l.split()[0] for l in open('scripts/both-cores/right.txt') if l.strip() and l[0]!='#' and l.split()[0].endswith('.vl')]
fs=['tests/cases/'+f for f in fs if os.path.exists('tests/cases/'+f)]
fs=[f for f in fs if re.search(sys.argv[3],open(f).read())]
def w(f,new):
    e=dict(os.environ);a=['vl','check']
    if new: e['VL_CORE']='new';a+=['--compiler',c]
    o=subprocess.run(a+[f],capture_output=True,text=True,errors='replace',env=e);o=o.stdout+o.stderr
    r=set();m=None
    for l in o.split('\n'):
        x=re.match(r'\[(WARNING|HINT|INFO)\]: (.*)',l)
        if x: m=x[2]
        x=re.match(r'  at .*:(\d+:\d+)$',l)
        if x:
            if m and re.search(word,m): r.add((x[1],m[:140]))
            m=None
    return r
def one(f): return f,w(f,1),w(f,0)
with ThreadPoolExecutor(3) as ex:
    for f,a,b in ex.map(one,fs):
        for x in sorted(a-b): print('new  ',f[12:],*x)
        for x in sorted(b-a): print('today',f[12:],*x)
