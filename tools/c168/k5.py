import sys,re
sys.path.insert(0,'/tmp/w/c168')
from mv import *
C=R+'compiler/'
def ed(f,prs):
    s=open(C+f).read()
    for a,b in prs:
        assert s.count(a)==1,(f,s.count(a),a[:60]); s=s.replace(a,b)
    open(C+f,'w').write(s)
s=open(C+'driver.vl').read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:80]); s=s.replace(a,b)
r('''  const build = otherBuild
  if build == null || sites == "" { return }''','''  if sites == "" { return }''')
print(re.findall(r'.*\bbuild\.\w+.*',s))
s=re.sub(r'(?<![\w.])build\.lint','core().lint',s)
r('''  buildReset()
  widthsReset()
  return compileSrcOnce(false)''','''  widthsReset()
  return compileSrcOnce(false)''')
r('export function symCheckedRoot(): i32 { return core().after.root() }\nfunction core(','function core(')
r('''// The program root the last `checkSrcSym` checked (the merged one in module mode), or -1.
let symCheckedRootIx = -1
''','''// The program root the last `checkSrcSym` checked (the merged one in module mode), or -1.
export function symCheckedRoot(): i32 { return core().after.root() }
let symCheckedRootIx = -1
''')
open(C+'driver.vl','w').write(s)
s=open(C+'core_build.vl').read()
i=s.index('    setOtherBuild('); j=s.index('    )\n',i)+6
s=s[:i]+'''    setCore(
      {
        build: (emit, optimized, asks) => {
          const rc = build(emit, optimized, asks)
          if !emit { plusLinksBank([]) }
          return rc
        },
        boundary: () => boundary,
        said: demangleSpelling,
        treeAgain: (_src) => -1,
        redundant: () => {},
        lintHad,
        lintKeep,
        outline,
        stdExports,
        after: {
          place: () => -1,
          refusedAt: () => -1,
          body: (_off) => -1,
          bodyKind: (_i) => -1,
          bodyTok: (_i) => -1,
          bodyName: (_i) => "",
          typeLabel: (_idx) => "",
          root: () => -1,
          effects: (_line, _col) => "",
          effectsText: (_touched) => "",
        },
      },
    )
'''+s[j:]
s=s.replace('  setOtherBuild,\n','  plusLinksBank,\n  setCore,\n')
s=addimp(s,['demangleSpelling'],'tyname')
open(C+'core_build.vl','w').write(s)
