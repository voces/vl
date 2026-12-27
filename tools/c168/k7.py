import sys,re,json
sys.path.insert(0,'/tmp/w/c168')
from mv import *
C=R+'compiler/'
dead=[n for n in json.load(open('/tmp/w/c168/dead.json')) if n!='phaseRelease_driver']
s=open(C+'driver.vl').read()
# everything driver can name
imps={}
for m in re.finditer(r'(?m)^import \{([^}]*)\} from "([^"]+)"\n',s):
    for x,c in items(m[1]): imps[x.split(' as ')[-1].strip()]=(x,m[2])
move(dead,'driver','today_build',head='''// Today's core behind the driver's list of functions (`driver.vl:Core`): merges a program's modules into
// one tree, checks it, and writes the file.''',export=('setTodaysCore',))
d=open(C+'driver.vl').read(); t=open(C+'today_build.vl').read()
decl=set(re.findall(r'(?m)^(?:export )?(?:function|let|const|type|extern function) (\w+)',d))
code=re.sub(r'"(\\.|[^"\\])*"','',re.sub(r'(?m)//.*$','',t))
# keep interpolation-free: template names inside strings are rare
own=set(re.findall(r'(?m)^(?:export )?(?:function|let|const|type) (\w+)',t))
words=set(re.findall(r'(?<![\w.])([A-Za-z_]\w*)\b',code))|set(re.findall(r'\\\{(\w+)',t))
need={}
for w in words-own:
    if w in imps: x,p=imps[w]; need.setdefault(p,[]).append(x)
    elif w in decl and re.search(r'(?<![\w.])'+w+r'\b(?!\s*:[^:])',code): need.setdefault('./driver',[]).append(w)
hd=''.join(fmt('import',[(x,'') for x in sorted(v)],p) for p,v in sorted(need.items()))
i=t.index('\n\n')+2
t=t[:i]+hd+'\n'+t[i:]
# exports of moved names imported elsewhere stay; privatise the others
others=''.join(open(f).read() for f in files if not f.endswith('today_build.vl'))
def priv(m):
    n=m[2]
    return m[0] if n=='setTodaysCore' or re.search(r'\b'+n+r'\b',others) else m[1]+' '+n
t=re.sub(r'(?m)^export (function|let|const|type) (\w+)',priv,t)
open(C+'today_build.vl','w').write(t)
for w in need['./driver']:
    d=re.sub(r'(?m)^(function|let|const|type) '+w+r'\b',r'export \1 '+w,d)
for m in list(re.finditer(r'(?m)^import \{([^}]*)\} from "([^"]+)"\n',d)):
    keep=[(x,c) for x,c in items(m[1]) if used(d,x.split(' as ')[-1].strip())]
    if len(keep)<len(items(m[1])): d=d.replace(m[0],fmt('import',keep,m[2]))
d=re.sub(r'import \{\n(?:  \w+,\n)*\} from "./today_build"\n',lambda m:(print('CYCLE',m[0]),m[0])[1],d)
open(C+'driver.vl','w').write(d)
print(len(need['./driver']),d.count('\n'),t.count('\n'))
