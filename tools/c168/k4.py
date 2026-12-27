import sys,re
sys.path.insert(0,'/tmp/w/c168')
from mv import *
C=R+'compiler/'
s=open(C+'driver.vl').read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:80]); s=s.replace(a,b)
r('  const known = if otherBuild == null { null } else { otherBuild.outline(key, src) }','  const known = core().outline(key, src)')
s=re.sub(r'\bemitErrTokIx\(\)(?!: i32)','core().after.refusedAt()',s)
r('function emitErrTokIx(): i32','function refusedTok(): i32')
# spans
def ren(old,new,call,exp):
    global s
    s=re.sub(r'(export )?function '+old+r'\(',"function "+new+'(',s)
    i=s.index('function '+new+'('); e=s.index('\n}\n',i)+3
    s=s[:e]+exp+s[e:]
marks=[]
for old,new,call in (('emitFnSpanAt','bodyAt','body'),('emitFnSpanKindOf','bodyKindOf','bodyKind'),('emitFnSpanTokIx','bodyTokOf','bodyTok'),('emitFnSpanName','bodyNameOf','bodyName'),('emitTypeLabel','typeLabelOf','typeLabel')):
    # inside the moved functions the calls go direct
    s=re.sub(r'\b'+old+r'\(',lambda m:'@@'+new+'@@'+call+'(',s)
moved=['bodyAt','bodyKindOf','bodyTokOf','bodyNameOf','typeLabelOf','emitSrcSection']
for n in moved:
    s=re.sub(r'(?:export )?function @@'+n+r'@@\w+\(','function '+n+'(',s)
out='';L=s.split('\n');cur=None
for l in L:
    m=re.match(r'(?:export )?function (\w+)',l)
    if m: cur=m[1]
    if '@@' in l:
        l=re.sub(r'@@(\w+?)@@(\w+)\(',(lambda x:x[1]+'(') if cur in moved else (lambda x:'core().after.'+x[2]+'('),l)
    out+=l+'\n'
s=out[:-1]
# exported fronts
i=s.index('export function emitFnSpanLine')
s=s[:i]+'''// The rows of the bodies of the file compiled last: the one that holds byte `off`, or -1, and what the
// body at row `i` is: 0 a user function, 1 a module-scope statement or global initializer, 2 an export
// wrapper, 3 a shared runtime helper, 4 the start function outside any statement, 5 a statement and
// 6 an element read inside a body, -1 for no row. Worded by `emitFnSpanWhere`.
export function emitFnSpanAt(off: i32): i32 { return core().after.body(off) }
export function emitFnSpanKindOf(i: i32): i32 { return core().after.bodyKind(i) }
'''+s[i:]
r('''// What the body at row `i` is: 0 a user function, 1 a module-scope statement or global
// initializer, 2 an export wrapper, 3 a shared runtime helper, 4 the start function outside
// any statement, 5 a statement and 6 an element read inside a body, -1 for no row. Worded
// by `emitFnSpanWhere`.
''','// What the body at row `i` is, or -1 for no row (`emitFnSpanKindOf`).\n')
# effects
r('''  effectsBuf = ""
  const occ = symDefAt(line, col)
  if occ >= 0 { effectsBuf = esTextOfDecl(symOccBinding(occ)) }
''','  effectsBuf = core().after.effects(line, col)\n')
r('esDumpText(true)','core().after.effectsText(true)'); r('esDumpText(false)','core().after.effectsText(false)')
r('export function symCheckedRoot(): i32 { return symCheckedRootIx }','')
r('function core(): Core {','''export function symCheckedRoot(): i32 { return core().after.root() }
function core(): Core {''')
i=s.index("// `vl check --std-exports`: after a check of a graph"); j=s.index('export function stdExportsText(): string {')
t=s[i:j]
s=s[:i]+t+'export function stdExportsText(): string { return core().stdExports() }\n\n// The rows of `stdExportsText`, off the merged program.\nfunction stdExportRows(): string {'+s[j+len('export function stdExportsText(): string {'):]
s=re.sub(r'(?m)^(function lgTakeKnown[\s\S]*?)$',r'\1',s)
s+='''
// Checks a program, or compiles it. A module the emitter refuses to shape for `-O` is compiled again as a
// plain build's, for the optimizer to take.
function buildToday(emit: boolean, optimized: boolean, asks: boolean): i32 {
  widthsReset()
  if asks { return checkSrcSymOnce() }
  if !emit { return checkSrcOnce() }
  const rc = compileSrcOnce(optimized)
  if rc != 3 || !optimized { return rc }
  buildReset()
  widthsReset()
  return compileSrcOnce(false)
}

// The innermost declaration being compiled: emit's, else what the checker is at.
function placeToday(): i32 {
  const at = emitPlace()
  return if at >= 0 { at } else { checkPlace() }
}

function effectsToday(line: i32, col: i32): string {
  const occ = symDefAt(line, col)
  return if occ >= 0 { esTextOfDecl(symOccBinding(occ)) } else { "" }
}

// The host's entry calls it once, before the first program.
export function setTodaysCore() {
  setCore(
    {
      build: buildToday,
      boundary: boundaryHere,
      said: demangleMsg,
      treeAgain: entryTreeReplay,
      redundant: () => {
        redunEmptyFinish()
      },
      lintHad: (_key, _sites) => null,
      lintKeep: (_key, _sites, _rows) => {},
      outline: (_key, _src) => null,
      stdExports: stdExportRows,
      after: {
        place: placeToday,
        refusedAt: refusedTok,
        body: bodyAt,
        bodyKind: bodyKindOf,
        bodyTok: bodyTokOf,
        bodyName: bodyNameOf,
        typeLabel: typeLabelOf,
        root: () => symCheckedRootIx,
        effects: effectsToday,
        effectsText: (touched) => esDumpText(touched),
      },
    },
  )
}
'''
open(C+'driver.vl','w').write(s)
