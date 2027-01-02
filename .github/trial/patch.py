p='mt/tools/vl/native.vl'; s=open(p).read()
s=s.replace('X64','ARM64_MAC').replace('native/x64_machine"','native/arm64_mac"')
a='''  for m in carriedNative {
    if m.name == own { return m.src }
  }
  return null
'''
assert s.count(a)==1
s=s.replace(a,'''  const all = (name: string) => carriedNative.find((m) => m.name == "native/" + name)?.src ?? ""
  return if own == name { moduleText(ARM64_MAC, key, all) } else { carriedNative.find((m) => m.name == own)?.src ?? "" }
''')
b='import { SERVED } from "../../compiler/native/system"'
assert s.count(b)==1
s=s.replace(b,b.replace('SERVED','SERVED, moduleText'))
open(p,'w').write(s)
