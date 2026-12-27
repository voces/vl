# Plants one fault in a copy of the repository's compiler and builds it as <out>/<name>.wasm.
#     python3 mk.py <repo> <out> <name>
import subprocess, sys, os, shutil
F = {
"first-overload": (None, "  return cands[at]\n}", "  return cands[0]\n}"),
"first-import": ("compiler/check_getter_effects.vl", "  const hm = homeModuleOf(recvTy)\n  const spec = homeSpecOfHead(recvTy)\n",
  "  const own = homeModuleOf(recvTy)\n  let hm = own\n  if own >= 0 {\n    for s in uf.scopes {\n      if s.plain == name && s.exported { hm = s.mod; break }\n    }\n  }\n  const spec = homeSpecOfHead(recvTy)\n"),
"builtin-first": ("compiler/check_demands.vl", "  const out = if selfFnAdmitsAt(site, name, strLitRecvTy(recvTy)) { 0 } else { r }", "  const out = r"),
"local-renderer": ("compiler/check_overload.vl", "    if h.length > 4 && h.slice(0, 4) == \"rec:\" {\n      const f = tplHomeFnOf", "    if h.length > 4 && h.slice(0, 4) == \"rec:\" {\n      for x in ovt.nonHome { if x.ofTy == h.slice(4, h.length) { return x.declIx } }\n      const f = tplHomeFnOf"),
"any-getter": ("compiler/check_getter_effects.vl", "      if getSelfTys[i] == objTy || nomNameOfTy(getSelfTys[i]) == nm {", "      if i >= 0 {"),
"private-method": (None, "    if s.mod == m && s.plain == plain && s.exported { return s.merged }", "    if s.mod == m && s.plain == plain { return s.merged }"),
}
NEEDS = {"first-import": 'import { uf } from "./ast"', "local-renderer": 'import { ovt } from "./ast"'}
repo, out, n = sys.argv[1:4]
d = out + '/' + n
shutil.rmtree(d, ignore_errors=True)
if True:
    os.makedirs(d)
    for x in ('compiler', 'std'): shutil.copytree(repo + '/' + x, d + '/' + x)
p, a, b = F[n]
if p is None:
    p = next('compiler/' + f for f in sorted(os.listdir(d + '/compiler')) if f.endswith('.vl') and a in open(d + '/compiler/' + f).read())
s = open(d + '/' + p).read()
assert s.count(a) == 1, (n, p, s.count(a))
s = s.replace(a, b)
if n in NEEDS:
    ast = open(d + '/compiler/ast.vl').read()
    v = NEEDS[n].split()[2]
    for w in ('const', 'let'): ast = ast.replace(f'\n{w} {v}:', f'\nexport {w} {v}:').replace(f'\n{w} {v} =', f'\nexport {w} {v} =')
    open(d + '/compiler/ast.vl', 'w').write(ast)
    i = s.index('\nimport ') + 1
    s = s[:i] + NEEDS[n] + '\n' + s[i:]
open(d + '/' + p, 'w').write(s)
r = subprocess.run(['vl', 'build', 'compiler/entry.vl', '-o', f'../{n}.wasm'], cwd=d, env={**os.environ, 'VL_NO_HOST_IMPORTS': '1'}, capture_output=True, text=True)
print(n, 'built' if r.returncode == 0 else (r.stdout + r.stderr)[-800:])
