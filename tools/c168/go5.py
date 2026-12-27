import sys,subprocess; sys.path.insert(0,'/tmp/w/c168')
from mv import *
p=R+'compiler/emit_boundary.vl';s=rd(p).replace('import { boundaryHere } from "./emit_boundary"\n','');wr(p,s)
ch=subprocess.check_output(['git','-C',R,'status','--short'],text=True)
for l in ch.splitlines():
    f=R+l[3:]
    if not f.endswith('.vl'): continue
    s=rd(f);o=s
    rx=re.compile(r'(?ms)^import \{([^}]*)\} from "([^"]*)"\n')
    by={}
    for m in rx.finditer(s): by.setdefault(m[2],[]).append(m)
    for path,ms in by.items():
        if len(ms)<2: continue
        if s.count('from "'+path+'"')<2: continue
        its=[]
        for m in ms: its+=[x for x in items(m[1]) if x not in its]
        its.sort(key=lambda x:x[0])
        old=subprocess.run(['git','-C',R,'show','HEAD:'+l[3:]],capture_output=True,text=True).stdout
        if sum(1 for m in rx.finditer(old) if m[2]==path)>=len(ms): continue
        for m in ms[1:]: s=s.replace(m[0],'',1)
        s=s.replace(ms[0][0],fmt('import',its,path),1); print(l[3:],path)
    if s!=o: wr(f,s)
p=R+'compiler/host_memory.vl';s=rd(p)
s=s.replace('\n\nexport let gMaxMemPages = 0\n\nexport let gHeapLimit = 2147483640','\nexport let gHeapLimit = 2147483640').replace('export let gInitialMemPages = 1\n','export let gInitialMemPages = 1\nexport let gMaxMemPages = 0\n')
wr(p,s)
p=R+'tests/vl/core/linked/dts.vl';s=rd(p)
s=s.replace('''  dtsBuild(if side == null { null } else { boundaryOf(r.run.ts, side) })
''','''  if side == null { return "" }
  dtsBuild(boundaryOf(r.run.ts, side))
''');wr(p,s)
