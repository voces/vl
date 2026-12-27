import sys,subprocess; sys.path.insert(0,'/tmp/w/c168')
from mv import *
o=subprocess.check_output(['git','-C',R,'show','HEAD:compiler/check_getter_effects.vl'],text=True)
b,_=extract(o,'homeMaskOf')
wr(R+'compiler/std_homes.vl','''// The std modules a receiver's methods are looked up in unasked, by what they export.

import { strListIndexOf } from "./listutil"
import { HOME_SPECS, stdRecvLoad, stdRecvName, stdRecvSpec } from "./std_receivers"

'''+b+'\n')
for f in['driver','check_getter_effects']:
    p=R+'compiler/'+f+'.vl';s=rd(p);s=s.replace('import { homeMaskOf } from "./std_receivers"','import { homeMaskOf } from "./std_homes"');wr(p,s)
