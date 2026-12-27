import sys,re
sys.path.insert(0,'/tmp/w/c168')
from mv import *
C=R+'compiler/'
move(['emitErrAt','emitErrCursorAt'],'emit_state','gen_state')
s=open(C+'driver.vl').read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:80]); s=s.replace(a,b)
s=s.replace('core().after.refusedAt()','emitErrTokIx()')
r('function refusedTok(): i32','function emitErrTokIx(): i32')
r('''  // The token that the refusal to write a file is about, or -1.
  refusedAt: () => i32,
''','')
s=re.sub(r' *refusedAt: refusedTok,\n','',s)
open(C+'driver.vl','w').write(s)
s=open(C+'core_build.vl').read()
s=re.sub(r' *refusedAt: \(\) => -1,\n','',s)
s=s.replace('place: () => -1,','place: () => fc.fnIx,').replace('import { W, gEmitNames','import { W, fc, gEmitNames')
open(C+'core_build.vl','w').write(s)
