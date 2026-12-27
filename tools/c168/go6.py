import sys,subprocess; sys.path.insert(0,'/tmp/w/c168')
from mv import *
subprocess.check_call(['git','-C',R,'mv','compiler/std_homes.vl','compiler/builtin_names.vl'])
for f in files+[R+'compiler/builtin_names.vl']:
    if os.path.exists(f):
        s=rd(f);t=s.replace('/std_homes"','/builtin_names"')
        if t!=s: wr(f,t)
move(['isNumIntrinsicName','isBuiltinCallName'],'check_intrinsics','builtin_names')
p=R+'compiler/builtin_names.vl';s=rd(p)
s=s.replace('// The std modules a receiver\'s methods are looked up in unasked, by what they export.\n','// The names that a program uses with nothing declared or imported: the builtins a call reaches, and the\n// methods of the std modules that a receiver is looked up in unasked.\n')
s=s.replace('  return numIntrOf(name) != null','  return !nameIsDunder(name) && intrinsicOf(name) != null')
s=s.replace('import { strListIndexOf }','import { intrinsicOf, nameIsDunder, nameIsEmitterIntrinsic } from "./check_intrinsics"\nimport { strListIndexOf }')
wr(p,s)
