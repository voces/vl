import re,glob
N="annTsOf annTsWrittenOf callHasTyArgs callTyArgsOf declNameTokOf fnTpBoundOf nodeAt nodeChildren nodeTokOf shapeInferRows shapeNullInferPat shapeRowOf tokCol tokKind tokLine tokStart tokText udTsRootAt bindInto nodeLastTok nodeStartTok".split()
bad=0
for f in glob.glob('compiler/core/*.vl'):
  if f.endswith('/tree.vl'): continue
  for m in re.finditer(r'import \{([^}]*)\} from "(\.\./[^"]*)"',open(f).read()):
    x=[t for t in re.split(r'[,\s]+',m[1]) if t in N]
    if x: print(f,m[2],x); bad=1
print("tree readers", "BAD" if bad else "ok")
