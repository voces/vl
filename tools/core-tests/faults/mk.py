import subprocess,sys,os,re
F={
"stale":("compiler/check_narrow_paths.vl","  npInvBy[i] = by\n  return 0","  if by < 0 { npInvBy[i] = by }\n  return 0"),
"widen":("compiler/check_fit_rules.vl",re.compile(r"(function objShapeElemPairErr\((?:.|\n)*?\) \{\n|function objShapeElemPairErr\((?:.|\n)*?\): i32 \{\n)"),r"\1  if srcExpr >= 0 { return 0 }\n"),
"match":("compiler/check_match.vl",'  if missing != "" {\n    tErr(\n      "non-exhaustive match — missing " + missing + " (add the arm or a `_`)",\n      ix,\n    )\n  }\n  return 0\n}','  if missing != "" && uMems.length < 0 { tErr(missing, ix) }\n  return 0\n}'),
"readonly":("compiler/check_member_call.vl","  if rt.aRead == 1 {\n    if listMethodMutates(prop) {","  if rt.aRead == 1 {\n    if prop == \"\" {"),
"fieldtest2":("compiler/check_relate_core.vl","  const f = tyValueFit(m, chk)\n  if f != TT_COVERED ||","  const f = tyValueFit(m, chk)\n  if f == TT_PARTLY && tyAt(m) is TyObj && tyAt(chk) is TyObj { return TT_COVERED }\n  if f != TT_COVERED ||"),
"uniontag":("compiler/ir_build.vl","  while i < tags.length && ibMiss == \"\" {\n    const t = tagChainTest","  while i + 1 < tags.length && ibMiss == \"\" {\n    const t = tagChainTest"),
"mapset":("compiler/ir_helper.vl","[vb, sub(ent, i32(1)), v], 0)","[vb, i32(0), v], 0)"),
"copy":("compiler/parser.vl","  const ix = mkLet(kw, name, ty, init, p0)\n  mkDeclNameTok(ix, nameTok)","  if ty >= 0 && init >= 0 && nodeAt(init) is Ident {\n    const tn = nodeAt(ty)\n    if tn is TypeRef && tn.tyName.length > 2 && tn.tyName.slice(tn.tyName.length - 2, tn.tyName.length) == \"[]\" { init = mkArrayLit([mkSpread(init, p0)], p0) }\n  }\n  const ix = mkLet(kw, name, ty, init, p0)\n  mkDeclNameTok(ix, nameTok)"),
"null":("compiler/check_relate_core.vl","    if assignable(TY_NULL, dst) { return assignableOrOpen(s.nInner, dst) }\n    return false","    return assignableOrOpen(s.nInner, dst)"),
"fntest":("compiler/check_narrow_flow.vl","  return if tySame(m, t) { 1 } else { 0 }\n}\n\n// Whether types `a`","  return 1\n}\n\n// Whether types `a`"),
}
n=sys.argv[1]; d='/tmp/f/'+n
if not os.path.exists(d): subprocess.run(['git','-C','/home/user/vl','worktree','add','-q','--detach',d,'HEAD'],check=True)
p,a,b=F[n]; s=open(d+'/'+p).read()
if isinstance(a,str): c=s.count(a); s=s.replace(a,b,1)
else: s,c=a.subn(b,s,1)
print(n,'sites',c); assert c>=1
open(d+'/'+p,'w').write(s)
r=subprocess.run(['/home/user/vl/scripts/vl-host/target/release/vl','build','compiler/entry.vl','-o',f'/tmp/f/{n}.wasm','--compiler','/tmp/w/m0.wasm'],cwd=d,env={**os.environ,'VL_NO_HOST_IMPORTS':'1'},capture_output=True,text=True)
print(n,r.returncode,(r.stdout+r.stderr)[:500] if r.returncode else 'built')
