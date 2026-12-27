import sys; sys.path.insert(0,'/tmp/w/c168')
from mv import *
A=['ABI_GEN','ABI_VOID','ABI_I32','ABI_I64','ABI_F32','ABI_F64','ABI_BOOL','ABI_STR','ABI_U8S','ABI_REF','ABI_SCALAR']
s=rd(R+'compiler/emit_abi_kind.vl');i=s.index('export const ABI_GEN');print(s[i-900:i+700])
s=rd(R+'compiler/emit_dts.vl')
