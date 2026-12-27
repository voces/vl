# Plants one fault in a worktree /tmp/f/<name> of /home/user/vl and builds its compiler, /tmp/f/<name>.wasm.
#     python3 mk.py num2|num3|mod1|mod2
import subprocess,sys,os
F={
"num3":[("compiler/ir.vl","\"le\" => 0x65","\"le\" => 0x63")],
"num2":[("compiler/emit_bytes.vl","const OP_I64_EXTEND_I32_S = 0xac","const OP_I64_EXTEND_I32_S = 0xad")],
"mod1":[("compiler/driver.vl","        const base = modDeclBase(ss[si], nm)\n        modRenamePush(base, base + suffix)","        const base = modDeclBase(ss[si], nm)\n        modRenamePush(base, if nm.length == 1 && (st is LetDecl) { base + \"$m\" } else { base + suffix })")],
"mod2":[("compiler/driver.vl","  modState[m] = 1\n  for r in imps {\n","  modState[m] = 1\n  for q in 0 until imps.length {\n    const r = imps[imps.length - 1 - q]\n")],
}
n=sys.argv[1]; d='/tmp/f/'+n
if not os.path.exists(d): subprocess.run(['git','-C','/home/user/vl','worktree','add','-q','--detach',d,'HEAD'],check=True)
for p,a,b in F[n]:
    s=open(d+'/'+p).read(); print(n,'sites',s.count(a)); assert s.count(a)>=1; open(d+'/'+p,'w').write(s.replace(a,b,1))
r=subprocess.run(['/home/user/vl/scripts/vl-host/target/release/vl','build','compiler/entry.vl','-o',f'/tmp/f/{n}.wasm'],cwd=d,env={**os.environ,'VL_NO_HOST_IMPORTS':'1'},capture_output=True,text=True)
print(n,r.returncode,(r.stdout+r.stderr)[-600:] if r.returncode else 'built')
