from reach import *
gen=[k for k in F if k.startswith(('ir_','gen_','emit_bytes'))]
oldfn='modCompile modCompileNear compileSrcOnceX pipelineReset reachStart lazyStartSet phaseTop elabTop entryTreeReplay emitAbiSection widthsRefused checkMemSharedOrigin'.split()
cut={k for k in G if k[0] in goes}|{('driver',x) for x in oldfn}
roots=[k for k in G if k[0].startswith('core/') or k[0] in('core_build','core_ask','entry','entry_tooling')]
S,why=reach(roots,cut)
kf={k[0] for k in S}
print('kept files not reached:',[(f,F[f].count('\n')) for f in own if f not in goes and f not in kf and not f.startswith('core/')])
tot=collections.Counter(k[0] for k in G);r=collections.Counter(k[0] for k in S)
print('partly:',[(f,r[f],tot[f]) for f in sorted(kf) if f not in goes and r[f]<tot[f]*.75 and not f.startswith('core/') and f not in('driver',)])
for f in 'phase_release json_walk env_share global_reach held_flow binding_regions hole_lit_defaults trap_build trap_site trap_flush name_section invalid_report const_lets ir_unit phase_life'.split():
    for k in S:
        if k[0]==f and k in why and why[k][0]!=f: print(f,k[1],'<-','.'.join(why[k]))
