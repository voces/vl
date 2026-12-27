import sys; sys.path.insert(0,'/tmp/w/c168')
from mv import *
A=['ABI_GEN','ABI_VOID','ABI_I32','ABI_I64','ABI_F32','ABI_F64','ABI_BOOL','ABI_STR','ABI_U8S','ABI_REF','ABI_SCALAR']
move(A,'emit_abi_kind','abi_kinds',head='''// The `vl-abi` section's generation and the kinds a value crosses the host boundary as
// (docs/architecture/js-embed.md).''')
p=R+'compiler/abi_kinds.vl';s=rd(p);s=re.sub(r'(= \d+)\n\n(?=export const)',r'\1\n',s);wr(p,s)
move(['dtsOfKind','boundaryFn','boundaryHere'],'emit_dts','emit_boundary',export=('boundaryHere',),head='''// The host boundary of the file that the emitter's tables describe, for its declaration (`emit_dts.vl`).
''')
# imports of emit_boundary: copy emit_dts's, prune later
s=rd(R+'compiler/emit_dts.vl')
blocks=re.findall(r'(?ms)^import \{[^}]*\} from "[^"]*"\n',s)
b=rd(R+'compiler/emit_boundary.vl')
def prune(src,blocks):
    out=''
    for m in blocks:
        mm=re.match(r'(?s)import \{([^}]*)\} from "([^"]*)"',m)
        its=[x for x in items(mm[1]) if used(src,x[0].split(' as ')[-1].strip())]
        out+=fmt('import',its,mm[2])
    return out
i=b.index('\n\n')
nb=prune(b,blocks)+fmt('import',[(x,'') for x in ['Boundary','DtsFn','DtsValue','DtsVar','dtsOfReference']],'./emit_dts')
wr(R+'compiler/emit_boundary.vl',b[:i]+'\n\n'+nb+b[i+1:])
def reprune(f):
    s=rd(f)
    def g(m): return prune(re.sub(r'(?ms)^import \{[^}]*\} from "[^"]*"\n','',s),[m[0]])
    wr(f,re.sub(r'(?ms)^import \{[^}]*\} from "[^"]*"\n',g,s))
s=rd(R+'compiler/emit_dts.vl')
s=s.replace('function dtsOfReference','export function dtsOfReference')
s=s.replace('''// Builds the declaration of the last compile, whose boundary is `other` or else what its tables hold, and
// returns its length.
export function dtsBuild(other: Boundary | null): i32 {
  const b = other ?? boundaryHere()
''','''// Builds the declaration of the file whose boundary is `b`, and returns its length.
export function dtsBuild(b: Boundary): i32 {
''')
s=re.sub(r'(?ms)^import \{[^}]*\} from "./emit_boundary"\n','',s)
wr(R+'compiler/emit_dts.vl',s); reprune(R+'compiler/emit_dts.vl')
d=rd(R+'compiler/driver.vl')
a=d.index('export function otherBoundary');e=d.index('\n}\n',a)+3
d=d[:a]+'''// What the file that the last compile wrote has at its host's side.
export function builtBoundary(): Boundary {
  const other = if otherBuild == null { null } else { otherBuild.boundary() }
  return other ?? boundaryHere()
}
'''+d[e:]
wr(R+'compiler/driver.vl',addimp(d,['boundaryHere'],'emit_boundary'))
c=rd(R+'compiler/cli_build.vl');wr(R+'compiler/cli_build.vl',c.replace('otherBoundary','builtBoundary'))
for f in ['emit_abi_kind','emit_sections','emit_state','check_diag_text','mem_layout']: reprune(R+'compiler/'+f+'.vl')
move(['isNumIntrinsicName','isBuiltinCallName'],'check_getter_effects','check_intrinsics')
p=R+'compiler/check_intrinsics.vl';s=rd(p)
a=s.index('  if bitcastArgTy(name) >= 0 { return true }');b=s.index('\n}',a)
s=s[:a]+'  return numIntrOf(name) != null'+s[b:];wr(p,s)
move(['homeMaskOf'],'check_getter_effects','std_receivers')
reprune(R+'compiler/check_getter_effects.vl')
